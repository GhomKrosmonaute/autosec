import { hostname, platform, release } from "node:os";
import { join } from "node:path";
import {
  type CommandAction,
  type CommandEnvelope,
  EVENT_CATALOG,
  type EventType,
  MODE_LABELS,
  type Mode,
  openCommand,
  randomId,
  type Source,
  type StatePayload,
  sealEvent,
  sealState,
  shouldNotify,
} from "@autosec/protocol";
import { locate, lockScreen, raiseVolume, shutDown } from "./actions";
import { COLLECTORS } from "./collectors";
import type { CollectorContext, Details } from "./collectors/types";
import type { AgentConfig, ConfigStore } from "./config";
import { Connection, type LinkStatus } from "./connection";
import { HabitWatcher } from "./habits";
import { isScheduled } from "./schedule";
import { Outbox, StateFile } from "./state";

/** What only a program with a screen can do. Provided by the desktop app. */
export interface Host {
  siren(seconds: number): void;
  sirenStop(): void;
  /** Base64 JPEG. */
  photo(): Promise<string>;
  message(text: string): void;
}

const STATE_INTERVAL_MS = 5 * 60_000;
const LOST_INTERVAL_MS = 10 * 60_000;
/** How long shared events wait to learn whether the background service already handles them. */
const PEERS_TIMEOUT_MS = 12_000;
const PHOTO_COOLDOWN_MS = 30_000;
const PHOTO_TRIGGERS: EventType[] = [
  "auth.failed",
  "session.unlocked",
  "activity.resumed",
  "file.decoy",
  "tamper.pin",
];
const OS_NAMES: Partial<Record<NodeJS.Platform, string>> = {
  linux: "Linux",
  win32: "Windows",
  darwin: "macOS",
};

interface Options {
  source: Source;
  config: ConfigStore;
  host?: Host;
  onUpdate?: () => void;
  collectors?: typeof COLLECTORS;
}

export class Agent {
  status: LinkStatus = "unpaired";
  phones = 0;
  readonly habits: HabitWatcher;

  private config: ConfigStore;
  private source: Source;
  private state: StateFile;
  private outbox: Outbox;
  private link: Connection;
  private peers: Source[] = [];
  private peersKnown: Promise<void>;
  private resolvePeers: () => void = () => {};
  private stops: (() => void)[] = [];
  private live = {
    battery: null as number | null,
    charging: null as boolean | null,
    locked: null as boolean | null,
    network: null as string | null,
  };
  private lastPhoto = 0;
  private stateTimer?: NodeJS.Timeout;

  constructor(private options: Options) {
    this.config = options.config;
    this.source = options.source;
    this.state = new StateFile(join(this.config.dir, `state-${this.source}.json`));
    this.outbox = new Outbox(join(this.config.dir, `outbox-${this.source}`));
    this.habits = new HabitWatcher(this.config, this.state, (a) =>
      this.report("habit.anomaly", {
        detail: a.reason,
        data: { suspicion: a.suspicion, windowId: a.windowId, ...(a.model && { model: a.model }) },
      }),
    );
    this.peersKnown = new Promise((resolve) => {
      this.resolvePeers = resolve;
    });
    this.link = new Connection(this.source, this.config, this.outbox, {
      onReady: () => this.sendState(),
      onPeers: (peers) => {
        this.peers = peers;
        this.resolvePeers();
        this.sendStateSoon();
      },
      onPhones: (n) => {
        this.phones = n;
        this.options.onUpdate?.();
      },
      onCommand: (c) => void this.onCommand(c),
      onStatus: (s) => {
        this.status = s;
        this.options.onUpdate?.();
      },
    });
  }

  start() {
    setTimeout(this.resolvePeers, PEERS_TIMEOUT_MS).unref();
    for (const c of this.options.collectors ?? COLLECTORS) {
      if (this.source === "sentinel" && !c.shared) continue;
      try {
        this.stops.push(c.start(this.context(c.shared)));
      } catch (error) {
        console.error(`[autosec] ${c.name} unavailable:`, error);
      }
    }
    this.stops.push(this.config.onChange((now, before) => this.onConfig(now, before)));
    const every = (ms: number, task: () => void) => {
      const timer = setInterval(task, ms);
      this.stops.push(() => clearInterval(timer));
    };
    every(20_000, () => this.applySchedule());
    every(STATE_INTERVAL_MS, () => this.sendState());
    every(LOST_INTERVAL_MS, () => {
      if (this.config.get().mode === "lost" && this.isPrimary) void this.trackThief();
    });
    if (this.source === "session") void this.habits.refreshModel().then(() => this.sendStateSoon());
    this.link.start();
    if (this.config.get().mode === "lost") {
      void this.peersKnown.then(() => {
        if (this.isPrimary) void this.enterLost();
      });
    }
  }

  async stop({ goodbye = false } = {}) {
    if (goodbye) await this.goodbye();
    for (const stop of this.stops.splice(0)) stop();
    clearTimeout(this.stateTimer);
    this.habits.close();
    this.link.stop();
  }

