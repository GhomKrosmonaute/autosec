/** Everything Autosec can report. One table drives the agent, the rules screens and the timeline. */

export type Severity = "info" | "warning" | "critical";
/** When an event reaches the phone as a notification. It is always logged. */
export type NotifyPolicy = "off" | "armed" | "always";
export type Category =
  "power" | "session" | "apps" | "devices" | "network" | "integrity" | "habits" | "system";

interface CatalogEntry {
  label: string;
  category: Category;
  severity: Severity;
  notify: NotifyPolicy;
}

const entry = (
  label: string,
  category: Category,
  severity: Severity,
  notify: NotifyPolicy,
): CatalogEntry => ({ label, category, severity, notify });

export const EVENT_CATALOG = {
  "power.boot": entry("PC allumé", "power", "critical", "always"),
  "power.shutdown": entry("PC éteint", "power", "warning", "armed"),
  "power.suspend": entry("Mise en veille", "power", "info", "off"),
  "power.resume": entry("Sortie de veille", "power", "warning", "armed"),
  "power.unplugged": entry("Chargeur débranché", "power", "critical", "armed"),
  "power.plugged": entry("Chargeur branché", "power", "info", "off"),

  "session.login": entry("Session ouverte", "session", "critical", "armed"),
  "session.logout": entry("Session fermée", "session", "info", "off"),
  "session.locked": entry("Écran verrouillé", "session", "info", "off"),
  "session.unlocked": entry("Écran déverrouillé", "session", "critical", "armed"),
  "session.remote": entry("Connexion à distance", "session", "critical", "always"),
  "auth.failed": entry("Mot de passe refusé", "session", "critical", "always"),
  "activity.resumed": entry("Clavier ou souris utilisés", "session", "warning", "armed"),

  "app.opened": entry("Application ouverte", "apps", "warning", "armed"),
  "app.closed": entry("Application fermée", "apps", "info", "off"),

  "usb.connected": entry("Périphérique USB branché", "devices", "critical", "armed"),
  "usb.disconnected": entry("Périphérique USB retiré", "devices", "warning", "armed"),
  "hardware.changed": entry("Composant modifié", "devices", "critical", "always"),
  "hardware.case_opened": entry("Boîtier ouvert", "devices", "critical", "always"),

  "network.changed": entry("Changement de réseau", "network", "info", "armed"),
  "network.unknown": entry("Réseau inconnu", "network", "critical", "always"),

  "file.decoy": entry("Fichier piège consulté", "integrity", "critical", "always"),
  "file.changed": entry("Fichier sensible modifié", "integrity", "critical", "always"),
  "tamper.pin": entry("Code PIN erroné", "integrity", "critical", "always"),
  "tamper.quit": entry("Autosec arrêté", "integrity", "critical", "always"),

  "habit.anomaly": entry("Activité inhabituelle", "habits", "critical", "always"),

  "mode.changed": entry("Mode modifié", "system", "info", "off"),
  "camera.photo": entry("Photo prise", "system", "critical", "always"),
  "location.fixed": entry("Position approximative", "system", "warning", "always"),
  "command.done": entry("Commande exécutée", "system", "info", "off"),
  "command.failed": entry("Commande impossible", "system", "warning", "always"),
  "system.test": entry("Alerte d'essai", "system", "info", "always"),
} as const satisfies Record<string, CatalogEntry>;

export type EventType = keyof typeof EVENT_CATALOG;
export const EVENT_TYPES = Object.keys(EVENT_CATALOG) as [EventType, ...EventType[]];

export const CATEGORY_LABELS: Record<Category, string> = {
  power: "Alimentation",
  session: "Session",
  apps: "Applications",
  devices: "Matériel",
  network: "Réseau",
  integrity: "Intégrité",
  habits: "Habitudes",
  system: "Système",
};

export const MODE_LABELS = {
  armed: "Surveillance active",
  disarmed: "Surveillance en pause",
  lost: "PC volé",
} as const;

export function shouldNotify(
  type: EventType,
  mode: "armed" | "disarmed" | "lost",
  overrides: Partial<Record<EventType, NotifyPolicy>> = {},
): boolean {
  if (mode === "lost") return true;
  const policy = overrides[type] ?? EVENT_CATALOG[type].notify;
  return policy === "always" || (policy === "armed" && mode === "armed");
}
