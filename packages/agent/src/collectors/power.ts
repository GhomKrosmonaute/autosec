import { existsSync, readdirSync, readFileSync } from "node:fs";
import { uptime } from "node:os";
import { join } from "node:path";
import { battery } from "systeminformation";
import { poll, powershell } from "../exec";
import type { Collector } from "./types";

const SAME_BOOT_TOLERANCE_MS = 120_000;
const TICK_MS = 5_000;
const SLEEP_GAP_MS = 30_000;

/** Identifies the current start of the machine. */
async function bootMarker(): Promise<{ id: string } | { time: number }> {
  if (process.platform === "linux")
    return { id: readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim() };
  if (process.platform === "win32") {
    try {
      // With "fast startup", Windows hibernates its kernel: uptime does not restart, but event 27 is logged
      // with type 0 (cold) or 1 (fast startup). Type 2 is waking from hibernation.
      const out = await powershell(
        "Get-WinEvent -FilterHashtable @{LogName='System';ProviderName='Microsoft-Windows-Kernel-Boot';Id=27} -MaxEvents 10 | Where-Object { $_.Properties[0].Value -in 0,1 } | Select-Object -First 1 | ForEach-Object { $_.TimeCreated.Ticks }",
      );
      if (out.trim()) return { id: out.trim() };
    } catch {
      // Log cleared or disabled: fall back to uptime.
    }
  }
  return { time: Date.now() - uptime() * 1000 };
}

export const boot: Collector = {
  name: "boot",
  shared: true,
  start(ctx) {
    const check = async (): Promise<boolean> => {
      const marker = await bootMarker();
      const before = ctx.state.get<{ id?: string; time?: number }>("boot");
      ctx.state.set("boot", marker);
      const same =
        !before ||
        ("id" in marker
          ? before.id === marker.id
          : before.time !== undefined && Math.abs(before.time - marker.time) < SAME_BOOT_TOLERANCE_MS);
      if (!same) ctx.report("power.boot");
      return !same;
    };
    void check().catch(() => {});

    let last = Date.now();
    const timer = setInterval(() => {
      const gap = Date.now() - last;
      last = Date.now();
      if (gap < SLEEP_GAP_MS) return;
      void check()
        .catch(() => false)
        .then((booted) => {
          if (!booted)
            ctx.report("power.resume", { detail: `Après ${formatDuration(gap)}`, data: { sleptMs: gap } });
        });
    }, TICK_MS);
    return () => clearInterval(timer);
  },
};

export function formatDuration(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return `${Math.max(1, minutes)} min`;
  const hours = Math.floor(minutes / 60);
  return hours < 48
    ? `${hours} h ${String(minutes % 60).padStart(2, "0")}`
    : `${Math.round(hours / 24)} jours`;
}

const SUPPLIES = "/sys/class/power_supply";
export function readLinuxPower(root = SUPPLIES): { charging: boolean | null; battery: number | null } {
  let charging: boolean | null = null;
  let level: number | null = null;
  if (!existsSync(root)) return { charging, battery: level };
  const read = (name: string, file: string) => {
    try {
      return readFileSync(join(root, name, file), "utf8").trim();
    } catch {
      return "";
    }
  };
  for (const name of readdirSync(root)) {
    const type = read(name, "type");
    if (type === "Mains" || type === "USB") charging = charging === true || read(name, "online") === "1";
    // "Device" scope is a wireless mouse or headset.
    else if (type === "Battery" && read(name, "scope") !== "Device")
      level = Number(read(name, "capacity")) || 0;
  }
  return level === null ? { charging: null, battery: null } : { charging, battery: level };
}

export const charger: Collector = {
  name: "charger",
  shared: true,
  start(ctx) {
    if (process.platform === "linux") {
      return poll(3_000, () => {
        const p = readLinuxPower();
        ctx.setPower(p.charging, p.battery);
      });
    }
    // Slower to query here; the desktop app also forwards the system's own signal immediately.
    return poll(20_000, async () => {
      const [b] = await battery();
      if (b) ctx.setPower(b.acConnected, b.percent === null ? null : Math.round(b.percent));
    });
  },
};