  /** Tells the relay that going silent is expected (sleep, shutdown). */
  async goodbye() {
    // Lets an event reported just before reach the outbox.
    await new Promise((r) => setTimeout(r, 20));
    await this.link.flush(1_500);
    this.link.sayBye();
  }

  /** One process decides for both: the desktop app when it runs, else the background service. */
  private get isPrimary() {
    return this.source === "session" || !this.peers.includes("session");
  }
  get sentinelConnected() {
    return this.source === "sentinel" || this.peers.includes("sentinel");
  }

  private context(shared: boolean): CollectorContext {
    const report = (type: EventType, details: Details = {}) =>
      shared && this.source === "session" ? this.observeShared(type, details) : this.report(type, details);
    return {
      report,
      config: this.config,
      state: this.state,
      setPower: (charging, battery) => {
        const before = this.live.charging;
        this.live.charging = charging;
        this.live.battery = battery ?? this.live.battery;
        if (before === null || charging === null || before === charging) return;
        report(charging ? "power.plugged" : "power.unplugged", {
          detail: battery === null ? undefined : `Batterie à ${battery} %`,
        });
        this.sendStateSoon();
      },
      setLocked: (locked) => {
        const before = this.live.locked;
        this.live.locked = locked;
        if (before === null || before === locked) return;
        report(locked ? "session.locked" : "session.unlocked");
        if (this.isPrimary) this.onLock(locked);
      },
      setNetwork: (name) => {
        this.live.network = name;
        this.sendStateSoon();
      },
    };
  }
  /** For signals the desktop app receives from the system itself. */
  signals = this.context(true);

  /** Seen here, but reported only if the background service is not already doing it. */
  private observeShared(type: EventType, details: Details) {
    this.react(type, details);
    // Captured now: by the time peers are known, "arm on lock" may have changed the mode.
    const { mode } = this.config.get();
    void this.peersKnown.then(() => {
      if (!this.peers.includes("sentinel")) this.record(type, details, mode);
    });
  }

  report(type: EventType, details: Details = {}) {
    this.react(type, details);
    this.record(type, details, this.config.get().mode);
  }

  private react(type: EventType, details: Details) {
    if (this.source === "session") this.habits.observe(type, details.data);
    const { camera, mode } = this.config.get();
    if (camera && mode !== "disarmed" && PHOTO_TRIGGERS.includes(type))
      void this.takePhoto(EVENT_CATALOG[type].label);
  }

  private record(type: EventType, details: Details, mode: Mode) {
    const c = this.config.get();
    if (!c.key || !c.deviceId) return;
    const { label, severity } = EVENT_CATALOG[type];
    const seq = this.state.get<number>("seq") ?? 0;
    this.state.set("seq", seq + 1);
    const detail = details.detail?.slice(0, 500);
    const preview =
      c.previews === "none"
        ? undefined
        : c.previews === "full" && detail
          ? `${label} : ${detail}`.slice(0, 200)
          : label;
    const event = sealEvent(
      c.key,
      c.deviceId,
      { id: randomId(), at: Date.now(), severity, notify: shouldNotify(type, mode, c.policies), preview },
      { type, source: this.source, seq, ...details, detail },
    );
    this.outbox.add(seq, event);
    this.link.pump();
  }

  // ---- modes

  setMode(mode: Mode, by: AgentConfig["modeSetBy"] = "user") {
    if (mode === this.config.get().mode) return this.config.update({ modeSetBy: by });
    this.config.update({ mode, modeSetBy: by });
    const reason = { user: undefined, schedule: "Selon vos horaires", lock: "Suit le verrouillage" }[by];
    this.report("mode.changed", { detail: [MODE_LABELS[mode], reason].filter(Boolean).join(". ") });
  }

  private onConfig(now: AgentConfig, before: AgentConfig) {
    if (now.deviceId !== before.deviceId || now.relayUrl !== before.relayUrl) {
      // Waiting events are encrypted for the previous pairing.
      this.outbox.clear();
      this.link.restart();
    }
    if (now.mode === "lost" && before.mode !== "lost" && this.isPrimary) void this.enterLost();
    if (now.mode !== "lost" && before.mode === "lost") this.options.host?.sirenStop();
    if (now.habits !== before.habits) void this.habits.refreshModel().then(() => this.sendStateSoon());
    this.sendStateSoon();
    this.options.onUpdate?.();
  }

  private applySchedule() {
    const { schedule, mode, modeSetBy } = this.config.get();
    if (!this.isPrimary || mode === "lost") return;
    const active = isScheduled(schedule, new Date());
    // Acts on the edges only, so a manual choice made during the period is respected.
    const before = this.state.get<boolean>("scheduled") ?? false;
    if (active === before) return;
    this.state.set("scheduled", active);
    if (active && mode === "disarmed") this.setMode("armed", "schedule");
    else if (!active && mode === "armed" && modeSetBy === "schedule") this.setMode("disarmed", "schedule");
  }

