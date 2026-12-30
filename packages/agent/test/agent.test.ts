import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type CommandAction,
  type CommandEnvelope,
  type EventEnvelope,
  type EventPayload,
  generateKey,
  openEvent,
  openState,
  type RelayToPhone,
  type StatePayload,
  sealCommand,
} from "@autosec/protocol";
import { buildServer } from "@ghom/autosec/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import { Agent, type Host } from "../src/agent";
import type { Collector, CollectorContext } from "../src/collectors/types";
import { ConfigStore } from "../src/config";
import { registerDevice, requestPairing } from "../src/relay-api";

let relay: Awaited<ReturnType<typeof buildServer>>;
let url: string;
const cleanups: (() => unknown)[] = [];

beforeEach(async () => {
  relay = await buildServer(
    {
      port: 0,
      host: "127.0.0.1",
      databasePath: ":memory:",
      trustProxy: false,
      offlineGraceMs: 80,
      retentionMs: 1e9,
      ntfyUrl: "http://unused",
      pingIntervalMs: 1000,
      logger: false,
    },
    { send: async () => "ok" },
  );
  url = await relay.listen({ port: 0, host: "127.0.0.1" });
});
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
  await relay.close();
});

async function setup() {
  const config = new ConfigStore(mkdtempSync(join(tmpdir(), "autosec-test-")));
  cleanups.push(() => config.close());
  const device = await registerDevice(url);
  config.update({ relayUrl: url, deviceId: device.id, deviceToken: device.token, key: generateKey() });
  const c = config.get();
  const { code } = await requestPairing(c);
  const { phone } = (await (
    await fetch(`${url}/v1/pair`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code }),
    })
  ).json()) as { phone: { id: string; token: string } };

  const events: (EventPayload & { envelope: EventEnvelope })[] = [];
  let state: StatePayload | undefined;
  const socket = new WebSocket(`${url.replace("http", "ws")}/v1/live`);
  await new Promise((r) => socket.once("open", r));
  socket.on("message", (raw) => {
    const m = JSON.parse(raw.toString()) as RelayToPhone;
    if (m.t === "entry" && m.entry.kind === "event") {
      events.push({ ...openEvent(c.key, c.deviceId, m.entry.event), envelope: m.entry.event });
    } else if (m.t === "state") state = openState(c.key, c.deviceId, m.state);
  });
  socket.send(JSON.stringify({ t: "hello", role: "phone", phoneId: phone.id, token: phone.token }));
  cleanups.push(() => socket.terminate());

  const post = (envelope: CommandEnvelope) =>
    fetch(`${url}/v1/devices/${c.deviceId}/commands`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${phone.id}:${phone.token}` },
      body: JSON.stringify(envelope),
    });
  const command = async (action: CommandAction) => {
    const envelope = sealCommand(c.key, c.deviceId, action);
    expect((await post(envelope)).ok).toBe(true);
    return envelope;
  };
  const start = (source: "session" | "sentinel", options: { host?: Host; collectors?: Collector[] } = {}) => {
    const agent = new Agent({ source, config, collectors: [], ...options });
    agent.start();
    cleanups.push(() => agent.stop());
    return agent;
  };
  const types = () => events.map((e) => e.type);
  return { config, events, post, state: () => state, command, start, types };
}

it("delivers events in order and marks which deserve a notification", async () => {
  const t = await setup();
  const agent = t.start("session");
  agent.report("app.opened", { detail: "Firefox", data: { app: "Firefox" } });
  agent.setMode("armed");
  agent.report("app.opened", { detail: "Steam", data: { app: "Steam" } });
  await vi.waitFor(() => expect(t.types()).toEqual(["app.opened", "mode.changed", "app.opened"]), 4000);
  expect(t.events.map((e) => e.seq)).toEqual([0, 1, 2]);
  expect(t.events[0]!.envelope.notify).toBe(false);
  expect(t.events[2]!.envelope.notify).toBe(true);
  expect(t.events[2]!.envelope.preview).not.toContain("Steam");
  await vi.waitFor(() => expect(t.state()).toMatchObject({ mode: "armed", sentinel: false }), 4000);
});

it("runs commands once and reports the outcome", async () => {
  const t = await setup();
  const siren = vi.fn();
  t.start("session", { host: { siren, sirenStop() {}, message() {}, photo: async () => "AAAA" } });
  await vi.waitFor(() => expect(t.state()).toBeDefined(), 4000);
  const replay = await t.command({ action: "siren", seconds: 5 });
  await vi.waitFor(() => expect(t.types()).toEqual(["command.done"]), 4000);
  await t.post(replay);
  await t.command({ action: "photo" });
  await vi.waitFor(() => expect(t.types()).toContain("command.failed"), 4000);
  expect(siren).toHaveBeenCalledTimes(1);
  t.config.update({ camera: true });
  await t.command({ action: "photo" });
  await vi.waitFor(() => expect(t.events.find((e) => e.type === "camera.photo")?.image).toBe("AAAA"), 4000);
  await t.command({ action: "set_mode", mode: "armed" });
  await vi.waitFor(() => expect(t.config.get().mode).toBe("armed"), 4000);
});

it("does not report twice when the background service is running", async () => {
  const t = await setup();
  let session!: CollectorContext;
  let sentinel!: CollectorContext;
  const grab = (set: (c: CollectorContext) => void): Collector[] => [
    { name: "x", shared: true, start: (c) => (set(c), () => {}) },
  ];
  t.start("sentinel", { collectors: grab((c) => (sentinel = c)) });
  await vi.waitFor(() => expect(t.state()?.sentinel).toBe(true), 4000);
  t.start("session", { collectors: grab((c) => (session = c)) });
  for (const c of [session, sentinel]) c.report("usb.connected", { detail: "Clé", data: { device: "Clé" } });
  await vi.waitFor(() => expect(t.types()).toHaveLength(1), 4000);
  await new Promise((r) => setTimeout(r, 500));
  expect(t.events.map((e) => e.source)).toEqual(["sentinel"]);
});

it("arms itself on lock and disarms on unlock, but never undoes a manual choice", async () => {
  const t = await setup();
  const agent = t.start("session");
  t.config.update({ armOnLock: true });
  agent.signals.setLocked(false);
  agent.signals.setLocked(true);
  expect(t.config.get().mode).toBe("armed");
  agent.signals.setLocked(false);
  expect(t.config.get().mode).toBe("disarmed");
  agent.setMode("armed");
  agent.signals.setLocked(true);
  agent.signals.setLocked(false);
  expect(t.config.get().mode).toBe("armed");
});

it("sends what happened while offline", async () => {
  const t = await setup();
  const agent = t.start("session");
  await vi.waitFor(() => expect(agent.status).toBe("online"), 4000);
  await agent.stop();
  agent.report("usb.connected", { detail: "Clé" });
  t.start("session");
  await vi.waitFor(() => expect(t.types()).toEqual(["usb.connected"]), 4000);
});
