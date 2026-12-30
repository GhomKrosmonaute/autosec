import {
  type AgentMessage,
  CLOSE_REPLACED,
  CLOSE_UNAUTHORIZED,
  type CommandEnvelope,
  type LogEntry,
  type RelayToAgent,
  type RelayToPhone,
  randomId,
  type Source,
} from "@autosec/protocol";
import type { FastifyBaseLogger } from "fastify";
import type { WebSocket } from "ws";
import type { PushMessage, PushSender } from "./push";
import type { Store } from "./store";

interface AgentLink {
  sockets: Map<Source, WebSocket>;
  /** Set once the PC announces a shutdown or sleep, so losing it is not an alert. */
  saidBye: boolean;
  offlineTimer?: NodeJS.Timeout;
}

/** Live connections: routes boxes between PCs and phones, and notices when a PC goes silent. */
export class Hub {
  private agents = new Map<string, AgentLink>();
  private phones = new Map<string, Set<WebSocket>>();

  constructor(
    private store: Store,
    private push: PushSender,
    private offlineGraceMs: number,
    private log: FastifyBaseLogger,
  ) {
    // PCs that were up when the relay stopped get the usual delay to come back.
    for (const id of store.devicesUp()) this.scheduleOffline(id);
  }

  private agent(deviceId: string): AgentLink {
    let link = this.agents.get(deviceId);
    if (!link) {
      link = { sockets: new Map(), saidBye: false };
      this.agents.set(deviceId, link);
    }
    return link;
  }

  isOnline = (deviceId: string) => (this.agents.get(deviceId)?.sockets.size ?? 0) > 0;

  private sendAgent(deviceId: string, message: RelayToAgent, only?: Source) {
    for (const [source, socket] of this.agents.get(deviceId)?.sockets ?? []) {
      if (!only || only === source) socket.send(JSON.stringify(message));
    }
  }
  private sendPhones(deviceId: string, message: RelayToPhone) {
    const text = JSON.stringify(message);
    for (const id of this.store.phonesOf(deviceId)) for (const s of this.phones.get(id) ?? []) s.send(text);
  }

  // ---- PCs

  attachAgent(deviceId: string, source: Source, socket: WebSocket) {
    const link = this.agent(deviceId);
    link.sockets.get(source)?.close(CLOSE_REPLACED, "Replaced by a newer connection");
    link.sockets.set(source, socket);
    clearTimeout(link.offlineTimer);
    link.offlineTimer = undefined;
    link.saidBye = false;
    this.store.touch(deviceId);

    const peers = [...link.sockets.keys()];
    socket.send(
      JSON.stringify({
        t: "ready",
        peers,
        phones: this.store.phonesOf(deviceId).length,
      } satisfies RelayToAgent),
    );
    this.sendAgent(deviceId, { t: "peers", peers });
    for (const command of this.store.pendingCommands(deviceId)) this.deliver(deviceId, command);

    if (!this.store.isUp(deviceId)) {
      this.store.setUp(deviceId, true);
      this.recordPresence(deviceId, "online", false);
    }
    this.sendPhones(deviceId, { t: "presence", deviceId, online: true, lastSeen: Date.now() });
  }

  detachAgent(deviceId: string, source: Source, socket: WebSocket) {
    const link = this.agents.get(deviceId);
    if (!link || link.sockets.get(source) !== socket) return;
    link.sockets.delete(source);
    this.store.touch(deviceId);
    this.sendAgent(deviceId, { t: "peers", peers: [...link.sockets.keys()] });
    if (link.sockets.size > 0) return;
    this.sendPhones(deviceId, { t: "presence", deviceId, online: false, lastSeen: Date.now() });
    this.scheduleOffline(deviceId);
  }

