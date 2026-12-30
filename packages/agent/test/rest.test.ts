import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { createDecoy, decoys } from "../src/collectors/decoys";
import type { CollectorContext } from "../src/collectors/types";
import { ConfigStore } from "../src/config";
import { hashPin, verifyPin } from "../src/pin";
import { isScheduled } from "../src/schedule";
import { linuxUnit, macPlist, windowsScript } from "../src/service";
import { Outbox } from "../src/state";

const tmp = () => mkdtempSync(join(tmpdir(), "autosec-test-"));

it("handles schedules that span midnight", () => {
  const s = { enabled: true, from: 22 * 60, to: 7 * 60, days: [5] }; // Friday night
  expect(isScheduled(s, new Date(2026, 5, 5, 23))).toBe(true);
  expect(isScheduled(s, new Date(2026, 5, 6, 6))).toBe(true);
  expect(isScheduled(s, new Date(2026, 5, 6, 23))).toBe(false);
  expect(isScheduled(s, new Date(2026, 5, 5, 6))).toBe(false);
});

it("keeps unsent events across restarts, in order", () => {
  const dir = tmp();
  const event = (id: string) => ({ id, at: 1, severity: "info" as const, notify: false, box: "x" });
  const first = new Outbox(dir);
  first.add(9, event("a"));
  first.add(10, event("b"));
  const second = new Outbox(dir);
  expect(second.next(new Set())?.id).toBe("a");
  expect(second.next(new Set(["a"]))?.id).toBe("b");
  second.ack("a");
  expect(new Outbox(dir).size).toBe(1);
});

it("stores the PIN hashed", () => {
  const hash = hashPin("4821");
  expect(hash).not.toContain("4821");
  expect(verifyPin("4821", hash)).toBe(true);
  expect(verifyPin("4822", hash)).toBe(false);
});

it("notices that a decoy file was opened, then edited", async () => {
  const dir = tmp();
  const path = join(dir, "mots de passe.txt");
  createDecoy(path);
  expect(() => createDecoy(path)).toThrow();
  const config = new ConfigStore(dir);
  config.update({ decoys: [path] });
  const seen: string[] = [];
  const stop = decoys.start({
    config,
    report: (_t: string, d: { detail: string }) => seen.push(d.detail),
  } as unknown as CollectorContext);
  await expect
    .poll(
      () => {
        readFileSync(path);
        return seen.length;
      },
      { timeout: 8000, interval: 500 },
    )
    .toBeGreaterThan(0);
  expect(seen[0]).toContain("ouvert");
  writeFileSync(path, "x");
  await expect.poll(() => seen.at(-1), { timeout: 8000 }).toContain("modifié");
  stop();
  config.close();
}, 20_000);

it("escapes paths in service definitions", () => {
  const o = {
    runtime: "/opt/Auto sec/autosec",
    script: "/x/s.mjs",
    configDir: "/home/a&b/100%",
    user: "lea",
  };
  expect(linuxUnit(o)).toContain(
    'ExecStart="/opt/Auto sec/autosec" "/usr/local/lib/autosec/sentinel.mjs" --dir "/home/a&b/100%%"',
  );
  expect(macPlist(o)).toContain("<string>/home/a&amp;b/100%</string>");
  expect(windowsScript({ ...o, configDir: "C:\\Users\\l'ami" })).toContain("l''ami");
});
