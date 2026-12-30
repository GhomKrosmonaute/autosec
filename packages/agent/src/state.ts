import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import type { EventEnvelope } from "@autosec/protocol";
import { writePrivate } from "./config";

/** Small persistent values, one file per process so the two never overwrite each other. */
export class StateFile {
  private values: Record<string, unknown> = {};
  constructor(private path: string) {
    try {
      if (existsSync(path)) this.values = JSON.parse(readFileSync(path, "utf8"));
    } catch {
      // Corrupted after a power cut: start again rather than stay silent.
    }
  }
  get<T>(key: string): T | undefined {
    return this.values[key] as T | undefined;
  }
  set(key: string, value: unknown) {
    this.values[key] = value;
    writePrivate(this.path, JSON.stringify(this.values));
  }
}

const MAX_WAITING = 2000;

/** Events wait here, already encrypted, until the relay confirms them. Survives power cuts. */
export class Outbox {
  private names: string[];
  constructor(private dir: string) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    this.names = readdirSync(dir)
      .filter((n) => n.endsWith(".json"))
      .sort();
  }
  add(seq: number, event: EventEnvelope) {
    const name = `${String(seq).padStart(12, "0")}.${event.id}.json`;
    writePrivate(join(this.dir, name), JSON.stringify(event));
    this.names.push(name);
    if (this.names.length > MAX_WAITING) this.remove(this.names[0] as string);
  }
  /** Oldest first, skipping ids already in flight. */
  next(inFlight: Set<string>): EventEnvelope | null {
    for (const name of [...this.names]) {
      if (inFlight.has(name.split(".")[1] as string)) continue;
      try {
        return JSON.parse(readFileSync(join(this.dir, name), "utf8"));
      } catch {
        this.remove(name);
      }
    }
    return null;
  }
  ack(id: string) {
    const name = this.names.find((n) => n.split(".")[1] === id);
    if (name) this.remove(name);
  }
  private remove(name: string) {
    this.names = this.names.filter((n) => n !== name);
    try {
      unlinkSync(join(this.dir, name));
    } catch {
      // Already gone.
    }
  }
  clear() {
    for (const name of [...this.names]) this.remove(name);
  }
  get size() {
    return this.names.length;
  }
}
