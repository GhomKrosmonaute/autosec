import { describe, expect, it } from "vitest";
import {
  decodePairing,
  encodePairing,
  generateKey,
  openCommand,
  openEvent,
  sealCommand,
  sealEvent,
  shouldNotify,
} from "../src";

const key = generateKey();
const head = { id: "event-0001", at: 1_700_000_000_000, severity: "critical", notify: true } as const;
const payload = { type: "usb.connected", source: "session", seq: 4, detail: "Clé USB — é" } as const;

describe("encrypted envelopes", () => {
  it("round-trips an event", () => {
    expect(openEvent(key, "device-1", sealEvent(key, "device-1", head, payload))).toEqual(payload);
  });
  it("rejects a wrong key, another device, or altered metadata", () => {
    const e = sealEvent(key, "device-1", head, payload);
    expect(() => openEvent(generateKey(), "device-1", e)).toThrow();
    expect(() => openEvent(key, "device-2", e)).toThrow();
    expect(() => openEvent(key, "device-1", { ...e, at: e.at + 1 })).toThrow();
    expect(() => openEvent(key, "device-1", { ...e, notify: false })).toThrow();
  });
  it("binds a command to its id", () => {
    const c = sealCommand(key, "device-1", { action: "lock" });
    expect(openCommand(key, "device-1", c).command.action).toBe("lock");
    expect(() => openCommand(key, "device-1", { ...c, id: "another-id" })).toThrow();
  });
});

describe("pairing", () => {
  it("round-trips the QR payload", () => {
    const p = { relay: "https://relay.example.com", code: "ABCDEFGHJK", key, name: "Tour & bureau = été" };
    expect(decodePairing(encodePairing(p))).toEqual(p);
  });
  it("refuses anything else", () => {
    expect(decodePairing("https://example.com")).toBeNull();
    expect(decodePairing("autosec://pair?r=javascript:1&c=ABCDEFGHJK&k=x&n=y")).toBeNull();
    expect(decodePairing("autosec://pair?r=%E0%A4%A")).toBeNull();
  });
});

describe("notification policy", () => {
  it("follows mode and overrides", () => {
    expect(shouldNotify("app.opened", "armed")).toBe(true);
    expect(shouldNotify("app.opened", "disarmed")).toBe(false);
    expect(shouldNotify("power.boot", "disarmed")).toBe(true);
    expect(shouldNotify("power.boot", "armed", { "power.boot": "off" })).toBe(false);
    expect(shouldNotify("session.locked", "lost", { "session.locked": "off" })).toBe(true);
  });
});
