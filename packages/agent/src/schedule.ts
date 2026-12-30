import type { Schedule } from "@autosec/protocol";

export function isScheduled(s: Schedule, now: Date): boolean {
  if (!s.enabled) return false;
  const minute = now.getHours() * 60 + now.getMinutes();
  const today = now.getDay();
  if (s.from <= s.to) return s.days.includes(today) && minute >= s.from && minute < s.to;
  // Spans midnight: the early part belongs to yesterday's period.
  return (s.days.includes(today) && minute >= s.from) || (s.days.includes((today + 6) % 7) && minute < s.to);
}
