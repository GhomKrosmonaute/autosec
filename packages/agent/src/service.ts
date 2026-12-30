import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { powershell, run } from "./exec";

/** Installs the background service, after the system's own administrator prompt. */

export interface ServiceOptions {
  /** Program able to run the script: Electron (as Node) or node itself. */
  runtime: string;
  script: string;
  configDir: string;
  user: string;
}

const LINUX_UNIT = "/etc/systemd/system/autosec.service";
const MAC_PLIST = "/Library/LaunchDaemons/app.autosec.sentinel.plist";
const INSTALL_DIR = "/usr/local/lib/autosec";
const TASK = "Autosec Sentinel";
const PROMPT_TIMEOUT_MS = 180_000;

const shellQuote = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;
const psQuote = (s: string) => `'${s.replaceAll("'", "''")}'`;
const xml = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
/** systemd expands % and $ inside values. */
const unitQuote = (s: string) =>
  `"${s.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("%", "%%").replaceAll("$", "$$$$")}"`;

export const linuxUnit = (o: ServiceOptions) => `[Unit]
Description=Autosec, surveillance du PC des le demarrage
Wants=network-online.target
After=network-online.target

[Service]
User=${o.user}
SupplementaryGroups=systemd-journal
Environment=ELECTRON_RUN_AS_NODE=1
ExecStart=${unitQuote(o.runtime)} ${unitQuote(`${INSTALL_DIR}/sentinel.mjs`)} --dir ${unitQuote(o.configDir)}
Restart=always
RestartSec=5
TimeoutStopSec=10
NoNewPrivileges=true
ProtectSystem=strict
ReadWritePaths=${unitQuote(o.configDir)}
PrivateTmp=true

[Install]
WantedBy=multi-user.target
`;

export const macPlist = (o: ServiceOptions) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>app.autosec.sentinel</string>
<key>UserName</key><string>${xml(o.user)}</string>
<key>EnvironmentVariables</key><dict><key>ELECTRON_RUN_AS_NODE</key><string>1</string></dict>
<key>ProgramArguments</key><array>
<string>${xml(o.runtime)}</string><string>${INSTALL_DIR}/sentinel.mjs</string><string>--dir</string><string>${xml(o.configDir)}</string>
</array>
<key>RunAtLoad</key><true/><key>KeepAlive</key><true/>
</dict></plist>
`;

/** S4U: runs as the user before logon without storing a password. Elevated to read refused passwords. */
export const windowsScript = (o: ServiceOptions) => {
  const command = `/d /s /c "set ELECTRON_RUN_AS_NODE=1&& "${o.runtime}" "${o.script}" --dir "${o.configDir}""`;
  return `$ErrorActionPreference='Stop'
$action = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument ${psQuote(command)}
$trigger = New-ScheduledTaskTrigger -AtStartup
$principal = New-ScheduledTaskPrincipal -UserId ${psQuote(o.user)} -LogonType S4U -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero)
Register-ScheduledTask -TaskName '${TASK}' -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
Start-ScheduledTask -TaskName '${TASK}'
`;
};

async function elevate(script: string) {
  try {
    if (process.platform === "win32") {
      const encoded = Buffer.from(script, "utf16le").toString("base64");
      await powershell(
        `$p = Start-Process powershell.exe -Verb RunAs -Wait -PassThru -WindowStyle Hidden -ArgumentList '-NoProfile','-NonInteractive','-EncodedCommand','${encoded}'; exit $p.ExitCode`,
        PROMPT_TIMEOUT_MS,
      );
    } else if (process.platform === "darwin") {
      const quoted = script.replaceAll("\\", "\\\\").replaceAll('"', '\\"');
      await run(
        "osascript",
        ["-e", `do shell script "${quoted}" with administrator privileges`],
        PROMPT_TIMEOUT_MS,
      );
    } else await run("pkexec", ["/bin/sh", "-c", script], PROMPT_TIMEOUT_MS);
  } catch {
    throw new Error("Opération annulée ou refusée par le système.");
  }
}

/** A service cannot run programs from a home folder or a mounted AppImage. */
function systemRuntime(runtime: string): string {
  if (process.platform !== "linux" || /^\/(opt|usr)\//.test(runtime)) return runtime;
  for (const candidate of ["/usr/bin/node", "/usr/local/bin/node"])
    if (existsSync(candidate)) return candidate;
  throw new Error("Installez Autosec avec le paquet .deb ou .rpm pour activer la veille dès le démarrage.");
}

export async function installSentinel(o: Omit<ServiceOptions, "user">) {
  const options = { ...o, runtime: systemRuntime(o.runtime), user: userInfo().username };
  if (process.platform === "win32") return elevate(windowsScript(options));
  const dir = mkdtempSync(join(tmpdir(), "autosec-"));
  const definition = join(dir, "service");
  const isMac = process.platform === "darwin";
  writeFileSync(definition, isMac ? macPlist(options) : linuxUnit(options), { mode: 0o600 });
  const target = isMac ? MAC_PLIST : LINUX_UNIT;
  try {
    await elevate(
      [
        "set -e",
        `mkdir -p ${INSTALL_DIR}`,
        `cp ${shellQuote(o.script)} ${INSTALL_DIR}/sentinel.mjs`,
        `cp ${shellQuote(definition)} ${target}`,
        `chown -R root ${INSTALL_DIR} ${target}`,
        `chmod 755 ${INSTALL_DIR}`,
        `chmod 644 ${INSTALL_DIR}/sentinel.mjs ${target}`,
        ...(isMac
          ? [
              `launchctl bootout system ${MAC_PLIST} 2>/dev/null || true`,
              `launchctl bootstrap system ${MAC_PLIST}`,
            ]
          : [
              `if command -v restorecon >/dev/null; then restorecon -R ${INSTALL_DIR} ${target}; fi`,
              "systemctl daemon-reload",
              "systemctl enable autosec.service",
              "systemctl restart autosec.service",
            ]),
      ].join("\n"),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export async function uninstallSentinel() {
  if (process.platform === "win32") {
    return elevate(
      `Stop-ScheduledTask -TaskName '${TASK}'; Unregister-ScheduledTask -TaskName '${TASK}' -Confirm:$false`,
    );
  }
  return elevate(
    process.platform === "darwin"
      ? `launchctl bootout system ${MAC_PLIST} || true\nrm -f ${MAC_PLIST} ${INSTALL_DIR}/sentinel.mjs`
      : `systemctl disable --now autosec.service || true\nrm -f ${LINUX_UNIT} ${INSTALL_DIR}/sentinel.mjs\nsystemctl daemon-reload`,
  );
}

export async function isSentinelInstalled(): Promise<boolean> {
  if (process.platform === "linux") return existsSync(LINUX_UNIT);
  if (process.platform === "darwin") return existsSync(MAC_PLIST);
  return run("schtasks.exe", ["/query", "/tn", TASK]).then(
    () => true,
    () => false,
  );
}
