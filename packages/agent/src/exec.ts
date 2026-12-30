import { type ChildProcess, execFile, spawn } from "node:child_process";
import { createInterface } from "node:readline";

/** Resolves with stdout, rejects on a missing command, non-zero exit or timeout. No shell involved. */
export function run(command: string, args: string[], timeout = 10_000): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      args,
      { timeout, windowsHide: true, maxBuffer: 8 * 1024 * 1024, env: { ...process.env, LC_ALL: "C" } },
      (error, stdout) => (error ? reject(error) : resolve(stdout)),
    );
  });
}

const PS_PRELUDE = "$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.Encoding]::UTF8;";
export const powershellArgs = (script: string) => [
  "-NoProfile",
  "-NonInteractive",
  "-Command",
  PS_PRELUDE + script,
];
export const powershell = (script: string, timeout = 20_000) =>
  run("powershell.exe", powershellArgs(script), timeout);

/** Keeps a command running and hands over each line. Restarts it if it dies; gives up if it is missing. */
export function follow(command: string, args: string[], onLine: (line: string) => void): () => void {
  let child: ChildProcess | undefined;
  let timer: NodeJS.Timeout | undefined;
  let stopped = false;
  const start = () => {
    child = spawn(command, args, {
      windowsHide: true,
      stdio: ["ignore", "pipe", "ignore"],
      env: { ...process.env, LC_ALL: "C" },
    });
    child.on("error", () => {
      stopped = true;
    });
    if (child.stdout) createInterface({ input: child.stdout }).on("line", onLine);
    child.on("exit", () => {
      if (!stopped) timer = setTimeout(start, 10_000);
    });
  };
  start();
  return () => {
    stopped = true;
    clearTimeout(timer);
    child?.kill();
  };
}

/** Runs now, then waits `ms` after each run, so a slow run never overlaps the next. */
export function poll(ms: number, task: () => unknown): () => void {
  let timer: NodeJS.Timeout | undefined;
  let stopped = false;
  const tick = async () => {
    try {
      await task();
    } catch {
      // A probe can fail while the system starts or sleeps; the next one will tell.
    }
    if (!stopped) timer = setTimeout(tick, ms);
  };
  void tick();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
