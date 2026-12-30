import { randomUUID } from "node:crypto";
import type { EventType, HabitStatus } from "@autosec/protocol";
import type { ConfigStore } from "./config";
import { askModel, listLocalModels, type Verdict } from "./ollama";
import type { StateFile } from "./state";

export const DAYS_NEEDED = 7;
const WINDOW_MS = 3 * 60_000;
/** Below this the activity is ordinary: no need to wake the model. */
const ASK_FROM = 35;
const ALERT_FROM = 60;
/** The model may soften a statistical score, but only by this much: text on screen cannot talk it out of an alert. */
const MAX_SOFTENING = 30;
const MAX_LABELS = 500;

const LEARNED: Partial<Record<EventType, string>> = {
  "app.opened": "app",
  "usb.connected": "device",
  "network.changed": "network",
  "network.unknown": "network",
  "session.unlocked": "",
  "activity.resumed": "",
  "power.boot": "",
  "power.resume": "",
  "auth.failed": "",
};

export interface Observation {
  at: number;
  type: EventType;
  label: string;
}
export interface Profile {
  days: string[];
  /** Activity count by weekday (0 = Sunday), then hour. */
  hours: number[][];
  labels: Record<string, { count: number; hours: number[]; last: number }>;
}
export const emptyProfile = (): Profile => ({
  days: [],
  hours: Array.from({ length: 7 }, () => Array(24).fill(0)),
  labels: {},
});

const labelKey = (o: Observation) => `${o.type.split(".")[0]}:${o.label}`;

export function learn(p: Profile, observations: Observation[]) {
  for (const o of observations) {
    const d = new Date(o.at);
    const day = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
    if (!p.days.includes(day)) p.days = [...p.days, day].slice(-90);
    (p.hours[d.getDay()] as number[])[d.getHours()]! += 1;
    if (!o.label) continue;
    p.labels[labelKey(o)] ??= { count: 0, hours: Array(24).fill(0), last: 0 };
    const entry = p.labels[labelKey(o)]!;
    entry.count++;
    entry.hours[d.getHours()]! += 1;
    entry.last = o.at;
  }
  const keys = Object.keys(p.labels);
  if (keys.length > MAX_LABELS) {
    keys.sort((a, b) => p.labels[a]!.last - p.labels[b]!.last);
    for (const key of keys.slice(0, keys.length - MAX_LABELS)) delete p.labels[key];
  }
}

/** 0 = a usual hour, 1 = never active around then. Same kind of day counts fully, other days a little. */
export function hourRarity(p: Profile, at: number): number {
  const d = new Date(at);
  const weekend = (day: number) => day === 0 || day === 6;
  const curve = Array.from({ length: 24 }, (_, h) =>
    p.hours.reduce(
      (sum, row, day) => sum + (row[h] as number) * (weekend(day) === weekend(d.getDay()) ? 1 : 0.25),
      0,
    ),
  );
  const h = d.getHours();
  const near =
    (curve[h] as number) + 0.5 * ((curve[(h + 23) % 24] as number) + (curve[(h + 1) % 24] as number));
  const typical = (2 * curve.reduce((a, b) => a + b, 0)) / 24;
  return typical === 0 ? 0 : Math.max(0, 1 - near / (typical * 0.5));
}

/** Statistical suspicion from 0 to 100, with the facts the model and the owner will read. */
export function assess(p: Profile, observations: Observation[]) {
  const at = observations[0]?.at ?? Date.now();
  const isNew = (o: Observation) => !!o.label && !p.labels[labelKey(o)];
  const labels = (type: string, fresh: boolean) => [
    ...new Set(
      observations
        .filter((o) => o.type.startsWith(type) && o.label && isNew(o) === fresh)
        .map((o) => o.label.slice(0, 60)),
    ),
  ];
  const rarity = hourRarity(p, at);
  const failures = observations.filter((o) => o.type === "auth.failed").length;
  const clues = [
    0.6 * rarity,
    ...labels("app.", true)
      .slice(0, 4)
      .map(() => 0.25),
    ...labels("usb.", true)
      .slice(0, 2)
      .map(() => 0.3),
    ...labels("network.", true)
      .slice(0, 1)
      .map(() => 0.4),
    ...Array(Math.min(failures, 4)).fill(0.25),
  ];
  const score = Math.round(100 * (1 - clues.reduce((left, c) => left * (1 - c), 1)));
  const d = new Date(at);
  const activeHours = Array.from({ length: 24 }, (_, h) => h).filter((h) =>
    p.hours.some((row) => (row[h] as number) > 0),
  );
  const topApps = Object.entries(p.labels)
    .filter(([k]) => k.startsWith("app:"))
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 15)
    .map(([k]) => k.slice(4, 64));
  return {
    score,
    facts: {
      moment: d.toLocaleString("fr-FR", { weekday: "long", hour: "2-digit", minute: "2-digit" }),
      rarete_de_l_heure_pour_cent: Math.round(rarity * 100),
      heures_deja_actives: activeHours,
      applications_habituelles: topApps,
      applications_ouvertes_connues: labels("app.", false).slice(0, 15),
      applications_jamais_vues: labels("app.", true).slice(0, 15),
      appareils_usb_jamais_vus: labels("usb.", true).slice(0, 10),
      reseaux_jamais_vus: labels("network.", true).slice(0, 5),
      mots_de_passe_refuses: failures,
      score_statistique: score,
    },
  };
}
type Facts = ReturnType<typeof assess>["facts"];

