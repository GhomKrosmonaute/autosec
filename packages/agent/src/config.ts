import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  unwatchFile,
  watchFile,
  writeFileSync,
} from "node:fs";
import { homedir, hostname } from "node:os";
import { join } from "node:path";
import { EventTypeSchema, Mode, NotifyPolicySchema, Previews, Schedule } from "@autosec/protocol";
import { z } from "zod";

/** The network name can be a long address given by the internet provider: keep its first part, if readable. */
function defaultName() {
  const first = hostname().split(".")[0] ?? "";
  return first &&
    first !== "localhost" &&
    first.length <= 24 &&
    !/^(\d+$|ip-?\d|.*[0-9a-f]+-[0-9a-f]+-[0-9a-f]+-)/i.test(first)
    ? first
    : "Mon PC";
}

export const AgentConfig = z.object({
  relayUrl: z.string().default(""),
  deviceId: z.string().default(""),
  deviceToken: z.string().default(""),
  /** End-to-end key shared with the phones through the QR code. */
  key: z.string().default(""),
  name: z.string().default(defaultName),
  mode: Mode.default("disarmed"),
  /** Automatic modes only undo what they did themselves. */
  modeSetBy: z.enum(["user", "schedule", "lock"]).default("user"),
  policies: z.partialRecord(EventTypeSchema, NotifyPolicySchema).default({}),
  previews: Previews.default("type"),
  schedule: Schedule.default({ enabled: false, from: 23 * 60, to: 7 * 60, days: [0, 1, 2, 3, 4, 5, 6] }),
  armOnLock: z.boolean().default(false),
  pinHash: z.string().nullable().default(null),
  camera: z.boolean().default(false),
  idleMinutes: z.number().min(1).max(240).default(10),
  windowTitles: z.boolean().default(false),
  decoys: z.array(z.string()).default([]),
  watchedPaths: z.array(z.string()).default([]),
  knownNetworks: z.array(z.string()).default([]),
  lostMessage: z.string().default("Cet ordinateur a été volé. Il est suivi par son propriétaire."),
  locationUrl: z.url({ protocol: /^https$/ }).default("https://ipwho.is/"),
  habits: z
    .object({ enabled: z.boolean(), ollamaUrl: z.string(), model: z.string().nullable() })
    .default({ enabled: true, ollamaUrl: "http://127.0.0.1:11434", model: null }),
});
export type AgentConfig = z.infer<typeof AgentConfig>;

export function dataDir(): string {
  if (process.env.AUTOSEC_DIR) return process.env.AUTOSEC_DIR;
  if (process.platform === "win32")
    return join(process.env.APPDATA ?? join(homedir(), "AppData", "Roaming"), "Autosec");
  if (process.platform === "darwin") return join(homedir(), "Library", "Application Support", "Autosec");
  return join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "autosec");
}

export function writePrivate(path: string, text: string) {
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, text, { mode: 0o600 });
  renameSync(temporary, path);
}

/** Shared by the desktop app and the background service, which both watch the file. */
export class ConfigStore {
  readonly dir: string;
  private path: string;
  private current: AgentConfig;
  private lastText = "";
  private listeners = new Set<(c: AgentConfig, before: AgentConfig) => void>();

  constructor(dir = dataDir()) {
    this.dir = dir;
    this.path = join(dir, "agent.json");
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    if (process.platform !== "win32") chmodSync(dir, 0o700);
    this.current = this.read() ?? AgentConfig.parse({});
    watchFile(this.path, { interval: 1500, persistent: false }, () => {
      const next = this.read();
      if (next) this.apply(next);
    });
  }

  private read(): AgentConfig | null {
    if (!existsSync(this.path)) return null;
    const text = readFileSync(this.path, "utf8");
    if (text === this.lastText) return null;
    const config = AgentConfig.parse(JSON.parse(text));
    this.lastText = text;
    return config;
  }
  private apply(next: AgentConfig) {
    const before = this.current;
    this.current = next;
    for (const listener of this.listeners) listener(next, before);
  }

  get(): AgentConfig {
    return this.current;
  }
  update(patch: Partial<AgentConfig>) {
    // Start from the file: the other process may have just written.
    const next = AgentConfig.parse({ ...(this.read() ?? this.current), ...patch });
    this.lastText = JSON.stringify(next, null, 2);
    writePrivate(this.path, this.lastText);
    this.apply(next);
  }
  onChange(listener: (c: AgentConfig, before: AgentConfig) => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  close() {
    unwatchFile(this.path);
    this.listeners.clear();
  }
}
