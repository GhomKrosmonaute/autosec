import { existsSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { poll } from "../exec";
import type { Collector } from "./types";

/**
 * Systems only refresh a file's access date when it is older than its modification date. Putting it there
 * on purpose makes the very next read visible, without any driver.
 */
function setTrap(path: string): { read: number; written: number } {
  const day = 86_400_000;
  utimesSync(path, new Date(Date.now() - 3 * day), new Date(Date.now() - 2 * day));
  const s = statSync(path);
  return { read: s.atimeMs, written: s.mtimeMs };
}

export const decoys: Collector = {
  name: "decoys",
  shared: false,
  start(ctx) {
    const traps = new Map<string, { read: number; written: number }>();
    return poll(2_000, () => {
      const paths = ctx.config.get().decoys;
      for (const path of traps.keys()) if (!paths.includes(path)) traps.delete(path);
      for (const path of paths) {
        const trap = traps.get(path);
        if (!existsSync(path)) {
          if (trap) ctx.report("file.decoy", { detail: `${basename(path)} a été supprimé ou déplacé` });
          traps.delete(path);
          continue;
        }
        const s = statSync(path);
        if (trap && s.mtimeMs !== trap.written)
          ctx.report("file.decoy", { detail: `${basename(path)} a été modifié` });
        else if (trap && s.atimeMs !== trap.read)
          ctx.report("file.decoy", { detail: `${basename(path)} a été ouvert` });
        else if (trap) continue;
        traps.set(path, setTrap(path));
      }
    });
  },
};

/** Writes a believable but worthless file. Never overwrites anything. */
export function createDecoy(path: string) {
  writeFileSync(
    path,
    "Comptes (à ranger)\n\nbanque : voir carnet\nmail perso : Soleil-Tiroir-48\nassurance : 7Pivoine!moulin\n",
    { flag: "wx", mode: 0o600 },
  );
}