export function describe(f: Facts): string {
  const parts: string[] = [];
  if (f.rarete_de_l_heure_pour_cent > 60) parts.push(`heure inhabituelle (${f.moment})`);
  if (f.applications_jamais_vues.length)
    parts.push(`applications jamais vues : ${f.applications_jamais_vues.slice(0, 4).join(", ")}`);
  if (f.appareils_usb_jamais_vus.length)
    parts.push(`USB inconnu : ${f.appareils_usb_jamais_vus.slice(0, 2).join(", ")}`);
  if (f.reseaux_jamais_vus.length) parts.push(`réseau inconnu : ${f.reseaux_jamais_vus[0]}`);
  if (f.mots_de_passe_refuses) parts.push(`${f.mots_de_passe_refuses} mot(s) de passe refusé(s)`);
  const text = parts.join(" ; ");
  return text ? text[0]!.toUpperCase() + text.slice(1) : "Combinaison inhabituelle";
}

export const combine = (score: number, verdict: Verdict | null) =>
  verdict ? Math.max(verdict.suspicion, score - MAX_SOFTENING) : score;

interface Alert {
  windowId: string;
  suspicion: number;
  reason: string;
  model: string | null;
}

/** Learns when and how the PC is used, and flags what does not fit. Everything stays on the machine. */
export class HabitWatcher {
  private window: Observation[] = [];
  private timer?: NodeJS.Timeout;
  private llm: { ready: boolean; model: string | null } = { ready: false, model: null };

  constructor(
    private config: ConfigStore,
    private state: StateFile,
    private onAlert: (a: Alert) => void,
  ) {}

  private profile = (): Profile => this.state.get<Profile>("profile") ?? emptyProfile();

  observe(type: EventType, data: Record<string, unknown> = {}) {
    const field = LEARNED[type];
    const { habits, mode } = this.config.get();
    // While armed the owner is away: whatever happens is not a habit, and is already reported.
    if (field === undefined || !habits.enabled || mode !== "disarmed") return;
    this.window.push({ at: Date.now(), type, label: field ? String(data[field] ?? "") : "" });
    this.timer ??= setTimeout(() => void this.closeWindow(), WINDOW_MS);
  }

  async closeWindow() {
    clearTimeout(this.timer);
    this.timer = undefined;
    const observations = this.window.splice(0);
    if (!observations.length || this.config.get().mode !== "disarmed") return;
    const profile = this.profile();
    if (profile.days.length >= DAYS_NEEDED) {
      const { score, facts } = assess(profile, observations);
      const verdict = score >= ASK_FROM ? await this.ask(facts) : null;
      const suspicion = combine(score, verdict);
      if (suspicion >= ALERT_FROM) {
        const windowId = randomUUID();
        const waiting = this.state.get<Record<string, Observation[]>>("suspicious") ?? {};
        this.state.set(
          "suspicious",
          Object.fromEntries([...Object.entries(waiting), [windowId, observations]].slice(-20)),
        );
        const useVerdict = verdict && verdict.suspicion >= ALERT_FROM;
        this.onAlert({
          windowId,
          suspicion,
          reason: useVerdict ? verdict.reason : describe(facts),
          model: useVerdict ? this.llm.model : null,
        });
        return;
      }
    }
    const latest = this.profile();
    learn(latest, observations);
    this.state.set("profile", latest);
  }

  /** The owner said "it was me". */
  trust(windowId: string): boolean {
    const waiting = this.state.get<Record<string, Observation[]>>("suspicious") ?? {};
    const observations = waiting[windowId];
    if (!observations) return false;
    const profile = this.profile();
    learn(profile, observations);
    this.state.set("profile", profile);
    delete waiting[windowId];
    this.state.set("suspicious", waiting);
    return true;
  }

  async refreshModel() {
    const { ollamaUrl, model } = this.config.get().habits;
    try {
      const models = await listLocalModels(ollamaUrl);
      const chosen = model ? models.find((m) => m === model) : models[0];
      this.llm = { ready: !!chosen, model: chosen ?? model };
    } catch {
      this.llm = { ready: false, model };
    }
  }

  private async ask(facts: Facts): Promise<Verdict | null> {
    await this.refreshModel();
    if (!this.llm.ready || !this.llm.model) return null;
    try {
      return await askModel(this.config.get().habits.ollamaUrl, this.llm.model, facts);
    } catch {
      return null;
    }
  }

  status(): HabitStatus {
    return {
      enabled: this.config.get().habits.enabled,
      days: Math.min(this.profile().days.length, DAYS_NEEDED),
      daysNeeded: DAYS_NEEDED,
      model: this.llm.model,
      llmReady: this.llm.ready,
    };
  }
  close() {
    clearTimeout(this.timer);
  }
}
