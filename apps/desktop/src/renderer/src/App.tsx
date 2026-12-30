import { MODE_LABELS } from "@autosec/protocol";
import { type ComponentType, useEffect, useState } from "react";
import type { View } from "../../shared/api";
import { bridge, Ctx, call, useAction } from "./bridge";
import { Habits, Phones, Rules, Settings, Traps } from "./pages";
import { ActionButton } from "./ui";

const PAGES: Record<string, ComponentType> = {
  Téléphones: Phones,
  Alertes: Rules,
  Habitudes: Habits,
  Pièges: Traps,
  Réglages: Settings,
};
const LINK_TEXT: Record<View["status"], string> = {
  unpaired: "Pas encore configuré",
  connecting: "Connexion au relais…",
  online: "Relié au relais",
  offline: "Hors ligne. Les alertes partiront au retour du réseau.",
  rejected: "Refusé par le relais. Réinitialisez dans Réglages.",
};

export function App() {
  const [view, setView] = useState<View | null>(null);
  const [page, setPage] = useState("Téléphones");
  useEffect(() => {
    void call<View>({ do: "view" }).then(setView);
    return bridge.onView(setView);
  }, []);
  if (!view) return null;
  if (view.locked) return <Locked view={view} />;
  if (!view.registered || !view.config) return <Setup name={view.config?.name ?? ""} />;
  const Page = PAGES[page] as ComponentType;
  return (
    <Ctx.Provider value={{ view, config: view.config }}>
      <div className={`app ${view.mode}`}>
        <aside>
          <Tower mode={view.mode} />
          <h1>{MODE_LABELS[view.mode]}</h1>
          <p>{LINK_TEXT[view.status]}</p>
          <ModeButton view={view} />
        </aside>
        <main>
          <nav aria-label="Rubriques">
            {Object.keys(PAGES).map((name) => (
              <button
                type="button"
                key={name}
                aria-current={name === page ? "page" : undefined}
                onClick={() => setPage(name)}
              >
                {name}
              </button>
            ))}
          </nav>
          <div className="page" key={page}>
            <Page />
          </div>
        </main>
      </div>
    </Ctx.Provider>
  );
}

function ModeButton({ view }: { view: View }) {
  return view.mode === "disarmed" ? (
    <ActionButton kind="primary" task={() => call({ do: "mode", mode: "armed" })}>
      Activer la surveillance
    </ActionButton>
  ) : (
    <ActionButton kind="primary" task={() => call({ do: "mode", mode: "disarmed" })}>
      {view.mode === "lost" ? "J'ai retrouvé mon PC" : "Mettre en pause"}
    </ActionButton>
  );
}

function Tower({ mode }: { mode: View["mode"] }) {
  return (
    <svg className="tower" data-mode={mode} viewBox="0 0 120 190" aria-hidden="true">
      <rect x="14" y="182" width="22" height="8" rx="2" fill="var(--ink)" />
      <rect x="84" y="182" width="22" height="8" rx="2" fill="var(--ink)" />
      <rect width="120" height="184" rx="9" fill="var(--panel)" />
      <rect x="14" y="16" width="92" height="17" rx="3" fill="var(--steel)" />
      <rect x="14" y="40" width="92" height="17" rx="3" fill="var(--steel)" />
      <rect x="82" y="47" width="16" height="3" rx="1.5" fill="var(--steel-deep)" />
      <circle cx="60" cy="112" r="25" fill="var(--steel)" />
      <circle className="light" cx="60" cy="112" r="16" />
      {[150, 158, 166].map((y) => (
        <rect key={y} x="30" y={y} width="60" height="3" rx="1.5" fill="var(--steel-deep)" />
      ))}
    </svg>
  );
}

function Locked({ view }: { view: View }) {
  const [pin, setPin] = useState("");
  const { busy, error, run } = useAction();
  return (
    <form
      className={`gate ${view.mode}`}
      onSubmit={(e) => {
        e.preventDefault();
        void run(() => call({ do: "unlock", pin })).finally(() => setPin(""));
      }}
    >
      <Tower mode={view.mode} />
      <h1>Autosec est verrouillé</h1>
      <label className="field">
        Code PIN
        <input
          // biome-ignore lint/a11y/noAutofocus: the PIN is the only thing to do on this screen
          autoFocus
          type="password"
          inputMode="numeric"
          autoComplete="off"
          value={pin}
          onChange={(e) => setPin(e.target.value)}
        />
        <small>Un code erroné prévient le téléphone.</small>
      </label>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <button type="submit" className="primary" disabled={busy || !pin}>
        Déverrouiller
      </button>
    </form>
  );
}

function Setup({ name: initial }: { name: string }) {
  const [name, setName] = useState(initial);
  const [relayUrl, setRelayUrl] = useState("");
  const { busy, error, run } = useAction();
  return (
    <form
      className="gate"
      onSubmit={(e) => {
        e.preventDefault();
        void run(() => call({ do: "setup", relayUrl, name }));
      }}
    >
      <Tower mode="disarmed" />
      <h1>Protégez ce PC</h1>
      <label className="field">
        Nom de ce PC
        <input required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="field">
        Adresse de votre relais
        <input
          required
          placeholder="https://relais.exemple.fr"
          value={relayUrl}
          onChange={(e) => setRelayUrl(e.target.value)}
        />
        <small>
          Le relais transmet les alertes chiffrées. Votre téléphone doit pouvoir joindre cette adresse, même
          hors de chez vous.
        </small>
      </label>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <button type="submit" className="primary" disabled={busy}>
        Continuer
      </button>
    </form>
  );
}
