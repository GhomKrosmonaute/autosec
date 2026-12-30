import { type EventPayload, generateKey, sealEvent } from "@autosec/protocol";
import { expect, test } from "vitest";
import { countMissing, formatDay, type Item, merge, report, toItem } from "../src/timeline";

const key = generateKey();
const DEVICE = "device-1234";
const make = (seq: number, at = seq * 1000, extra: Partial<EventPayload> = {}): Item => {
  const head = {
    id: `event-${String(seq).padStart(4, "0")}`,
    at,
    severity: "critical" as const,
    notify: true,
  };
  const event = sealEvent(key, DEVICE, head, { type: "usb.connected", source: "session", seq, ...extra });
  return toItem(key, DEVICE, { kind: "event", event });
};

test("a relay cannot forge or alter an event", () => {
  const head = { id: "event-0001", at: 5, severity: "critical" as const, notify: true };
  const event = sealEvent(key, DEVICE, head, { type: "power.boot", source: "sentinel", seq: 1 });
  expect(toItem(key, DEVICE, { kind: "event", event }).title).toBe("PC allumé");
  expect(toItem(key, DEVICE, { kind: "event", event: { ...event, at: 6 } }).kind).toBe("unreadable");
  expect(toItem(generateKey(), DEVICE, { kind: "event", event }).kind).toBe("unreadable");
});

test("a sudden disconnection is an alert, an announced one is not", () => {
  const presence = { id: "presence-1", at: 1, kind: "offline" as const, unexpected: true };
  expect(toItem(key, DEVICE, { kind: "presence", presence }).severity).toBe("critical");
  expect(
    toItem(key, DEVICE, { kind: "presence", presence: { ...presence, unexpected: false } }).severity,
  ).toBe("info");
});

test("merges without duplicates, newest first", () => {
  expect(merge([make(2), make(1)], [make(3), make(2)]).map((i) => i.event?.seq)).toEqual([3, 2, 1]);
});

test("notices removed events, per source", () => {
  expect(countMissing([make(5), make(4), make(3)])).toBe(0);
  expect(countMissing([make(7), make(4), make(3)])).toBe(2);
  expect(
    countMissing([make(1), { ...make(9), event: { type: "power.boot", source: "sentinel", seq: 9 } }]),
  ).toBe(0);
});

test("names days", () => {
  const now = new Date(2026, 2, 10, 9).getTime();
  expect(formatDay(new Date(2026, 2, 10, 0, 1).getTime(), now)).toBe("Aujourd'hui");
  expect(formatDay(new Date(2026, 2, 9, 0, 1).getTime(), now)).toBe("Hier");
  expect(formatDay(new Date(2026, 2, 8, 23).getTime(), now)).toBe("Dimanche 8 mars");
});

test("the report is chronological and gives the evidence", () => {
  const text = report("Tour", [
    make(2, 2000, { data: { ip: "1.2.3.4", latitude: 48.8, longitude: 2.3 } }),
    make(1, 1000, { detail: "Clé Kingston" }),
  ]);
  expect(text).toContain("Clé Kingston");
  expect(text).toContain("48.8, 2.3, IP 1.2.3.4");
  expect(text.indexOf("Kingston")).toBeLessThan(text.indexOf("1.2.3.4"));
});
