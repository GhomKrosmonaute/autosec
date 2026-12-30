import {
  type AgentMessage,
  CLOSE_REPLACED,
  CLOSE_UNAUTHORIZED,
  type CommandEnvelope,
  type RelayToAgent,
  type Source,
  type StateEnvelope,
} from "@autosec/protocol";
import { WebSocket } from "ws";
import type { ConfigStore } from "./config";
import type { Outbox } from "./state";

/** The relay pings every 15 s; silence longer than this means the link is dead. */
const SILENCE_MS = 45_000;
const MAX_IN_FLIGHT = 8;
/** Stays under the relay's limit while a long backlog is sent. */
const SEND_SPACING_MS = 120;

export type LinkStatus = "unpaired" | "connecting" | "online" | "offline" | "rejected";

interface Handlers {
  onReady(): void;
  onPeers(peers: Source[]): void;
  onPhones(count: number): void;
  onCommand(command: CommandEnvelope): void;
  onStatus(status: LinkStatus): void;
}

export class Connection {
  private socket?: WebSocket;
  private retry?: NodeJS.Timeout;
  private watchdog?: NodeJS.Timeout;
  private pumpTimer?: NodeJS.Timeout;
  private attempts = 0;
  private inFlight = new Set<string>();
  private stopped = true;
  private ready = false;

  constructor(
    private source: Source,
    private config: ConfigStore,
    private outbox: Outbox,
    private handlers: Handlers,
  ) {}

  start() {
    this.stopped = false;
    this.connect();
  }
  restart() {
    this.stop();
    this.attempts = 0;
    this.start();
  }
  stop() {
    this.stopped = true;
    clearTimeout(this.retry);
    clearTimeout(this.watchdog);
    clearTimeout(this.pumpTimer);
    this.pumpTimer = undefined;
    this.ready = false;
    this.inFlight.clear();
    const socket = this.socket;
    this.socket = undefined;
    socket?.removeAllListeners();
    socket?.on("error", () => {});
    socket?.close();
  }

  private connect() {
    const { relayUrl, deviceId, deviceToken } = this.config.get();
    if (!deviceId) return this.handlers.onStatus("unpaired");
    this.handlers.onStatus("connecting");
    const socket = new WebSocket(`${relayUrl.replace(/^http/, "ws")}/v1/live`, { handshakeTimeout: 10_000 });
    this.socket = socket;
    const alive = () => {
      clearTimeout(this.watchdog);
      this.watchdog = setTimeout(() => socket.terminate(), SILENCE_MS);
    };
    socket.on("open", () => {
      alive();
      socket.send(
        JSON.stringify({ t: "hello", role: "agent", deviceId, token: deviceToken, source: this.source }),
      );
    });
    socket.on("ping", alive);
    socket.on("message", (raw) => {
      alive();
      this.onMessage(JSON.parse(raw.toString()) as RelayToAgent);
    });
    socket.on("error", () => {});
    socket.on("close", (code) => {
      clearTimeout(this.watchdog);
      this.ready = false;
      this.inFlight.clear();
      if (this.stopped || this.socket !== socket) return;
      if (code === CLOSE_UNAUTHORIZED) return this.handlers.onStatus("rejected");
      this.handlers.onStatus("offline");
      const base = code === CLOSE_REPLACED ? 30_000 : Math.min(30_000, 1000 * 2 ** this.attempts++);
      this.retry = setTimeout(() => this.connect(), base * (0.7 + Math.random() * 0.6));
    });
  }

  private onMessage(m: RelayToAgent) {
    switch (m.t) {
      case "ready":
        this.attempts = 0;
        this.ready = true;
        this.handlers.onStatus("online");
        this.handlers.onPhones(m.phones);
        this.handlers.onPeers(m.peers);
        this.handlers.onReady();
        this.pump();
        return;
      case "peers":
        return this.handlers.onPeers(m.peers);
      case "phones":
        return this.handlers.onPhones(m.phones);
      case "ack":
        this.inFlight.delete(m.id);
        this.outbox.ack(m.id);
        return this.pump();
      case "command":
        return this.handlers.onCommand(m.command);
    }
  }

  private send(message: AgentMessage): boolean {
    if (!this.ready || this.socket?.readyState !== WebSocket.OPEN) return false;
    this.socket.send(JSON.stringify(message));
    return true;
  }
  sendState = (state: StateEnvelope) => this.send({ t: "state", state });
  ackCommand = (id: string) => this.send({ t: "command_ack", id });
  sayBye = () => this.send({ t: "bye" });

  /** Sends what is waiting, oldest first. */
  pump() {
    if (this.pumpTimer || !this.ready || this.inFlight.size >= MAX_IN_FLIGHT) return;
    const event = this.outbox.next(this.inFlight);
    if (!event || !this.send({ t: "event", event })) return;
    this.inFlight.add(event.id);
    this.pumpTimer = setTimeout(() => {
      this.pumpTimer = undefined;
      this.pump();
    }, SEND_SPACING_MS);
  }

  /** Waits for pending events to be confirmed, e.g. just before a shutdown. */
  async flush(timeoutMs: number) {
    const end = Date.now() + timeoutMs;
    while (this.ready && this.outbox.size > 0 && Date.now() < end)
      await new Promise((r) => setTimeout(r, 50));
  }
}
