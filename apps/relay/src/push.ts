import type { PushTarget } from "@autosec/protocol";
import type { RelayConfig } from "./config";

export interface PushMessage {
  deviceId: string;
  entryId: string;
  title: string;
  body: string;
  critical: boolean;
}

export interface PushSender {
  /** Resolves to "gone" when the target no longer exists and must be forgotten. */
  send(target: PushTarget, message: PushMessage): Promise<"ok" | "gone">;
}

const TIMEOUT_MS = 10_000;

export function createPushSender(config: Pick<RelayConfig, "ntfyUrl" | "expoAccessToken">): PushSender {
  return {
    async send(target, m) {
      if (target.kind === "expo") {
        const res = await fetch("https://exp.host/--/api/v2/push/send", {
          method: "POST",
          signal: AbortSignal.timeout(TIMEOUT_MS),
          headers: {
            "content-type": "application/json",
            ...(config.expoAccessToken && { authorization: `Bearer ${config.expoAccessToken}` }),
          },
          body: JSON.stringify({
            to: target.token,
            title: m.title,
            body: m.body,
            sound: "default",
            priority: "high",
            channelId: m.critical ? "critical" : "activity",
            interruptionLevel: m.critical ? "time-sensitive" : "active",
            data: { deviceId: m.deviceId, entryId: m.entryId },
          }),
        });
        if (!res.ok) throw new Error(`Expo push: HTTP ${res.status}`);
        const { data } = (await res.json()) as {
          data?: { status: string; message?: string; details?: { error?: string } };
        };
        if (data?.status === "error") {
          if (data.details?.error === "DeviceNotRegistered") return "gone";
          throw new Error(`Expo push: ${data.message}`);
        }
        return "ok";
      }
      if (target.kind === "ntfy") {
        // JSON publishing keeps accents intact; headers would not.
        const res = await fetch(config.ntfyUrl, {
          method: "POST",
          signal: AbortSignal.timeout(TIMEOUT_MS),
          body: JSON.stringify({
            topic: target.topic,
            title: m.title,
            message: m.body,
            priority: m.critical ? 5 : 3,
            click: "autosec://",
          }),
        });
        if (!res.ok) throw new Error(`ntfy: HTTP ${res.status}`);
      }
      return "ok";
    },
  };
}
