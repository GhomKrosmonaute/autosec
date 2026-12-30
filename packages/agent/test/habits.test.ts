import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfigStore } from "../src/config";
import {
  assess,
  combine,
  emptyProfile,
  HabitWatcher,
  hourRarity,
  learn,
  type Observation,
} from "../src/habits";
import { listLocalModels } from "../src/ollama";
import { StateFile } from "../src/state";

const at = (day: number, hour: number) => new Date(2026, 5, day, hour, 10).getTime();
const app = (time: number, label: string): Observation => ({ at: time, type: "app.opened", label });

/** Two weeks of evenings, 18 h to 22 h, always the same apps. */
function usual() {
  const p = emptyProfile();
  for (let day = 1; day <= 14; day++)
    for (let hour = 18; hour <= 22; hour++)
      learn(p, [app(at(day, hour), "firefox"), app(at(day, hour), "steam")]);
  return p;
}

describe("statistics", () => {
  it("knows usual hours", () => {
    const p = usual();
    expect(hourRarity(p, at(16, 20))).toBe(0);
    expect(hourRarity(p, at(16, 4))).toBe(1);
  });
  it("scores ordinary, slightly new and clearly odd activity", () => {
    const p = usual();
    expect(assess(p, [app(at(16, 20), "firefox")]).score).toBe(0);
    expect(assess(p, [app(at(16, 20), "gimp")]).score).toBeLessThan(35);
    const odd = assess(p, [
      app(at(16, 4), "powershell"),
      { at: at(16, 4), type: "usb.connected", label: "SanDisk" },
      { at: at(16, 4), type: "auth.failed", label: "" },
    ]);
    expect(odd.score).toBeGreaterThan(75);
    expect(odd.facts.appareils_usb_jamais_vus).toEqual(["SanDisk"]);
  });
  it("does not let the model silence a strong signal", () => {
    expect(combine(95, { suspicion: 0, reason: "" })).toBe(65);
    expect(combine(40, { suspicion: 80, reason: "" })).toBe(80);
    expect(combine(70, null)).toBe(70);
  });
});

describe("with a local model", () => {
  afterEach(() => vi.useRealTimers());
  it("alerts, then learns when the owner says it was them", async () => {
    let asked = "";
    const server = createServer((req, res) => {
      let body = "";
      req
        .on("data", (c) => (body += c))
        .on("end", () => {
          if (req.url === "/api/tags")
            return res.end(JSON.stringify({ models: [{ name: "big:cloud" }, { name: "petit:4b" }] }));
          asked = body;
          res.end(
            JSON.stringify({
              message: { content: '{"suspicion":88,"reason":"Activité à 4 h avec un outil jamais vu."}' },
            }),
          );
        });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const dir = mkdtempSync(join(tmpdir(), "autosec-test-"));
    const config = new ConfigStore(dir);
    config.update({
      habits: {
        enabled: true,
        model: null,
        ollamaUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      },
    });
    const state = new StateFile(join(dir, "s.json"));
    state.set("profile", usual());
    const alerts: { windowId: string; reason: string; model: string | null; suspicion: number }[] = [];
    const watcher = new HabitWatcher(config, state, (a) => alerts.push(a));

    vi.useFakeTimers({ toFake: ["Date"], now: at(16, 4) });
    watcher.observe("app.opened", { app: "mimikatz" });
    await watcher.closeWindow();
    expect(alerts).toMatchObject([
      { suspicion: 88, model: "petit:4b", reason: "Activité à 4 h avec un outil jamais vu." },
    ]);
    expect(asked).toContain("mimikatz");

    expect(watcher.trust(alerts[0]!.windowId)).toBe(true);
    expect(watcher.trust(alerts[0]!.windowId)).toBe(false);
    expect(state.get<{ labels: object }>("profile")!.labels).toHaveProperty("app:mimikatz");
    server.close();
    config.close();
  });
  it("refuses a model that is not on this machine", async () => {
    await expect(listLocalModels("https://example.com")).rejects.toThrow("localhost");
  });
});
