import type { AgentConfig } from "@autosec/agent";
import type { HabitStatus } from "@autosec/protocol";
import { z } from "zod";

const Mode = z.enum(["armed", "disarmed", "lost"]);

/** Everything the window may ask. Checked again in the main process. */
export const Request = z.discriminatedUnion("do", [
  z.object({ do: z.literal("view") }),
  z.object({ do: z.literal("unlock"), pin: z.string().max(32) }),
  z.object({ do: z.literal("lock") }),
  z.object({ do: z.literal("setup"), relayUrl: z.string().max(300), name: z.string().trim().min(1).max(80) }),
  z.object({ do: z.literal("pair") }),
  z.object({ do: z.literal("mode"), mode: Mode }),
  z.object({ do: z.literal("settings"), patch: z.record(z.string(), z.unknown()) }),
  z.object({
    do: z.literal("pin"),
    pin: z
      .string()
      .regex(/^\d{4,12}$/)
      .nullable(),
  }),
  z.object({ do: z.literal("sentinel"), install: z.boolean() }),
  z.object({ do: z.literal("models") }),
  z.object({ do: z.literal("test"), what: z.enum(["siren", "photo", "event"]) }),
  z.object({ do: z.literal("decoy_create") }),
  z.object({ do: z.literal("decoy_pick") }),
  z.object({ do: z.literal("watch_pick") }),
  z.object({ do: z.literal("reset") }),
  z.object({ do: z.literal("quit") }),
]);
export type Request = z.infer<typeof Request>;

/** Never includes the key, the relay token or the PIN hash. */
export type SafeConfig = Omit<AgentConfig, "key" | "deviceToken" | "pinHash">;

export interface View {
  locked: boolean;
  hasPin: boolean;
  registered: boolean;
  mode: AgentConfig["mode"];
  /** Null while locked. */
  config: SafeConfig | null;
  status: "unpaired" | "connecting" | "online" | "offline" | "rejected";
  phones: number;
  sentinelConnected: boolean;
  sentinelInstalled: boolean;
  habits: HabitStatus;
  platform: string;
}
export interface Pairing {
  image: string;
  link: string;
  expiresAt: number;
}
export type Reply = { ok: true; value: unknown } | { ok: false; error: string };

export interface Bridge {
  call(request: Request): Promise<Reply>;
  onView(listener: (view: View) => void): () => void;
}
export interface WorkerBridge {
  onSiren(listener: (seconds: number) => void): void;
  onPhoto(listener: () => void): void;
  photoDone(result: { image?: string; error?: string }): void;
}
