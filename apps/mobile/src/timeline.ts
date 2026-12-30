import { EVENT_CATALOG, type EventPayload, type LogEntry, openEvent, type Severity } from "@autosec/protocol";

/** One line of the history, decrypted. */
export interface Item {
  id: string;
  at: number;
  title: string;
  severity: Severity;
  kind: "event" | "presence" | "unreadable";
  event?: EventPayload;
}

export function toItem(key: string, deviceId: string, entry: LogEntry): Item {
  if (entry.kind === "presence") {
    const p = entry.presence;
    const lost = p.kind === "offline" && p.unexpected;
    return {
      id: p.id,
      at: p.at,
      kind: "presence",
      severity: lost ? "critical" : "info",
      title: p.kind === "online" ? "PC en ligne" : lost ? "Connexion coupée sans prévenir" : "PC hors ligne",
    };
  }
  const { id, at, severity } = entry.event;
  try {
    const event = openEvent(key, deviceId, entry.event);
    return { id, at, severity, kind: "event", title: EVENT_CATALOG[event.type].label, event };
  } catch {
    return { id, at, severity: "critical", kind: "unreadable", title: "Message illisible ou falsifié" };
  }
}

/** Newest first, without duplicates. */
export function merge(current: Item[], added: Item[]): Item[] {
  const byId = new Map(current.map((i) => [i.id, i]));
  for (const item of added) byId.set(item.id, item);
  return [...byId.values()].sort((a, b) => b.at - a.at || (a.id < b.id ? 1 : -1));
}

/** Events carry a number that only goes up. A hole means something was removed on the way. */
export function countMissing(items: Item[]): number {
  let missing = 0;
  for (const source of ["session", "sentinel"]) {
    const seqs = items
      .filter((i) => i.event?.source === source)
      .map((i) => i.event?.seq as number)
      .sort((a, b) => a - b);
    for (let i = 1; i < seqs.length; i++)
      missing += Math.max(0, (seqs[i] as number) - (seqs[i - 1] as number) - 1);
  }
  return missing;
}

const day = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long" });
const time = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" });
export const formatTime = (at: number) => time.format(at);
export function formatDay(at: number, now = Date.now()): string {
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  if (at >= midnight) return "Aujourd'hui";
  if (at >= new Date(midnight).setDate(new Date(midnight).getDate() - 1)) return "Hier";
  const text = day.format(at);
  return text[0]?.toUpperCase() + text.slice(1);
}

/** A plain text account of what happened, for a complaint or an insurer. */
export function report(name: string, items: Item[], now = Date.now()): string {
  const full = new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "medium" });
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const lines = [...items].reverse().map((i) => {
    const data = i.event?.data;
    const place = data?.latitude !== undefined ? ` [${data.latitude}, ${data.longitude}, IP ${data.ip}]` : "";
    return `${full.format(i.at)}  ${i.title}${i.event?.detail ? ` : ${i.event.detail}` : ""}${place}${i.event?.image ? " (photo dans l'application)" : ""}`;
  });
  return [
    `Historique du PC « ${name} »`,
    `Établi le ${full.format(now)} (fuseau ${zone}), ${items.length} entrées.`,
    "Heures données par l'horloge du PC. Les positions viennent de l'adresse IP et sont approximatives.",
    "",
    ...lines,
    "",
  ].join("\n");
}
