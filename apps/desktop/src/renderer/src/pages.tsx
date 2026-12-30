import {
  CATEGORY_LABELS,
  type Category,
  EVENT_CATALOG,
  EVENT_TYPES,
  type NotifyPolicy,
} from "@autosec/protocol";
import { useEffect, useState } from "react";
import type { Pairing } from "../../shared/api";
import { call, save, useAction, useApp } from "./bridge";
import { ActionButton, PathList, Section, TextField, Toggle } from "./ui";

export function Phones() {
  const { view, config } = useApp();
  const [pairing, setPairing] = useState<Pairing | null>(null);
  useEffect(() => {
    if (!pairing) return;
    const timer = setTimeout(() => setPairing(null), pairing.expiresAt - Date.now());
    return () => clearTimeout(timer);
  }, [pairing]);
  const local = /\/\/(localhost|127\.)/.test(config.relayUrl);
  return (
    <>
      <Section
        title="Relier un téléphone"
        about="Scannez ce code avec l'application Autosec. Il contient la clé qui déchiffre vos alertes : ne le montrez à personne et ne le photographiez pas."
      >
        {local && (
          <p className="notice">
            Votre relais est à l'adresse {config.relayUrl} : seul ce PC peut le joindre. Utilisez son adresse
            sur le réseau pour que le téléphone s'y connecte.
          </p>
        )}
        {pairing ? (
          <div className="pairing">
            <img src={pairing.image} alt="Code QR de liaison" width={260} height={260} />
            <div>
              <p>
                Valable jusqu'à{" "}
                {new Date(pairing.expiresAt).toLocaleTimeString("fr-FR", {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
                , pour un seul téléphone.
              </p>
              <ActionButton task={() => navigator.clipboard.writeText(pairing.link)} done="Lien copié.">
                Copier le lien
              </ActionButton>
              <ActionButton task={async () => setPairing(null)}>Masquer</ActionButton>
            </div>
          </div>
        ) : (
          <ActionButton kind="primary" task={async () => setPairing(await call<Pairing>({ do: "pair" }))}>
            Afficher le code
          </ActionButton>
        )}
      </Section>
      <Section
        title={
          view.phones === 0
            ? "Aucun téléphone relié"
            : view.phones === 1
              ? "1 téléphone relié"
              : `${view.phones} téléphones reliés`
        }
        about="Faites un essai avant de compter dessus : une notification doit arriver en quelques secondes."
      >
        <ActionButton task={() => call({ do: "test", what: "event" })} done="Alerte envoyée.">
          Envoyer une alerte d'essai
        </ActionButton>
      </Section>
      <Section
        title="Surveiller dès l'allumage"
        about="Sans ce service, Autosec ne démarre qu'à l'ouverture de votre session. Avec lui, vous êtes prévenu dès que le PC s'allume, même si personne n'entre le mot de passe. Votre système demandera un accès administrateur."
      >
        <p className={view.sentinelConnected ? "ok" : ""}>
          {view.sentinelConnected
            ? "Le service est actif."
            : view.sentinelInstalled
              ? "Le service est installé mais ne répond pas."
              : "Le service n'est pas installé."}
        </p>
        <ActionButton task={() => call({ do: "sentinel", install: !view.sentinelInstalled })}>
          {view.sentinelInstalled ? "Désinstaller le service" : "Installer le service"}
        </ActionButton>
      </Section>
    </>
  );
}

const POLICIES: Record<NotifyPolicy, string> = {
  off: "Jamais",
  armed: "Si surveillance active",
  always: "Toujours",
};

export function Rules() {
  const { config } = useApp();
  const { error, run } = useAction();
  const [allDays] = useState(["dim", "lun", "mar", "mer", "jeu", "ven", "sam"]);
  const { schedule } = config;
  const time = (m: number) =>
    `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const setSchedule = (patch: Partial<typeof schedule>) => save({ schedule: { ...schedule, ...patch } });
  return (
    <>
      <Section title="Quand surveiller">
        <Toggle
          label="Activer quand je verrouille l'écran"
          hint="Et mettre en pause quand je le déverrouille."
          checked={config.armOnLock}
          onChange={(armOnLock) => save({ armOnLock })}
        />
        <Toggle
          label="Activer à heures fixes"
          checked={schedule.enabled}
          onChange={(enabled) => setSchedule({ enabled })}
        />
        {schedule.enabled && (
          <div className="schedule">
            <label>
              De{" "}
              <input
                type="time"
                value={time(schedule.from)}
                onChange={(e) =>
                  e.target.value && void run(() => setSchedule({ from: minutes(e.target.value) }))
                }
              />
            </label>
            <label>
              à{" "}
              <input
                type="time"
                value={time(schedule.to)}
                onChange={(e) =>
                  e.target.value && void run(() => setSchedule({ to: minutes(e.target.value) }))
                }
              />
            </label>
            <span className="days">
              {[1, 2, 3, 4, 5, 6, 0].map((day) => (
                <label key={day}>
                  <input
                    type="checkbox"
                    checked={schedule.days.includes(day)}
                    onChange={(e) =>
                      void run(() =>
                        setSchedule({
                          days: e.target.checked
                            ? [...schedule.days, day]
                            : schedule.days.filter((d) => d !== day),
                        }),
                      )
                    }
                  />
                  {allDays[day]}
                </label>
              ))}
            </span>
          </div>
        )}
      </Section>
      <Section
        title="Ce qui déclenche une notification"
        about="Tout est enregistré dans l'historique du téléphone, même sans notification."
      >
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {(Object.keys(CATEGORY_LABELS) as Category[]).map((category) => (
          <fieldset key={category}>
            <legend>{CATEGORY_LABELS[category]}</legend>
            {EVENT_TYPES.filter((t) => EVENT_CATALOG[t].category === category).map((type) => (
              <label className="row" key={type}>
                {EVENT_CATALOG[type].label}
                <select
                  value={config.policies[type] ?? EVENT_CATALOG[type].notify}
                  onChange={(e) =>
                    void run(() =>
                      save({ policies: { ...config.policies, [type]: e.target.value as NotifyPolicy } }),
                    )
                  }
                >
                  {Object.entries(POLICIES).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </fieldset>
        ))}
      </Section>
      <Section
        title="Texte des notifications"
        about="Apple, Google et le relais peuvent lire ce texte. Le détail reste chiffré jusqu'à l'application."
      >
        <label className="field">
          Afficher
          <select
            value={config.previews}
            onChange={(e) => void run(() => save({ previews: e.target.value as typeof config.previews }))}
          >
            <option value="none">Rien de précis</option>
            <option value="type">Le type d'alerte</option>
            <option value="full">Le type et le détail</option>
          </select>
        </label>
      </Section>
    </>
  );
}

export function Habits() {
  const { view, config } = useApp();
  const { habits } = config;
  const [models, setModels] = useState<string[] | null>(null);
  const { error, run } = useAction();
  const setHabits = (patch: Partial<typeof habits>) => save({ habits: { ...habits, ...patch } });
  useEffect(() => {
    void habits.ollamaUrl;
    void run(async () => {
      setModels(null);
      setModels(await call<string[]>({ do: "models" }));
    });
  }, [habits.ollamaUrl]);
  const { days, daysNeeded } = view.habits;
  return (
    <>
      <Section
        title="Reconnaître une activité qui n'est pas la vôtre"
        about="Autosec apprend vos heures, vos applications, vos réseaux et vos périphériques. Quand quelque chose ne colle pas, un modèle de langage installé sur ce PC juge la situation et vous explique pourquoi. Rien ne quitte la machine."
      >
        <Toggle
          label="Analyser mes habitudes"
          hint="L'apprentissage a lieu quand la surveillance est en pause, donc quand c'est vous."
          checked={habits.enabled}
          onChange={(enabled) => setHabits({ enabled })}
        />
        {habits.enabled && (
          <div className="learning">
            <progress max={daysNeeded} value={days} aria-label="Apprentissage" />
            <p>
              {days < daysNeeded
                ? `Apprentissage : ${days} jour${days > 1 ? "s" : ""} sur ${daysNeeded}. Aucune alerte d'habitude avant la fin.`
                : "Apprentissage terminé. Le profil continue de s'affiner."}
            </p>
          </div>
        )}
      </Section>
      <Section title="Modèle local">
        {models?.length ? (
          <label className="field">
            Modèle
            <select
              value={habits.model ?? ""}
              onChange={(e) => void run(() => setHabits({ model: e.target.value || null }))}
            >
              <option value="">Automatique ({models[0]})</option>
              {models.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </label>
        ) : (
          <p className="notice">
            {models
              ? "Ollama fonctionne, mais aucun modèle n'est installé. Installez-en un, par exemple avec « ollama pull gemma3:4b »."
              : "Ollama ne répond pas sur ce PC. "}
            {!models && (
              <a href="https://ollama.com/download" target="_blank" rel="noreferrer">
                Télécharger Ollama
              </a>
            )}{" "}
            En attendant, Autosec utilise seulement ses statistiques.
          </p>
        )}
        {error && models && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <TextField
          label="Adresse d'Ollama"
          hint="Doit rester sur ce PC."
          value={habits.ollamaUrl}
          onSave={(ollamaUrl) => setHabits({ ollamaUrl })}
        />
      </Section>
    </>
  );
}

export function Traps() {
  const { config } = useApp();
  return (
    <>
      <Section
        title="Fichiers pièges"
        about="Un fichier au nom tentant que vous n'ouvrez jamais. Si quelqu'un le consulte, vous le savez. Un antivirus ou un outil de sauvegarde qui lit vos fichiers peut aussi le déclencher."
      >
        <PathList
          paths={config.decoys}
          empty="Aucun piège posé."
          onRemove={(p) => save({ decoys: config.decoys.filter((d) => d !== p) })}
        />
        <ActionButton kind="primary" task={() => call({ do: "decoy_create" })}>
          Créer un fichier piège
        </ActionButton>
        <ActionButton task={() => call({ do: "decoy_pick" })}>Utiliser un fichier existant</ActionButton>
      </Section>
      <Section
        title="Fichiers surveillés"
        about="Autosec vérifie déjà les programmes lancés au démarrage, les clés SSH autorisées et le fichier hosts. Ajoutez les vôtres : une alerte part à chaque modification."
      >
        <PathList
          paths={config.watchedPaths}
          empty="Aucun fichier ajouté."
          onRemove={(p) => save({ watchedPaths: config.watchedPaths.filter((d) => d !== p) })}
        />
        <ActionButton task={() => call({ do: "watch_pick" })}>Ajouter des fichiers</ActionButton>
      </Section>
      <Section
        title="Réseaux connus"
        about="Appris quand la surveillance est en pause. Tout autre réseau déclenche une alerte."
      >
        <PathList
          paths={config.knownNetworks}
          empty="Aucun réseau pour l'instant."
          onRemove={(p) => save({ knownNetworks: config.knownNetworks.filter((d) => d !== p) })}
        />
      </Section>
    </>
  );
}

export function Settings() {
  const { view, config } = useApp();
  const [pin, setPin] = useState("");
  const [photo, setPhoto] = useState("");
  return (
    <>
      <Section
        title="Code PIN"
        about="Demandé pour mettre en pause, changer un réglage, afficher le code de liaison ou quitter Autosec. Sans lui, quelqu'un devant votre session ouverte peut tout arrêter."
      >
        <div className="inline">
          <label className="field">
            {view.hasPin ? "Nouveau code" : "Code de 4 à 12 chiffres"}
            <input
              type="password"
              inputMode="numeric"
              autoComplete="new-password"
              maxLength={12}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
            />
          </label>
          <ActionButton
            kind="primary"
            done="Code enregistré."
            task={async () => {
              if (pin.length < 4) throw new Error("Il faut au moins 4 chiffres.");
              await call({ do: "pin", pin });
              setPin("");
            }}
          >
            Enregistrer
          </ActionButton>
        </div>
        {view.hasPin && (
          <p>
            <ActionButton task={() => call({ do: "lock" })}>Verrouiller maintenant</ActionButton>
            <ActionButton task={() => call({ do: "pin", pin: null })}>Supprimer le code</ActionButton>
          </p>
        )}
      </Section>
      <Section
        title="Caméra"
        about="Pendant la surveillance, une photo part quand l'écran est déverrouillé, qu'un mot de passe est refusé ou qu'un piège est touché. Le voyant de la caméra s'allume."
      >
        <Toggle
          label="Autoriser les photos"
          checked={config.camera}
          onChange={(camera) => save({ camera })}
        />
        {config.camera && (
          <ActionButton task={async () => setPhoto(await call<string>({ do: "test", what: "photo" }))}>
            Prendre une photo d'essai
          </ActionButton>
        )}
        {photo && <img className="photo" alt="Essai de la caméra" src={`data:image/jpeg;base64,${photo}`} />}
      </Section>
      <Section title="Ce PC">
        <TextField label="Nom" value={config.name} onSave={(name) => save({ name })} />
        <TextField
          label="Inactivité avant de signaler un retour au clavier (minutes)"
          type="number"
          value={String(config.idleMinutes)}
          onSave={(v) => save({ idleMinutes: Number(v) })}
        />
        <TextField
          label="Message affiché si le PC est volé"
          value={config.lostMessage}
          onSave={(lostMessage) => save({ lostMessage })}
        />
        <Toggle
          label="Envoyer le titre des fenêtres"
          hint="Plus précis, mais un titre peut révéler un site ou un document. Sous Linux, dépend de votre bureau."
          checked={config.windowTitles}
          onChange={(windowTitles) => save({ windowTitles })}
        />
        <ActionButton task={() => call({ do: "test", what: "siren" })}>Tester la sirène</ActionButton>
      </Section>
      <Section
        title="Réinitialiser"
        about="Efface l'historique sur le relais et détache tous les téléphones. Il faudra les relier à nouveau."
      >
        <Confirm
          label="Réinitialiser Autosec"
          confirm="Oui, tout effacer"
          task={() => call({ do: "reset" })}
        />
        <ActionButton task={() => call({ do: "quit" })}>Quitter Autosec</ActionButton>
      </Section>
    </>
  );
}

function Confirm({ label, confirm, task }: { label: string; confirm: string; task: () => Promise<unknown> }) {
  const [asking, setAsking] = useState(false);
  if (!asking) return <ActionButton task={async () => setAsking(true)}>{label}</ActionButton>;
  return (
    <>
      <ActionButton kind="danger" task={task}>
        {confirm}
      </ActionButton>
      <ActionButton task={async () => setAsking(false)}>Annuler</ActionButton>
    </>
  );
}
