import {
  generateKey,
  openCommand,
  openEvent,
  type PushTarget,
  sealCommand,
  sealEvent,
} from "@autosec/protocol";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import type { PushMessage } from "../src/push";
import { buildServer } from "../src/server";

const pushes: { target: PushTarget; message: PushMessage }[] = [];
let app: Awaited<ReturnType<typeof buildServer>>;
let base: string;
const sockets: WebSocket[] = [];

beforeEach(async () => {
  pushes.length = 0;
  app = await buildServer(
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
    {
      send: async (target, message) => {
        pushes.push({ target, message });
        return "ok";
      },
    },
  );
  base = await app.listen({ port: 0, host: "127.0.0.1" });
});
afterEach(async () => {
  for (const s of sockets.splice(0)) s.terminate();
  await app.close();
});

const call = async (method: string, path: string, auth?: { id: string; token: string }, body?: unknown) => {
  const res = await fetch(base + path, {
    method,
    headers: {
      ...(auth && { authorization: `Bearer ${auth.id}:${auth.token}` }),
      ...(body !== undefined && { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
};

async function live(hello: object) {
  const socket = new WebSocket(`${base.replace("http", "ws")}/v1/live`);
  sockets.push(socket);
  const messages: any[] = [];
  let closed: number | null = null;
  socket.on("message", (m) => messages.push(JSON.parse(m.toString())));
  socket.on("close", (code) => {
    closed = code;
  });
  await new Promise((r) => socket.once("open", r));
  socket.send(JSON.stringify({ t: "hello", ...hello }));
  return {
    socket,
    messages,
    send: (m: object) => socket.send(JSON.stringify(m)),
    next: (t: string) =>
      vi.waitFor(() => {
        const found = messages.find((m) => m.t === t);
        if (!found) throw new Error(`no ${t}`);
        return found;
      }),
    closed: () =>
      vi.waitFor(() => {
        if (closed === null) throw new Error("open");
        return closed;
      }),
  };
}

async function paired() {
  const device = (await call("POST", "/v1/devices")).body;
  const { code } = (await call("POST", `/v1/devices/${device.id}/pairing`, device)).body;
  const { phone } = (await call("POST", "/v1/pair", undefined, { code })).body;
  await call("PUT", "/v1/push", phone, { kind: "expo", token: "ExponentPushToken[abc]" });
  const agent = (source = "session") =>
    live({ role: "agent", deviceId: device.id, token: device.token, source });
  return { device, phone, code, agent, key: generateKey() };
}
const head = (id: string, notify = true) => ({
  id,
  at: Date.now(),
  severity: "critical" as const,
  notify,
  preview: "PC allumé",
});

it("carries an encrypted event to the phone once, and pushes it", async () => {
  const { device, phone, agent, key } = await paired();
  const p = await live({ role: "phone", phoneId: phone.id, token: phone.token });
  await p.next("ready");
  const a = await agent();
  await a.next("ready");
  const event = sealEvent(key, device.id, head("event-0001"), {
    type: "power.boot",
    source: "session",
    seq: 0,
  });
  a.send({ t: "event", event });
  a.send({ t: "event", event });
  await vi.waitFor(() => expect(a.messages.filter((m) => m.t === "ack")).toHaveLength(2));
  const received = p.messages.filter((m) => m.t === "entry" && m.entry.kind === "event");
  expect(received).toHaveLength(1);
  expect(openEvent(key, device.id, received[0].entry.event).type).toBe("power.boot");
  expect(pushes.map((x) => x.message.body)).toEqual(["PC allumé"]);
  const log = (await call("GET", `/v1/devices/${device.id}/entries`, phone)).body;
  expect(log.map((e: any) => e.kind)).toEqual(["event", "presence"]);
});

it("warns when the PC vanishes, not when it says goodbye", async () => {
  const { agent } = await paired();
  const a = await agent();
  await a.next("ready");
  a.socket.terminate();
  await vi.waitFor(() => expect(pushes).toHaveLength(1));
  expect(pushes[0]?.message.title).toContain("ne répond plus");

  const b = await agent();
  await b.next("ready");
  b.send({ t: "bye" });
  b.socket.close();
  await new Promise((r) => setTimeout(r, 200));
  expect(pushes).toHaveLength(1);
});

it("does not warn on a short reconnect or while the sentinel is still connected", async () => {
  const { agent } = await paired();
  const a = await agent();
  await a.next("ready");
  a.socket.terminate();
  const b = await agent();
  const s = await agent("sentinel");
  await s.next("ready");
  b.socket.terminate();
  await new Promise((r) => setTimeout(r, 200));
  expect(pushes).toHaveLength(0);
});

it("keeps commands until the PC acknowledges them", async () => {
  const { device, phone, agent, key } = await paired();
  const command = sealCommand(key, device.id, { action: "lock" });
  const res = await call("POST", `/v1/devices/${device.id}/commands`, phone, command);
  expect(res).toEqual({ status: 202, body: { delivered: false } });
  const a = await agent();
  const got = await a.next("command");
  expect(openCommand(key, device.id, got.command).command).toEqual({ action: "lock" });
  a.send({ t: "command_ack", id: command.id });
  a.send({ t: "bye" });
  a.socket.close();
  await a.closed();
  const b = await agent();
  await b.next("ready");
  await new Promise((r) => setTimeout(r, 50));
  expect(b.messages.some((m) => m.t === "command")).toBe(false);
});

it("isolates devices and refuses bad credentials", async () => {
  const one = await paired();
  const two = await paired();
  expect((await call("GET", `/v1/devices/${two.device.id}/entries`, one.phone)).status).toBe(404);
  expect(
    (await call("POST", `/v1/devices/${two.device.id}/commands`, one.phone, { id: "abcdefgh", box: "x" }))
      .status,
  ).toBe(404);
  expect((await call("DELETE", `/v1/devices/${two.device.id}`, one.device)).status).toBe(401);
  expect((await call("GET", "/v1/devices")).status).toBe(401);
  expect((await call("POST", "/v1/pair", undefined, { code: one.code })).status).toBe(404);
  const bad = await live({
    role: "agent",
    deviceId: one.device.id,
    token: "x".repeat(43),
    source: "session",
  });
  expect(await bad.closed()).toBe(4401);
});

it("removes the PC everywhere", async () => {
  const { device, phone, agent } = await paired();
  const p = await live({ role: "phone", phoneId: phone.id, token: phone.token });
  await p.next("ready");
  const a = await agent();
  await a.next("ready");
  expect((await call("DELETE", `/v1/devices/${device.id}`, device)).status).toBe(204);
  expect((await p.next("unlinked")).deviceId).toBe(device.id);
  expect(await a.closed()).toBe(4401);
});