  private scheduleOffline(deviceId: string) {
    const link = this.agent(deviceId);
    clearTimeout(link.offlineTimer);
    link.offlineTimer = setTimeout(
      () => {
        this.agents.delete(deviceId);
        if (!this.store.isUp(deviceId)) return;
        this.store.setUp(deviceId, false);
        this.recordPresence(deviceId, "offline", !link.saidBye);
      },
      link.saidBye ? 0 : this.offlineGraceMs,
    );
    link.offlineTimer.unref();
  }

  private recordPresence(deviceId: string, kind: "online" | "offline", unexpected: boolean) {
    const presence = { id: randomId(), at: Date.now(), kind, unexpected };
    this.store.addPresence(deviceId, presence);
    this.sendPhones(deviceId, { t: "entry", deviceId, entry: { kind: "presence", presence } });
    if (unexpected) {
      void this.notify({
        deviceId,
        entryId: presence.id,
        title: "Votre PC ne répond plus",
        body: "Coupure de courant, de réseau, ou arrêt forcé d'Autosec.",
        critical: true,
      });
    }
  }

  onAgentMessage(deviceId: string, source: Source, m: AgentMessage) {
    switch (m.t) {
      case "event": {
        const isNew = this.store.addEvent(deviceId, m.event);
        this.sendAgent(deviceId, { t: "ack", id: m.event.id }, source);
        if (!isNew) return;
        const entry: LogEntry = { kind: "event", event: m.event };
        this.sendPhones(deviceId, { t: "entry", deviceId, entry });
        if (m.event.notify) {
          void this.notify({
            deviceId,
            entryId: m.event.id,
            title: m.event.severity === "critical" ? "Alerte sur votre PC" : "Activité sur votre PC",
            body: m.event.preview ?? "Ouvrez Autosec pour voir le détail.",
            critical: m.event.severity === "critical",
          });
        }
        return;
      }
      case "state":
        this.store.setState(deviceId, m.state);
        this.sendPhones(deviceId, { t: "state", deviceId, state: m.state });
        return;
      case "command_ack":
        this.store.ackCommand(deviceId, m.id);
        return;
      case "bye":
        this.agent(deviceId).saidBye = true;
    }
  }

  private async notify(message: PushMessage) {
    await Promise.all(
      this.store.pushTargets(message.deviceId).map(async ({ phoneId, target }) => {
        try {
          if ((await this.push.send(target, message)) === "gone")
            this.store.setPush(phoneId, { kind: "none" });
        } catch (error) {
          this.log.error({ err: error, phoneId }, "push failed");
        }
      }),
    );
  }

  // ---- phones

  attachPhone(phoneId: string, socket: WebSocket) {
    let set = this.phones.get(phoneId);
    if (!set) {
      set = new Set();
      this.phones.set(phoneId, set);
    }
    set.add(socket);
    socket.send(JSON.stringify({ t: "ready" } satisfies RelayToPhone));
  }
  detachPhone(phoneId: string, socket: WebSocket) {
    const set = this.phones.get(phoneId);
    set?.delete(socket);
    if (set?.size === 0) this.phones.delete(phoneId);
  }

  phonesChanged(deviceId: string) {
    this.sendAgent(deviceId, { t: "phones", phones: this.store.phonesOf(deviceId).length });
  }

  /** The desktop app can do everything; the background service only steps in when it is alone. */
  deliver(deviceId: string, command: CommandEnvelope) {
    const sockets = this.agents.get(deviceId)?.sockets;
    const target: Source = sockets?.has("session") ? "session" : "sentinel";
    this.sendAgent(deviceId, { t: "command", command }, target);
  }

  /** Call before deleting, while the links still exist. */
  forgetDevice(deviceId: string) {
    this.sendPhones(deviceId, { t: "unlinked", deviceId });
    const link = this.agents.get(deviceId);
    this.agents.delete(deviceId);
    clearTimeout(link?.offlineTimer);
    for (const s of link?.sockets.values() ?? []) s.close(CLOSE_UNAUTHORIZED, "Device removed");
  }

  close() {
    for (const link of this.agents.values()) clearTimeout(link.offlineTimer);
    this.agents.clear();
  }
}
