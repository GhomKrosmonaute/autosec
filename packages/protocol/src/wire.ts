import { z } from "zod";

/** What the relay sees: routing data and opaque boxes. */

export const MAX_BOX_LENGTH = 1_500_000;
const Id = z.string().min(8).max(64);
const Token = z.string().min(20).max(128);
const Box = z.string().min(1).max(MAX_BOX_LENGTH);
const SourceField = z.enum(["session", "sentinel"]);

export const EventEnvelope = z.object({
  id: Id,
  at: z.number().int().positive(),
  severity: z.enum(["info", "warning", "critical"]),
  notify: z.boolean(),
  /** Clear text for the push notification, only as detailed as the owner allows. */
  preview: z.string().max(200).optional(),
  box: Box,
});
export type EventEnvelope = z.infer<typeof EventEnvelope>;

export const CommandEnvelope = z.object({ id: Id, box: Box });
export type CommandEnvelope = z.infer<typeof CommandEnvelope>;

export const StateEnvelope = z.object({ at: z.number().int().positive(), box: Box });
export type StateEnvelope = z.infer<typeof StateEnvelope>;

/** Facts the relay establishes itself, so they work even when the PC is cut off. */
export const PresenceChange = z.object({
  id: Id,
  at: z.number(),
  kind: z.enum(["online", "offline"]),
  /** False when the PC said goodbye first (shutdown, sleep). */
  unexpected: z.boolean(),
});
export type PresenceChange = z.infer<typeof PresenceChange>;

export type LogEntry =
  { kind: "event"; event: EventEnvelope } | { kind: "presence"; presence: PresenceChange };

export const AgentHello = z.object({
  t: z.literal("hello"),
  role: z.literal("agent"),
  deviceId: Id,
  token: Token,
  source: SourceField,
});
export const PhoneHello = z.object({
  t: z.literal("hello"),
  role: z.literal("phone"),
  phoneId: Id,
  token: Token,
});
export const Hello = z.discriminatedUnion("role", [AgentHello, PhoneHello]);

export const AgentMessage = z.discriminatedUnion("t", [
  z.object({ t: z.literal("event"), event: EventEnvelope }),
  z.object({ t: z.literal("state"), state: StateEnvelope }),
  z.object({ t: z.literal("command_ack"), id: Id }),
  z.object({ t: z.literal("bye") }),
]);
export type AgentMessage = z.infer<typeof AgentMessage>;

export type RelayToAgent =
  | { t: "ready"; peers: ("session" | "sentinel")[]; phones: number }
  | { t: "peers"; peers: ("session" | "sentinel")[] }
  | { t: "phones"; phones: number }
  | { t: "ack"; id: string }
  | { t: "command"; command: CommandEnvelope };

export type RelayToPhone =
  | { t: "ready" }
  | { t: "entry"; deviceId: string; entry: LogEntry }
  | { t: "state"; deviceId: string; state: StateEnvelope }
  | { t: "presence"; deviceId: string; online: boolean; lastSeen: number }
  | { t: "unlinked"; deviceId: string };

/** WebSocket close codes. */
export const CLOSE_UNAUTHORIZED = 4401;
export const CLOSE_REPLACED = 4409;

export interface DeviceSummary {
  id: string;
  online: boolean;
  lastSeen: number;
  state: StateEnvelope | null;
}

export const PairRequest = z.object({
  code: z.string().min(8).max(64),
  /** Present when this phone already follows another PC on the same relay. */
  phone: z.object({ id: Id, token: Token }).optional(),
});
export interface PairResponse {
  deviceId: string;
  phone: { id: string; token: string };
}

export const PushTarget = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("expo"), token: z.string().regex(/^Expo(nent)?PushToken\[.+\]$/) }),
  z.object({ kind: z.literal("ntfy"), topic: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/) }),
  z.object({ kind: z.literal("none") }),
]);
export type PushTarget = z.infer<typeof PushTarget>;
