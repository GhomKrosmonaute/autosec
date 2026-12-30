import type { EventType } from "@autosec/protocol";
import type { ConfigStore } from "../config";
import type { StateFile } from "../state";

export interface Details {
  detail?: string;
  data?: Record<string, string | number | boolean>;
  image?: string;
}

export interface CollectorContext {
  report(type: EventType, details?: Details): void;
  /** Several sources may notice the same thing (Electron, polling): these only report real changes. */
  setPower(charging: boolean | null, battery: number | null): void;
  setLocked(locked: boolean): void;
  setNetwork(name: string | null): void;
  config: ConfigStore;
  state: StateFile;
}

export interface Collector {
  name: string;
  /** Also works without a user session: left to the background service when it is connected. */
  shared: boolean;
  start(ctx: CollectorContext): () => void;
}

/** Compares successive snapshots. The first one is the reference and reports nothing. */
export function changes<T>(onAdded: (id: string, v: T) => void, onRemoved: (id: string, v: T) => void) {
  let known: Map<string, T> | null = null;
  return (now: Map<string, T>) => {
    if (known) {
      for (const [id, v] of now) if (!known.has(id)) onAdded(id, v);
      for (const [id, v] of known) if (!now.has(id)) onRemoved(id, v);
    }
    known = now;
  };
}