  private onLock(locked: boolean) {
    const { armOnLock, mode, modeSetBy } = this.config.get();
    if (!armOnLock) return;
    if (locked && mode === "disarmed") this.setMode("armed", "lock");
    else if (!locked && mode === "armed" && modeSetBy === "lock") this.setMode("disarmed", "lock");
  }

  private async enterLost() {
    this.options.host?.message(this.config.get().lostMessage);
    await lockScreen().catch(() => {});
    await this.trackThief();
  }
  private async trackThief() {
    await Promise.all([
      this.reportLocation().catch(() => {}),
      this.config.get().camera ? this.takePhoto("PC volé") : undefined,
    ]);
  }
  private async reportLocation() {
    this.report("location.fixed", await locate(this.config.get().locationUrl));
  }
  private async takePhoto(reason: string, force = false) {
    if (!this.options.host || (!force && Date.now() - this.lastPhoto < PHOTO_COOLDOWN_MS)) return;
    this.lastPhoto = Date.now();
    try {
      this.report("camera.photo", { detail: reason, image: await this.options.host.photo() });
    } catch (error) {
      if (force) throw error;
    }
  }

  // ---- commands

  private async onCommand(envelope: CommandEnvelope) {
    const { key, deviceId } = this.config.get();
    const seen = this.state.get<string[]>("commands") ?? [];
    let command: CommandAction;
    try {
      const payload = openCommand(key, deviceId, envelope);
      command = payload.command;
      if (seen.includes(envelope.id) || payload.expiresAt < Date.now())
        return void this.link.ackCommand(envelope.id);
    } catch {
      // Not written by a paired phone.
      return void this.link.ackCommand(envelope.id);
    }
    // Remembered before running: a replay or a crash must never run it twice.
    this.state.set("commands", [...seen, envelope.id].slice(-300));
    this.link.ackCommand(envelope.id);
    try {
      await this.execute(command);
      if (command.action !== "set_mode")
        this.report("command.done", { detail: COMMAND_LABELS[command.action] });
    } catch (error) {
      const reason = error instanceof Error ? error.message.split("\n")[0] : "erreur inconnue";
      this.report("command.failed", { detail: `${COMMAND_LABELS[command.action]} : ${reason}` });
    }
  }

  private async execute(c: CommandAction): Promise<void> {
    const { host } = this.options;
    const needHost = (): Host => {
      if (!host) throw new Error("personne n'a encore ouvert de session sur le PC");
      return host;
    };
    switch (c.action) {
      case "set_mode":
        if (c.message) this.config.update({ lostMessage: c.message });
        return this.setMode(c.mode);
      case "lock":
        return void (await lockScreen());
      case "shutdown":
        await this.goodbye();
        return void (await shutDown());
      case "siren":
        needHost();
        await raiseVolume().catch(() => {});
        return needHost().siren(c.seconds);
      case "siren_stop":
        return needHost().sirenStop();
      case "message":
        return needHost().message(c.text);
      case "photo":
        needHost();
        if (!this.config.get().camera) throw new Error("la caméra n'est pas autorisée sur le PC");
        return this.takePhoto("Demandée depuis le téléphone", true);
      case "locate":
        return this.reportLocation();
      case "set_policy":
        return this.config.update({ policies: { ...this.config.get().policies, [c.type]: c.notify } });
      case "set_options": {
        const { habits } = this.config.get();
        return this.config.update({
          ...(c.schedule && { schedule: c.schedule }),
          ...(c.armOnLock !== undefined && { armOnLock: c.armOnLock }),
          ...(c.previews && { previews: c.previews }),
          ...(c.habits !== undefined && { habits: { ...habits, enabled: c.habits } }),
        });
      }
      case "trust_activity":
        if (!this.habits.trust(c.windowId)) throw new Error("activité trop ancienne");
    }
  }

  // ---- state shown on the phone

  private sendStateSoon() {
    clearTimeout(this.stateTimer);
    this.stateTimer = setTimeout(() => this.sendState(), 300);
  }
  private sendState() {
    const c = this.config.get();
    if (!this.isPrimary || !c.key || !c.deviceId) return;
    const state: StatePayload = {
      mode: c.mode,
      name: c.name,
      os: `${OS_NAMES[platform()] ?? platform()} ${release()}`,
      hostname: hostname(),
      sentinel: this.sentinelConnected,
      battery: this.live.battery,
      charging: this.live.charging,
      network: this.live.network,
      policies: c.policies,
      schedule: c.schedule,
      armOnLock: c.armOnLock,
      previews: c.previews,
      camera: c.camera,
      habits: this.habits.status(),
    };
    this.link.sendState(sealState(c.key, c.deviceId, state));
  }
}

const COMMAND_LABELS: Record<CommandAction["action"], string> = {
  set_mode: "Changement de mode",
  lock: "Verrouillage",
  shutdown: "Extinction",
  siren: "Sirène",
  siren_stop: "Arrêt de la sirène",
  photo: "Photo",
  locate: "Localisation",
  message: "Message affiché",
  set_policy: "Règle d'alerte",
  set_options: "Réglages",
  trust_activity: "Activité reconnue",
};
