import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  CommandEnvelope,
  EventEnvelope,
  LogEntry,
  PresenceChange,
  PushTarget,
  StateEnvelope,
} from "@autosec/protocol";

const hash = (secret: string) => createHash("sha256").update(secret).digest("hex");
const newId = () => randomBytes(12).toString("base64url");
const newToken = () => randomBytes(32).toString("base64url");
// No 0/O or 1/I: the code can also be typed by hand.
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const newCode = () => Array.from(randomBytes(12), (b) => CODE_ALPHABET[b % 32]).join("");

const PAIRING_TTL_MS = 10 * 60_000;
const COMMAND_RETENTION_MS = 90 * 86_400_000;
const MAX_PENDING_COMMANDS = 50;
const MAX_ENTRIES_PER_DEVICE = 5000;

type Row = Record<string, string | number | null>;

export class Store {
  private db: DatabaseSync;

  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS devices (
        id TEXT PRIMARY KEY, token TEXT NOT NULL, created_at INTEGER NOT NULL,
        last_seen INTEGER NOT NULL, state_at INTEGER, state_box TEXT,
        -- 1 while phones believe the PC is on; survives a relay restart
        up INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS phones (
        id TEXT PRIMARY KEY, token TEXT NOT NULL, push TEXT, created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS links (
        device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
        phone_id TEXT NOT NULL REFERENCES phones(id) ON DELETE CASCADE,
        PRIMARY KEY (device_id, phone_id));
      CREATE TABLE IF NOT EXISTS pairings (
        code TEXT PRIMARY KEY, device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
        expires_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS entries (
        device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
        id TEXT NOT NULL, at INTEGER NOT NULL, received_at INTEGER NOT NULL, body TEXT NOT NULL,
        PRIMARY KEY (device_id, id));
      CREATE INDEX IF NOT EXISTS entries_by_time ON entries (device_id, at DESC, id DESC);
      CREATE TABLE IF NOT EXISTS commands (
        device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
        id TEXT NOT NULL, box TEXT NOT NULL, created_at INTEGER NOT NULL,
        PRIMARY KEY (device_id, id));
    `);
  }

  close() {
    this.db.close();
  }

  private get(sql: string, ...args: (string | number | null)[]): Row | undefined {
    return this.db.prepare(sql).get(...args) as Row | undefined;
  }
  private all(sql: string, ...args: (string | number | null)[]): Row[] {
    return this.db.prepare(sql).all(...args) as Row[];
  }
  private run(sql: string, ...args: (string | number | null)[]): number {
    return Number(this.db.prepare(sql).run(...args).changes);
  }

  private check(table: "devices" | "phones", id: string, token: string): boolean {
    const row = this.get(`SELECT token FROM ${table} WHERE id = ?`, id);
    return !!row && timingSafeEqual(Buffer.from(row.token as string), Buffer.from(hash(token)));
  }
  authDevice = (id: string, token: string) => this.check("devices", id, token);
  authPhone = (id: string, token: string) => this.check("phones", id, token);

  createDevice() {
    const device = { id: newId(), token: newToken() };
    const now = Date.now();
    this.run(
      "INSERT INTO devices (id, token, created_at, last_seen) VALUES (?, ?, ?, ?)",
      device.id,
      hash(device.token),
      now,
      now,
    );
    return device;
  }
  deleteDevice(id: string) {
    this.run("DELETE FROM devices WHERE id = ?", id);
    this.dropOrphanPhones();
  }

  createPairing(deviceId: string) {
    this.run("DELETE FROM pairings WHERE device_id = ? OR expires_at < ?", deviceId, Date.now());
    const pairing = { code: newCode(), expiresAt: Date.now() + PAIRING_TTL_MS };
    this.run("INSERT INTO pairings VALUES (?, ?, ?)", hash(pairing.code), deviceId, pairing.expiresAt);
    return pairing;
  }
  /** Single use. */
  claimPairing(code: string): string | null {
    const row = this.get(
      "DELETE FROM pairings WHERE code = ? RETURNING device_id, expires_at",
      hash(code.toUpperCase()),
    );
    return row && (row.expires_at as number) > Date.now() ? (row.device_id as string) : null;
  }

  createPhone() {
    const phone = { id: newId(), token: newToken() };
    this.run(
      "INSERT INTO phones (id, token, created_at) VALUES (?, ?, ?)",
      phone.id,
      hash(phone.token),
      Date.now(),
    );
    return phone;
  }
  setPush(phoneId: string, target: PushTarget) {
    this.run(
      "UPDATE phones SET push = ? WHERE id = ?",
      target.kind === "none" ? null : JSON.stringify(target),
      phoneId,
    );
  }
  pushTargets(deviceId: string): { phoneId: string; target: PushTarget }[] {
    return this.all(
      "SELECT p.id, p.push FROM phones p JOIN links l ON l.phone_id = p.id WHERE l.device_id = ? AND p.push IS NOT NULL",
      deviceId,
    ).map((r) => ({ phoneId: r.id as string, target: JSON.parse(r.push as string) as PushTarget }));
  }

  link(deviceId: string, phoneId: string) {
    this.run("INSERT OR IGNORE INTO links VALUES (?, ?)", deviceId, phoneId);
  }
  unlink(deviceId: string, phoneId: string) {
    this.run("DELETE FROM links WHERE device_id = ? AND phone_id = ?", deviceId, phoneId);
    this.dropOrphanPhones();
  }
  private dropOrphanPhones() {
    this.run("DELETE FROM phones WHERE id NOT IN (SELECT phone_id FROM links)");
  }
  isLinked = (deviceId: string, phoneId: string) =>
    !!this.get("SELECT 1 FROM links WHERE device_id = ? AND phone_id = ?", deviceId, phoneId);
  phonesOf = (deviceId: string) =>
    this.all("SELECT phone_id FROM links WHERE device_id = ?", deviceId).map((r) => r.phone_id as string);

  devicesOf(phoneId: string) {
    return this.all(
      `SELECT d.id, d.last_seen, d.state_at, d.state_box FROM devices d
       JOIN links l ON l.device_id = d.id WHERE l.phone_id = ? ORDER BY d.created_at`,
      phoneId,
    ).map((r) => ({
      id: r.id as string,
      lastSeen: r.last_seen as number,
      state: r.state_box ? { at: r.state_at as number, box: r.state_box as string } : null,
    }));
  }

  touch(deviceId: string, at = Date.now()) {
    this.run("UPDATE devices SET last_seen = ? WHERE id = ?", at, deviceId);
  }
  isUp = (deviceId: string) => this.get("SELECT up FROM devices WHERE id = ?", deviceId)?.up === 1;
  setUp(deviceId: string, up: boolean) {
    this.run("UPDATE devices SET up = ? WHERE id = ?", up ? 1 : 0, deviceId);
  }
  devicesUp = () => this.all("SELECT id FROM devices WHERE up = 1").map((r) => r.id as string);

  setState(deviceId: string, s: StateEnvelope) {
    this.run("UPDATE devices SET state_at = ?, state_box = ? WHERE id = ?", s.at, s.box, deviceId);
  }

  /** False when this event was already stored (the agent resends until acknowledged). */
  addEvent = (deviceId: string, event: EventEnvelope) =>
    this.addEntry(deviceId, event.id, event.at, { kind: "event", event });
  addPresence = (deviceId: string, presence: PresenceChange) =>
    this.addEntry(deviceId, presence.id, presence.at, { kind: "presence", presence });
  private addEntry(deviceId: string, id: string, at: number, entry: LogEntry): boolean {
    return (
      this.run(
        "INSERT OR IGNORE INTO entries VALUES (?, ?, ?, ?, ?)",
        deviceId,
        id,
        at,
        Date.now(),
        JSON.stringify(entry),
      ) > 0
    );
  }
  entries(deviceId: string, limit: number, before?: { at: number; id: string }): LogEntry[] {
    const at = before?.at ?? Number.MAX_SAFE_INTEGER;
    return this.all(
      `SELECT body FROM entries WHERE device_id = ? AND (at < ? OR (at = ? AND id < ?))
       ORDER BY at DESC, id DESC LIMIT ?`,
      deviceId,
      at,
      at,
      before?.id ?? "",
      limit,
    ).map((r) => JSON.parse(r.body as string) as LogEntry);
  }
  clearEntries(deviceId: string) {
    this.run("DELETE FROM entries WHERE device_id = ?", deviceId);
  }

  addCommand(deviceId: string, c: CommandEnvelope): boolean {
    const n = this.get("SELECT COUNT(*) AS n FROM commands WHERE device_id = ?", deviceId)?.n as number;
    if (n >= MAX_PENDING_COMMANDS) return false;
    this.run("INSERT OR IGNORE INTO commands VALUES (?, ?, ?, ?)", deviceId, c.id, c.box, Date.now());
    return true;
  }
  ackCommand(deviceId: string, id: string) {
    this.run("DELETE FROM commands WHERE device_id = ? AND id = ?", deviceId, id);
  }
  pendingCommands = (deviceId: string): CommandEnvelope[] =>
    this.all("SELECT id, box FROM commands WHERE device_id = ? ORDER BY created_at", deviceId).map((r) => ({
      id: r.id as string,
      box: r.box as string,
    }));

  prune(retentionMs: number) {
    const now = Date.now();
    this.run("DELETE FROM entries WHERE received_at < ?", now - retentionMs);
    this.run("DELETE FROM commands WHERE created_at < ?", now - COMMAND_RETENTION_MS);
    this.run("DELETE FROM pairings WHERE expires_at < ?", now);
    this.run(
      `DELETE FROM entries WHERE rowid IN (SELECT rowid FROM (
         SELECT rowid, ROW_NUMBER() OVER (PARTITION BY device_id ORDER BY at DESC) AS n FROM entries
       ) WHERE n > ?)`,
      MAX_ENTRIES_PER_DEVICE,
    );
  }
}
