import { follow, poll, powershellArgs, run } from "../exec";
import { type Collector, changes } from "./types";

export interface AppInfo {
  name: string;
  title?: string;
}

const LAUNCHERS = /^(gnome|flatpak|kde|plasma|snap|cinnamon|xfce|cosmic|niri|hyprland|sway)-/;
const BACKGROUND = /SettingsDaemon|session.?manager|cgroupify|xdg-desktop-portal|at-spi|autostart/i;

/** GNOME, KDE and others start each app in a systemd unit named after it: works on Wayland, no extension. */
export function parseSystemdApps(text: string): Map<string, AppInfo> {
  const out = new Map<string, AppInfo>();
  for (const line of text.split("\n")) {
    const unit = line.trim().split(/\s+/)[0] ?? "";
    const m = /^app-(.+)\.(scope|service)$/.exec(unit);
    if (!m || BACKGROUND.test(unit)) continue;
    const id = (m[1] as string)
      .replace(/[-@][0-9a-f]+$/i, "")
      .replace(LAUNCHERS, "")
      .replace(/\\x([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16)));
    out.set(id, { name: id.split(".").at(-1) as string });
  }
  return out;
}

/** `wmctrl -lx`: id, desktop, class, host, title. */
export function parseWmctrl(text: string): Map<string, AppInfo> {
  const out = new Map<string, AppInfo>();
  for (const line of text.split("\n")) {
    const m = /^\S+\s+-?\d+\s+(\S+)\s+\S+\s*(.*)$/.exec(line);
    if (m) out.set(m[1] as string, { name: (m[1] as string).split(".").at(-1) as string, title: m[2] });
  }
  return out;
}

/** `lsappinfo visibleProcessList`: ASN:0x0-0x1d01d-"Firefox": ASN:... (spaces shown as underscores) */
export function parseLsappinfo(text: string): Map<string, AppInfo> {
  return new Map(
    [...text.matchAll(/-"([^"]+)"/g)].map((m) => [
      m[1] as string,
      { name: (m[1] as string).replaceAll("_", " ") },
    ]),
  );
}

/** One JSON array per line, from the PowerShell loop below. */
export function parseWindowsApps(line: string): Map<string, AppInfo> {
  const rows = JSON.parse(line) as { n: string; t: string }[];
  return new Map(rows.map((r) => [r.n, { name: r.n, title: r.t }]));
}

const WINDOWS_LOOP = `while($true){ $a=@(Get-Process | Where-Object { $_.MainWindowTitle } | ForEach-Object { @{n=$_.ProcessName;t=$_.MainWindowTitle} }); ConvertTo-Json -Compress -InputObject $a; Start-Sleep 3 }`;

export const apps: Collector = {
  name: "apps",
  shared: false,
  start(ctx) {
    const detail = (a: AppInfo) =>
      a.title && ctx.config.get().windowTitles ? `${a.name} : ${a.title.slice(0, 200)}` : a.name;
    const diff = changes<AppInfo>(
      (_, a) => ctx.report("app.opened", { detail: detail(a), data: { app: a.name } }),
      (_, a) => ctx.report("app.closed", { detail: a.name, data: { app: a.name } }),
    );
    if (process.platform === "win32") {
      return follow("powershell.exe", powershellArgs(WINDOWS_LOOP), (line) => {
        try {
          diff(parseWindowsApps(line));
        } catch {
          // Partial line while PowerShell stops.
        }
      });
    }
    if (process.platform === "darwin") {
      return poll(3_000, async () => diff(parseLsappinfo(await run("lsappinfo", ["visibleProcessList"]))));
    }
    // Desktops that do not use systemd units still list their windows through X11.
    let useWmctrl: boolean | undefined;
    return poll(2_000, async () => {
      if (useWmctrl) return diff(parseWmctrl(await run("wmctrl", ["-lx"])));
      const found = parseSystemdApps(
        await run("systemctl", [
          "--user",
          "list-units",
          "app-*",
          "--plain",
          "--no-legend",
          "--no-pager",
        ]).catch(() => ""),
      );
      if (useWmctrl === undefined && found.size === 0 && process.env.XDG_SESSION_TYPE === "x11") {
        useWmctrl = await run("wmctrl", ["-m"]).then(
          () => true,
          () => false,
        );
        if (useWmctrl) return;
      }
      if (found.size) useWmctrl = false;
      diff(found);
    });
  },
};
