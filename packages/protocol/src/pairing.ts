import { z } from "zod";

/** Contents of the QR code. The key never goes through the relay: it only travels from screen to camera. */
export const PairingPayload = z.object({
  relay: z.url({ protocol: /^https?$/ }),
  code: z.string().min(8).max(64),
  key: z.string().length(43),
  name: z.string().min(1).max(80),
});
export type PairingPayload = z.infer<typeof PairingPayload>;

export function encodePairing(p: PairingPayload): string {
  const q = [
    ["r", p.relay],
    ["c", p.code],
    ["k", p.key],
    ["n", p.name],
  ].map(([k, v]) => `${k}=${encodeURIComponent(v as string)}`);
  return `autosec://pair?${q.join("&")}`;
}

export function decodePairing(text: string): PairingPayload | null {
  const match = /^autosec:\/\/pair\/?\?(.+)$/.exec(text.trim());
  if (!match) return null;
  try {
    const params = new Map(
      (match[1] as string).split("&").map((pair) => {
        const at = pair.indexOf("=");
        return [pair.slice(0, at), decodeURIComponent(pair.slice(at + 1))] as const;
      }),
    );
    const parsed = PairingPayload.safeParse({
      relay: params.get("r"),
      code: params.get("c"),
      key: params.get("k"),
      name: params.get("n"),
    });
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
