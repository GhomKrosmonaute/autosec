import { Agent } from "./agent";
import { ConfigStore } from "./config";
import { follow, run } from "./exec";

/** Background service: watches the PC from power-on, before anyone logs in. No screen, no camera. */
const at = process.argv.indexOf("--dir");
const config = new ConfigStore(at > 0 ? process.argv[at + 1] : undefined);
const agent = new Agent({ source: "sentinel", config });
agent.start();

let leaving = false;
async function leave(type: "power.shutdown" | "power.suspend") {
  if (leaving) return;
  leaving = true;
  agent.report(type);
  await agent.goodbye();
}

if (process.platform === "linux") {
  follow("gdbus", ["monitor", "--system", "--dest", "org.freedesktop.login1"], (line) => {
    if (/PrepareForShutdown \(true/.test(line)) void leave("power.shutdown");
    if (/PrepareForSleep \(true/.test(line)) void leave("power.suspend");
    if (/PrepareForSleep \(false/.test(line)) leaving = false;
  });
}

async function onSignal() {
  if (!leaving) {
    const systemState =
      process.platform === "linux"
        ? await run("systemctl", ["is-system-running"]).catch((e) => String(e.stdout ?? ""))
        : "";
    // Stopping the service by hand is an alert; being stopped by a shutdown is not.
    if (process.platform === "linux" && !systemState.includes("stopping")) {
      agent.report("tamper.quit", { detail: "Service de veille arrêté" });
    } else agent.report("power.shutdown");
  }
  await agent.stop({ goodbye: true });
  process.exit(0);
}
for (const signal of ["SIGTERM", "SIGINT"] as const) process.once(signal, () => void onSignal());
