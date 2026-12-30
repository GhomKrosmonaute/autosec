import { z } from "zod";
import { EVENT_TYPES, type EventType } from "./catalog";
import { open, randomId, seal } from "./crypto";
import type { CommandEnvelope, EventEnvelope, StateEnvelope } from "./wire";

/** Plaintext structures. The relay never sees them. */

export const Mode = z.enum(["armed", "disarmed", "lost"]);
export type Mode = z.infer<typeof Mode>;
/** `session` is the desktop app; `sentinel` is the background service that runs before anyone logs in. */
export const Source = z.enum(["session", "sentinel"]);
export type Source = z.infer<typeof Source>;
export const EventTypeSchema = z.enum(EVENT_TYPES);
export const NotifyPolicySchema = z.enum(["off", "armed", "always"]);

export const Schedule = z.object({
  enabled: z.boolean(),
  /** Minutes since midnight, local to the PC. `from` > `to` spans midnight. */
  from: z.number().int().min(0).max(1439),
  to: z.number().int().min(0).max(1439),
  /** 0 = Sunday. The day is the one on which the period starts. */
  days: z.array(z.number().int().min(0).max(6)),
});
export type Schedule = z.infer<typeof Schedule>;

export const EventPayload = z.object({
  type: EventTypeSchema,
  source: Source,
  /** Increments per source. A hole means events were dropped between the PC and the phone. */
  seq: z.number().int().nonnegative(),
  detail: z.string().max(500).optional(),
  data: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
  /** Base64 JPEG. */
  image: z.string().optional(),
});
export type EventPayload = z.infer<typeof EventPayload>;

export const Previews = z.enum(["none", "type", "full"]);
export type Previews = z.infer<typeof Previews>;

export const HabitStatus = z.object({
  enabled: z.boolean(),
  /** Days observed so far, and how many are needed before judging. */
  days: z.number(),
  daysNeeded: z.number(),
  model: z.string().nullable(),
  llmReady: z.boolean(),
});
export type HabitStatus = z.infer<typeof HabitStatus>;

export const StatePayload = z.object({
  mode: Mode,
  name: z.string(),
  os: z.string(),
  hostname: z.string(),
  sentinel: z.boolean(),
  battery: z.number().min(0).max(100).nullable(),
  charging: z.boolean().nullable(),
  network: z.string().nullable(),
  policies: z.partialRecord(EventTypeSchema, NotifyPolicySchema),
  schedule: Schedule,
  armOnLock: z.boolean(),
  previews: Previews,
  camera: z.boolean(),
  habits: HabitStatus,
});
export type StatePayload = z.infer<typeof StatePayload>;

const CommandAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("set_mode"), mode: Mode, message: z.string().max(300).optional() }),
  z.object({ action: z.literal("lock") }),
  z.object({ action: z.literal("shutdown") }),
  z.object({ action: z.literal("siren"), seconds: z.number().int().min(1).max(300) }),
  z.object({ action: z.literal("siren_stop") }),
  z.object({ action: z.literal("photo") }),
  z.object({ action: z.literal("locate") }),
  z.object({ action: z.literal("message"), text: z.string().min(1).max(300) }),
  z.object({ action: z.literal("set_policy"), type: EventTypeSchema, notify: NotifyPolicySchema }),
  z.object({
    action: z.literal("set_options"),
    schedule: Schedule.optional(),
    armOnLock: z.boolean().optional(),
    previews: Previews.optional(),
    habits: z.boolean().optional(),
  }),
  /** "It was me": teaches the habit profile that this activity is normal. */
  z.object({ action: z.literal("trust_activity"), windowId: z.string() }),
]);
export type CommandAction = z.infer<typeof CommandAction>;

export const CommandPayload = z.object({ expiresAt: z.number(), command: CommandAction });
export type CommandPayload = z.infer<typeof CommandPayload>;

const eventContext = (deviceId: string, e: Omit<EventEnvelope, "box">) =>
  ["event", deviceId, e.id, e.at, e.severity, e.notify].join("|");
const commandContext = (deviceId: string, id: string) => ["command", deviceId, id].join("|");
const stateContext = (deviceId: string, at: number) => ["state", deviceId, at].join("|");

export function sealEvent(
  key: string,
  deviceId: string,
  head: Omit<EventEnvelope, "box">,
  payload: EventPayload,
): EventEnvelope {
  return { ...head, box: seal(key, payload, eventContext(deviceId, head)) };
}
export const openEvent = (key: string, deviceId: string, e: EventEnvelope): EventPayload =>
  EventPayload.parse(open(key, e.box, eventContext(deviceId, e)));

export function sealCommand(
  key: string,
  deviceId: string,
  command: CommandAction,
  ttlMs = COMMAND_TTL_MS,
): CommandEnvelope {
  const id = randomId();
  const payload: CommandPayload = { expiresAt: Date.now() + ttlMs, command };
  return { id, box: seal(key, payload, commandContext(deviceId, id)) };
}
export const openCommand = (key: string, deviceId: string, c: CommandEnvelope): CommandPayload =>
  CommandPayload.parse(open(key, c.box, commandContext(deviceId, c.id)));

/** Short for immediate actions; "PC volé" must survive until the thief finally connects the PC. */
export const COMMAND_TTL_MS = 2 * 60_000;
export const LOST_COMMAND_TTL_MS = 90 * 24 * 3600_000;

export function sealState(key: string, deviceId: string, state: StatePayload): StateEnvelope {
  const at = Date.now();
  return { at, box: seal(key, state, stateContext(deviceId, at)) };
}
export const openState = (key: string, deviceId: string, s: StateEnvelope): StatePayload =>
  StatePayload.parse(open(key, s.box, stateContext(deviceId, s.at)));

export type { EventType };
