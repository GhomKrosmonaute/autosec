import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { app } from "electron";

/** Starts with the user's session, straight to the tray. */
export function enableAutostart() {
  if (!app.isPackaged) return;
  if (process.platform !== "linux")
    return app.setLoginItemSettings({ openAtLogin: true, args: ["--hidden"] });
  const dir = join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "autostart");
  mkdirSync(dir, { recursive: true });
  const program = (process.env.APPIMAGE ?? process.execPath)
    .replace(/(["\\`$])/g, "\\$1")
    .replaceAll("%", "%%");
  writeFileSync(
    join(dir, "autosec.desktop"),
    `[Desktop Entry]\nType=Application\nName=Autosec\nExec="${program}" --hidden\nIcon=autosec\nTerminal=false\n`,
  );
}
