import { z } from "zod";
import { powershell, run } from "./exec";

export async function lockScreen() {
  if (process.platform === "win32") return run("rundll32.exe", ["user32.dll,LockWorkStation"]);
  // Locks when macOS asks for the password right after the screen turns off (the default).
  if (process.platform === "darwin") return run("pmset", ["displaysleepnow"]);
  return run("loginctl", ["lock-sessions"]).catch(() => run("loginctl", ["lock-session"]));
}

export async function shutDown() {
  if (process.platform === "win32") return run("shutdown.exe", ["/s", "/f", "/t", "5"]);
  if (process.platform === "darwin")
    return run("osascript", ["-e", 'tell application "System Events" to shut down']);
  return run("systemctl", ["poweroff"]);
}

const Location = z.object({
  success: z.boolean().optional(),
  ip: z.string(),
  city: z.string().nullish(),
  country: z.string().nullish(),
  latitude: z.coerce.number(),
  longitude: z.coerce.number(),
});
/** City-level position from the public IP address. Only called when the owner asks, or in "PC volé" mode. */
export async function locate(url: string) {
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error("Service de localisation indisponible");
  const l = Location.parse(await res.json());
  return {
    detail: [l.city, l.country].filter(Boolean).join(", ") || l.ip,
    data: { ip: l.ip, latitude: l.latitude, longitude: l.longitude },
  };
}

/** A siren on a muted PC is useless. */
export async function raiseVolume() {
  if (process.platform === "darwin")
    return run("osascript", ["-e", "set volume output volume 100 without output muted"]);
  if (process.platform === "win32") {
    // The "volume up" key, 2 % at a time. It also unmutes.
    return powershell(
      "$k=New-Object -ComObject WScript.Shell; 1..50 | ForEach-Object { $k.SendKeys([char]175) }",
    );
  }
  await run("wpctl", ["set-mute", "@DEFAULT_AUDIO_SINK@", "0"]);
  return run("wpctl", ["set-volume", "@DEFAULT_AUDIO_SINK@", "1.0"]);
}
