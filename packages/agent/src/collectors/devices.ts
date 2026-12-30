import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cpu, diskLayout, graphics, mem } from "systeminformation";
import { follow, poll, powershellArgs, run } from "../exec";
import { type Collector, changes } from "./types";

const HUB_CLASS = "09";

export function readLinuxUsb(root = "/sys/bus/usb/devices"): Map<string, string> {
  const out = new Map<string, string>();
  for (const dir of readdirSync(root)) {
    const read = (file: string) => {
      try {
        return readFileSync(join(root, dir, file), "utf8").trim();
      } catch {
        return "";
      }
    };
    const vendor = read("idVendor");
    if (!vendor || read("bDeviceClass") === HUB_CLASS) continue;
    const id = `${vendor}:${read("idProduct")}`;
    const name = [read("manufacturer"), read("product")].filter(Boolean).join(" ") || `Appareil ${id}`;
    out.set(`${dir}/${id}/${read("serial")}`, name);
  }
  return out;
}

/** `ioreg -p IOUSB -w0`: "+-o USB Receiver@14100000  <class IOUSBHostDevice, id 0x1000, ...>" */
export function parseIoreg(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of text.matchAll(/\+-o (.+?)@([0-9a-f]+)\s+<class (\w+)/gi)) {
    if (m[3] === "IOUSBHostDevice" && !/\bhub\b/i.test(m[1] as string))
      out.set(`${m[1]}@${m[2]}`, m[1] as string);
  }
  return out;
}

export function parseWindowsUsb(line: string): Map<string, string> {
  const rows = JSON.parse(line) as { i: string; n: string | null }[];
  // &MI_xx are the functions of one composite device.
  return new Map(rows.filter((r) => !r.i.includes("&MI_")).map((r) => [r.i, r.n ?? "Appareil USB"]));
}
const WINDOWS_LOOP = `while($true){ $a=@(Get-CimInstance Win32_PnPEntity -Filter "DeviceID LIKE 'USB\\\\VID%' AND Service <> 'USBHUB3'" | ForEach-Object { @{i=$_.DeviceID;n=$_.Name} }); ConvertTo-Json -Compress -InputObject $a; Start-Sleep 3 }`;

export const usb: Collector = {
  name: "usb",
  shared: true,
  start(ctx) {
    const diff = changes<string>(
      (_, name) => ctx.report("usb.connected", { detail: name, data: { device: name } }),
      (_, name) => ctx.report("usb.disconnected", { detail: name, data: { device: name } }),
    );
    if (process.platform === "linux") return poll(1_500, () => diff(readLinuxUsb()));
    if (process.platform === "darwin")
      return poll(3_000, async () => diff(parseIoreg(await run("ioreg", ["-p", "IOUSB", "-w0"]))));
    return follow("powershell.exe", powershellArgs(WINDOWS_LOOP), (line) => {
      try {
        diff(parseWindowsUsb(line));
      } catch {
        // Partial line while PowerShell stops.
      }
    });
  },
};

/** What is inside the case. External drives are excluded: they come and go. */
async function inventory(): Promise<string[]> {
  const [disks, memory, processor, gpus] = await Promise.all([diskLayout(), mem(), cpu(), graphics()]);
  const parts = disks
    .filter((d) => d.interfaceType !== "USB" && d.size > 0)
    .map((d) => `Disque ${d.name} (${d.serialNum || "sans numéro"})`);
  parts.push(`Mémoire ${Math.round(memory.total / 2 ** 30)} Go`);
  parts.push(`Processeur ${processor.manufacturer} ${processor.brand}`.trim());
  for (const g of gpus.controllers) if (g.bus !== "USB" && g.model) parts.push(`Carte graphique ${g.model}`);
  return parts.sort();
}

export function compareInventory(before: string[], now: string[]): string | null {
  const removed = before.filter((p) => !now.includes(p)).map((p) => `Retiré : ${p}`);
  const added = now.filter((p) => !before.includes(p)).map((p) => `Ajouté : ${p}`);
  return removed.length + added.length ? [...removed, ...added].join(". ") : null;
}

export const hardware: Collector = {
  name: "hardware",
  shared: true,
  start(ctx) {
    return poll(15 * 60_000, async () => {
      const now = await inventory();
      const before = ctx.state.get<string[]>("inventory");
      const change = before && compareInventory(before, now);
      if (change) ctx.report("hardware.changed", { detail: change.slice(0, 500) });
      if (!before || change) ctx.state.set("inventory", now);
    });
  },
};

/** Some desktop motherboards have a case switch, which Linux exposes. Windows and macOS do not. */
export const caseSwitch: Collector = {
  name: "case-switch",
  shared: true,
  start(ctx) {
    const root = "/sys/class/hwmon";
    if (process.platform !== "linux" || !existsSync(root)) return () => {};
    const files = readdirSync(root).flatMap((d) =>
      readdirSync(join(root, d))
        .filter((f) => /^intrusion\d+_alarm$/.test(f))
        .map((f) => join(root, d, f)),
    );
    if (files.length === 0) return () => {};
    let open = ctx.state.get<boolean>("caseOpen") ?? false;
    return poll(5_000, () => {
      const now = files.some((f) => readFileSync(f, "utf8").trim() === "1");
      if (now === open) return;
      open = now;
      ctx.state.set("caseOpen", now);
      if (now) ctx.report("hardware.case_opened");
    });
  },
};
