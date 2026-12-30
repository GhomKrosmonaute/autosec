import { follow, poll, powershellArgs, run } from "../exec";
import { type Collector, changes } from "./types";

interface LinuxSession {
  session: string;
  user: string;
  class: string;
  remote: boolean;
  remoteHost: string;
  type: string;
  locked: boolean;
}

/** `loginctl show-session a b c` prints one KEY=value block per session, separated by blank lines. */
export function parseLoginctl(text: string): LinuxSession[] {
  return text
    .split(/\n\s*\n/)
    .map(
      (block) =>
        new Map(block.split("\n").map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)])),
    )
    .filter((m) => m.get("Id"))
    .map((m) => ({
      session: m.get("Id") as string,
      user: m.get("Name") ?? "",
      class: m.get("Class") ?? "",
      remote: m.get("Remote") === "yes",
      remoteHost: m.get("RemoteHost") ?? "",
      type: m.get("Type") ?? "",
      locked: m.get("LockedHint") === "yes",
    }));
}

/** Remote logins listed by `who` (macOS): "name ttys001 Dec 25 21:00 (192.168.1.20)". */
export function parseWho(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of text.split("\n")) {
    const m = /^(\S+)\s+(\S+)\s+.*\(([^)]+)\)\s*$/.exec(line);
    if (m && !(m[3] as string).startsWith(":")) out.set(`${m[2]}@${m[3]}`, `${m[1]} depuis ${m[3]}`);
  }
  return out;
}

/** Remote Desktop sessions in `qwinsta`: names look like rdp-tcp#12. State names are translated, so ignored. */
export function parseQwinsta(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of text.split("\n")) {
    const m = /^[\s>](rdp-tcp#\d+)\s+(\S+)/i.exec(line);
    if (m) out.set(m[1] as string, `${m[2]} (Bureau à distance)`);
  }
  return out;
}

export const sessions: Collector = {
  name: "sessions",
  shared: true,
  start(ctx) {
    if (process.platform === "linux") {
      const diff = changes<LinuxSession>(
        (_, s) => {
          if (s.remote)
            ctx.report("session.remote", {
              detail: `${s.user} depuis ${s.remoteHost || "une adresse inconnue"}`,
            });
          else ctx.report("session.login", { detail: s.user, data: { type: s.type } });
        },
        (_, s) => ctx.report("session.logout", { detail: s.user }),
      );
      return poll(3_000, async () => {
        const list = await run("loginctl", ["list-sessions", "--no-legend"]);
        const ids = list
          .split("\n")
          .map((l) => l.trim().split(/\s+/)[0])
          .filter((id): id is string => !!id);
        const props = ["Id", "Name", "Class", "Remote", "RemoteHost", "Type", "LockedHint"].flatMap((p) => [
          "-p",
          p,
        ]);
        const all = ids.length
          ? parseLoginctl(await run("loginctl", ["show-session", ...ids, ...props]))
          : [];
        const users = all.filter((s) => s.class === "user");
        diff(new Map(users.map((s) => [s.session, s])));
        const graphical = users.filter((s) => !s.remote && (s.type === "wayland" || s.type === "x11"));
        if (graphical.length) ctx.setLocked(graphical.every((s) => s.locked));
      });
    }
    const diff = changes<string>(
      (_, who) => ctx.report("session.remote", { detail: who }),
      () => {},
    );
    return process.platform === "win32"
      ? poll(10_000, async () => diff(parseQwinsta(await run("qwinsta.exe", []))))
      : poll(10_000, async () => diff(parseWho(await run("who", []))));
  },
};

/** Null when the line is not a refused password; otherwise a short description. */
export function parseLinuxAuth(line: string): string | null {
  const pam = /pam_unix\(([^:)]+):auth\): authentication failure;.*?(?:\suser=(\S+))?\s*$/.exec(line);
  if (pam) return [pam[2], pam[1]].filter(Boolean).join(", ");
  const ssh = /Failed (?:password|publickey) for (?:invalid user )?(\S+) from (\S+)/.exec(line);
  return ssh ? `${ssh[1]}, SSH depuis ${ssh[2]}` : null;
}

export const authFailures: Collector = {
  name: "auth-failures",
  shared: true,
  start(ctx) {
    let last = 0;
    const failed = (detail: string) => {
      // One mistyped password writes several log lines.
      if (Date.now() - last < 2_000) return;
      last = Date.now();
      ctx.report("auth.failed", { detail: detail || undefined });
    };
    if (process.platform === "linux") {
      return follow(
        "journalctl",
        ["-f", "-n", "0", "-o", "cat", "SYSLOG_FACILITY=10", "+", "SYSLOG_FACILITY=4"],
        (line) => {
          const who = parseLinuxAuth(line);
          if (who !== null) failed(who);
        },
      );
    }
    if (process.platform === "darwin") {
      return follow(
        "/usr/bin/log",
        [
          "stream",
          "--style",
          "compact",
          "--predicate",
          'process == "opendirectoryd" AND eventMessage CONTAINS "Authentication failed"',
        ],
        (line) => {
          if (line.includes("Authentication failed")) failed("");
        },
      );
    }
    // The Security log needs elevated rights: the background service has them, the desktop app does not.
    return follow(
      "powershell.exe",
      powershellArgs(
        "$since=Get-Date; while($true){ Start-Sleep 3; $now=Get-Date; Get-WinEvent -FilterHashtable @{LogName='Security';Id=4625;StartTime=$since} -ErrorAction SilentlyContinue | ForEach-Object { $_.Properties[5].Value }; $since=$now }",
      ),
      (line) => failed(line.trim()),
    );
  },
};
