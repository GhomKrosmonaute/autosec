import {
  type CommandAction,
  decodePairing,
  LOST_COMMAND_TTL_MS,
  openState,
  type PushTarget,
  type RelayToPhone,
  randomId,
  type StateEnvelope,
  type StatePayload,
  sealCommand,
} from "@autosec/protocol";
import { useSyncExternalStore } from "react";
import { ApiError, api, type Phone } from "./api";
import { erase, read, write } from "./storage";
import { type Item, merge, toItem } from "./timeline";

/** What the phone keeps, in the keychain. */
interface Link {
  id: string;
  name: string;
  relay: string;
  key: string;
  phone: Phone;
}
export interface Device {
  id: string;
  name: string;
  relay: string;
  online: boolean;
  lastSeen: number;
  state: StatePayload | null;
  items: Item[];
  /** False once the oldest entry kept by the relay is loaded. */
  more: boolean;
}
export type PushChoice = "expo" | "ntfy" | "none";
export interface Settings {
  biometrics: boolean;
  push: PushChoice;
  ntfyTopic: string;
}
interface AppState {
  ready: boolean;
  devices: Device[];
  selected: string | null;
  /** False when at least one relay is unreachable. */
  connected: boolean;
  settings: Settings;
}

const links = new Map<string, Link>();
let state: AppState = {
  ready: false,
  devices: [],
  selected: null,
  connected: true,
  settings: { biometrics: false, push: "none", ntfyTopic: "" },
};
const listeners = new Set<() => void>();
function set(patch: Partial<AppState>) {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const useStore = () =>
  useSyncExternalStore(
    subscribe,
    () => state,
    () => state,
  );
export function useDevice(id?: string): Device | undefined {
  const s = useStore();
  return s.devices.find((d) => d.id === (id ?? s.selected)) ?? (id ? undefined : s.devices[0]);
}

const patchDevice = (id: string, patch: (d: Device) => Partial<Device>) =>
  set({ devices: state.devices.map((d) => (d.id === id ? { ...d, ...patch(d) } : d)) });
const link = (id: string): Link => {
  const l = links.get(id);
  if (!l) throw new Error("Ce PC n'est plus relié à ce téléphone.");
  return l;
};
const blank = (l: Link): Device => ({
  id: l.id,
  name: l.name,
  relay: l.relay,
  online: false,
  lastSeen: 0,
  state: null,
  items: [],
  more: true,
});

function readState(l: Link, sealed: StateEnvelope | null): Partial<Device> {
  if (!sealed) return {};
  try {
    const opened = openState(l.key, l.id, sealed);
    return { state: opened, name: opened.name };
  } catch {
    return {};
  }
}

// ---- keychain

const saveIndex = () => write("devices", JSON.stringify([...links.keys()]));
const LinkKey = (id: string) => `device.${id.replace(/[^A-Za-z0-9._-]/g, "_")}`;

export async function load() {
  const settings = await read("settings");
  for (const id of JSON.parse((await read("devices")) ?? "[]") as string[]) {
    const saved = await read(LinkKey(id));
    if (saved) links.set(id, JSON.parse(saved) as Link);
  }
  set({
    ready: true,
    devices: [...links.values()].map(blank),
    selected: await read("selected"),
    settings: { ...state.settings, ...(settings ? JSON.parse(settings) : {}) },
  });
  connect();
}
export async function saveSettings(patch: Partial<Settings>) {
  set({ settings: { ...state.settings, ...patch } });
  await write("settings", JSON.stringify(state.settings));
}
export function select(id: string) {
  set({ selected: id });
  void write("selected", id);
}

// ---- pairing

export async function pair(text: string): Promise<string> {
  const p = decodePairing(text);
  if (!p) throw new Error("Ce code ne vient pas d'Autosec.");
  const known = [...links.values()].find((l) => l.relay === p.relay)?.phone;
  // A relay that was reset no longer knows this phone: start afresh rather than fail.
  const result = await api.pair(p.relay, p.code, known).catch((e) => {
    if (known && e instanceof ApiError && e.status === 401) return api.pair(p.relay, p.code);
    throw e;
  });
  const l: Link = { id: result.deviceId, name: p.name, relay: p.relay, key: p.key, phone: result.phone };
  links.set(l.id, l);
  await write(LinkKey(l.id), JSON.stringify(l));
  await saveIndex();
  set({ devices: [...state.devices.filter((d) => d.id !== l.id), blank(l)] });
  select(l.id);
  connect(true);
  return l.id;
}
async function forget(id: string) {
  links.delete(id);
  await erase(LinkKey(id));
  await saveIndex();
  const devices = state.devices.filter((d) => d.id !== id);
  set({ devices, selected: devices[0]?.id ?? null });
}
export async function unlink(id: string) {
  const l = link(id);
  await api.unlink(l.relay, l.phone, id);
  await forget(id);
}

// ---- history

export async function refresh(id: string) {
  const l = link(id);
  const entries = await api.entries(l.relay, l.phone, id);
  const items = entries.map((e) => toItem(l.key, id, e));
  patchDevice(id, (d) => {
    // Older pages stay only if they still touch the new first page.
    const joined = d.items.some((i) => items.some((n) => n.id === i.id));
    return joined ? { items: merge(d.items, items) } : { items, more: entries.length === 100 };
  });
}
export async function loadMore(id: string) {
  const l = link(id);
  const last = state.devices.find((d) => d.id === id)?.items.at(-1);
  if (!last) return;
  const entries = await api.entries(l.relay, l.phone, id, last);
  patchDevice(id, (d) => ({
    items: merge(
      d.items,
      entries.map((e) => toItem(l.key, id, e)),
    ),
    more: entries.length === 100,
  }));
}
export async function clearHistory(id: string) {
  const l = link(id);
  await api.clear(l.relay, l.phone, id);
  patchDevice(id, () => ({ items: [], more: false }));
}

// ---- commands

/** Resolves to false when the PC is offline: the relay hands the command over when it returns. */
export async function send(id: string, command: CommandAction): Promise<boolean> {
  const l = link(id);
  const lasting = command.action === "set_mode" && command.mode === "lost";
  const { delivered } = await api.command(
    l.relay,
    l.phone,
    id,
    sealCommand(l.key, id, command, lasting ? LOST_COMMAND_TTL_MS : undefined),
  );
  return delivered;
}

// ---- push

export async function setPush(choice: PushChoice, expoToken?: string) {
  const topic = state.settings.ntfyTopic || `autosec-${randomId(18)}`;
  const target: PushTarget =
    choice === "expo" && expoToken
      ? { kind: "expo", token: expoToken }
      : choice === "ntfy"
        ? { kind: "ntfy", topic }
        : { kind: "none" };
  const relays = new Map([...links.values()].map((l) => [l.relay, l.phone]));
  await Promise.all([...relays].map(([relay, phone]) => api.push(relay, phone, target)));
  await saveSettings({ push: choice, ntfyTopic: topic });
}

// ---- live connections, one per relay

const sockets = new Map<string, { close(): void; up: boolean }>();
const updateConnected = () => set({ connected: [...sockets.values()].every((s) => s.up) });

/** Called at launch and each time the app comes back to the foreground. */
export function connect(restart = false) {
  const relays = new Map([...links.values()].map((l) => [l.relay, l.phone]));
  for (const [relay, socket] of sockets) {
    if (restart || !relays.has(relay)) {
      socket.close();
      sockets.delete(relay);
    }
  }
  for (const [relay, phone] of relays) if (!sockets.has(relay)) sockets.set(relay, open(relay, phone));
  updateConnected();
}
export function disconnect() {
  for (const s of sockets.values()) s.close();
  sockets.clear();
}

function open(relay: string, phone: Phone) {
  let ws: WebSocket | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let closed = false;
  let failures = 0;
  const handle = {
    up: true,
    close() {
      closed = true;
      clearTimeout(timer);
      ws?.close();
    },
  };

  const sync = async () => {
    const summaries = await api.devices(relay, phone);
    for (const l of [...links.values()].filter((x) => x.relay === relay)) {
      const s = summaries.find((x) => x.id === l.id);
      // The PC was reset or unlinked this phone while the app was closed.
      if (!s) await forget(l.id);
      else {
        patchDevice(l.id, () => ({ online: s.online, lastSeen: s.lastSeen, ...readState(l, s.state) }));
        await refresh(l.id);
      }
    }
  };
  const onMessage = (m: RelayToPhone) => {
    if (m.t === "ready") {
      failures = 0;
      handle.up = true;
      updateConnected();
      void sync().catch(() => ws?.close());
      return;
    }
    const l = links.get(m.deviceId);
    if (!l) return;
    if (m.t === "entry")
      patchDevice(l.id, (d) => ({ items: merge(d.items, [toItem(l.key, l.id, m.entry)]) }));
    if (m.t === "state") patchDevice(l.id, () => readState(l, m.state));
    if (m.t === "presence") patchDevice(l.id, () => ({ online: m.online, lastSeen: m.lastSeen }));
    if (m.t === "unlinked") void forget(l.id);
  };
  const start = () => {
    const socket = new WebSocket(`${relay.replace(/^http/, "ws")}/v1/live`);
    ws = socket;
    socket.onopen = () =>
      socket.send(JSON.stringify({ t: "hello", role: "phone", phoneId: phone.id, token: phone.token }));
    socket.onmessage = (e) => onMessage(JSON.parse(String(e.data)) as RelayToPhone);
    socket.onclose = () => {
      if (closed) return;
      failures++;
      if (failures > 1) {
        handle.up = false;
        updateConnected();
      }
      timer = setTimeout(start, Math.min(30_000, 1000 * 2 ** failures));
    };
  };
  start();
  return handle;
}
