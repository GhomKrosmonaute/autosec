import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { poll } from "../exec";
import type { Collector } from "./types";

/** Places someone would edit to come back later: SSH keys, startup programs, name resolution. */
export function sensitivePaths(): string[] {
  const home = homedir();
  const common = [join(home, ".ssh", "authorized_keys")];
  if (process.platform === "win32") {
    const programData = process.env.ProgramData ?? "C:\\ProgramData";
    const startup = ["Microsoft", "Windows", "Start Menu", "Programs", "Startup"];
    return [
      ...common,
      join(process.env.SystemRoot ?? "C:\\Windows", "System32", "drivers", "etc", "hosts"),
      join(programData, "ssh", "administrators_authorized_keys"),
      join(process.env.APPDATA ?? "", ...startup),
      join(programData, ...startup),
    ];
  }
  common.push("/etc/hosts", join(home, ".profile"), join(home, ".bashrc"), join(home, ".zshrc"));
  if (process.platform === "darwin")
    return [...common, join(home, "Library/LaunchAgents"), "/Library/LaunchAgents", "/Library/LaunchDaemons"];
  return [
    ...common,
    "/etc/passwd",
    "/etc/systemd/system",
    join(home, ".config/autostart"),
    join(home, ".config/systemd/user"),
  ];
}

export function fingerprint(path: string): string {
  try {
    const hash = createHash("sha256");
    if (statSync(path).isDirectory()) {
      for (const name of readdirSync(path).sort())
        hash.update(`${name}:${statSync(join(path, name), { throwIfNoEntry: false })?.mtimeMs}\n`);
    } else hash.update(readFileSync(path));
    return hash.digest("base64url");
  } catch {
    return "absent";
  }
}

export const integrity: Collector = {
  name: "integrity",
  shared: true,
  start(ctx) {
    return poll(20_000, () => {
      const before = ctx.state.get<Record<string, string>>("fingerprints") ?? {};
      const now: Record<string, string> = {};
      let changed = false;
      for (const path of [...sensitivePaths(), ...ctx.config.get().watchedPaths]) {
        now[path] = fingerprint(path);
        if (before[path] === now[path]) continue;
        changed = true;
        // Compared with the last run, so edits made while Autosec was off are caught too.
        if (before[path] !== undefined) ctx.report("file.changed", { detail: path });
      }
      if (changed) ctx.state.set("fingerprints", now);
    });
  },
};
