"use client";

import { EVENT_CATALOG } from "@autosec/protocol/catalog";
import { useEffect, useReducer } from "react";

interface Alert {
  id: number;
  title: string;
  detail: string;
}
interface Scene {
  on: boolean;
  plugged: boolean;
  usb: boolean;
  gpu: boolean;
  /** What Autosec saw inside the case at the last start. */
  knownGpu: boolean;
  suspected: boolean;
  alerts: Alert[];
  hint: string;
}
type Action = "power" | "usb" | "cable" | "gpu" | "suspect";

const START: Scene = {
  on: false,
  plugged: true,
  usb: false,
  gpu: true,
  knownGpu: true,
  suspected: false,
  alerts: [],
  hint: "Touchez le bouton, la clé USB, la prise ou la carte graphique.",
};

/** Follows what the real agent can and cannot see. */
function touch(s: Scene, action: Action): Scene {
  let count = s.alerts[0]?.id ?? 0;
  const alert = (title: string, detail: string): Alert => ({ id: ++count, title, detail });
  const say = (patch: Partial<Scene>, ...alerts: Alert[]): Scene => ({
    ...s,
    hint: "",
    ...patch,
    alerts: [...alerts.reverse(), ...s.alerts].slice(0, 4),
  });
  switch (action) {
    case "power": {
      if (!s.plugged) return say({ hint: "Sans courant, il ne démarrera pas. Rebranchez la prise." });
      if (s.on)
        return say(
          { on: false },
          alert(EVENT_CATALOG["power.shutdown"].label, "Arrêt demandé depuis le PC."),
        );
      const alerts = [alert(EVENT_CATALOG["power.boot"].label, "Personne n'a encore ouvert de session.")];
      if (s.gpu !== s.knownGpu)
        alerts.push(
          alert(EVENT_CATALOG["hardware.changed"].label, `${s.gpu ? "Ajouté" : "Retiré"} : carte graphique.`),
        );
      return say({ on: true, knownGpu: s.gpu }, ...alerts);
    }
    case "suspect":
      if (!s.on || s.suspected) return s;
      return say(
        { suspected: true },
        alert(EVENT_CATALOG["habit.anomaly"].label, "Allumé à 3 h 12. D'habitude, ce PC dort."),
      );
    case "usb":
      if (!s.on)
        return say({
          usb: !s.usb,
          hint: "PC éteint : rien ne lit la clé, donc rien à signaler. Allumez-le.",
        });
      return say(
        { usb: !s.usb },
        alert(EVENT_CATALOG[s.usb ? "usb.disconnected" : "usb.connected"].label, "Clé de 64 Go."),
      );
    case "cable":
      if (!s.plugged)
        return say({ plugged: true, hint: "Le courant est revenu. Il ne reste qu'à l'allumer." });
      if (!s.on)
        return say({ plugged: false, hint: "Déjà éteint : l'alerte partira quand quelqu'un le rallumera." });
      return say(
        { plugged: false, on: false },
        alert(
          "Connexion coupée sans prévenir",
          "Plus de courant, plus de réseau, ou Autosec arrêté de force.",
        ),
      );
    case "gpu":
      if (s.on) return say({ hint: "Pas à chaud ! Éteignez-le, ou arrachez la prise." });
      return say({
        gpu: !s.gpu,
        hint: "Autosec compare les composants à chaque démarrage. Rallumez-le pour voir.",
      });
  }
}

export function Hero({ cta }: { cta: { href: string; label: string } }) {
  const [s, act] = useReducer(touch, START);
  useEffect(() => {
    if (!s.on || s.suspected) return;
    const timer = setTimeout(() => act("suspect"), 1600);
    return () => clearTimeout(timer);
  }, [s.on, s.suspected]);

  return (
    <header className={`hero ${s.on ? "lit" : ""}`}>
      <nav className="bar" aria-label="Principal">
        <a className="brand" href="#haut">
          Autosec
        </a>
        <a href="#habitudes">Habitudes</a>
        <a href="#agir">Agir de loin</a>
        <a href="#confidentialite">Vie privée</a>
        <a href="#installer">Installer</a>
      </nav>
      <div className="hero-grid" id="haut">
        <div className="pitch">
          <h1>Quelqu'un touche à votre PC. Votre téléphone sonne.</h1>
          <p>
            Allumage, clé USB, mot de passe raté, prise arrachée : Autosec vous le dit aussitôt, puis vous
            laisse verrouiller, photographier ou faire hurler la machine.
          </p>
          <a className="cta" href={cta.href}>
            {cta.label}
          </a>
        </div>

        <div className="stage">
          <Room s={s} act={act} />
          <div className="phone">
            <p className="clock">3:12</p>
            <ul aria-live="polite" aria-label="Alertes reçues">
              {s.alerts.map((a) => (
                <li key={a.id}>
                  <strong>{a.title}</strong>
                  {a.detail}
                </li>
              ))}
            </ul>
            {s.alerts.length === 0 && <p className="quiet">Tout est calme.</p>}
          </div>
        </div>

        <div className="tamper">
          <p className="dare">Ce PC est à vous. Jouez l'intrus.</p>
          <div className="buttons">
            <button type="button" onClick={() => act("power")}>
              {s.on ? "L'éteindre" : "L'allumer"}
            </button>
            <button type="button" onClick={() => act("usb")}>
              {s.usb ? "Retirer la clé USB" : "Brancher une clé USB"}
            </button>
            <button type="button" onClick={() => act("cable")}>
              {s.plugged ? "Arracher la prise" : "Rebrancher la prise"}
            </button>
            <button type="button" onClick={() => act("gpu")}>
              {s.gpu ? "Voler la carte graphique" : "Remettre la carte graphique"}
            </button>
          </div>
          <p className="hint" aria-live="polite">
            {s.hint}
          </p>
        </div>
      </div>
    </header>
  );
}

/** The drawing answers clicks too; keyboards and screen readers use the buttons, which do the same. */
function Room({ s, act }: { s: Scene; act: (a: Action) => void }) {
  const cable = s.plugged ? "M55 279 C55 400 90 424 154 410" : "M92 436 C112 446 124 414 154 410";
  return (
    <svg className="room" viewBox="0 0 500 470" aria-hidden="true">
      <rect className="desk" x="0" y="446" width="500" height="16" rx="3" />

      <g className="hot" onClick={() => act("cable")}>
        <rect className="socket" x="26" y="250" width="58" height="58" rx="9" />
        <circle className="hole" cx="45" cy="279" r="4.5" />
        <circle className="hole" cx="65" cy="279" r="4.5" />
        <path className="cable" d={cable} />
        {s.plugged ? (
          <rect className="plug" x="37" y="264" width="36" height="30" rx="7" />
        ) : (
          <rect className="plug" x="62" y="421" width="34" height="24" rx="6" />
        )}
        <rect className="reach" x="10" y="234" width="90" height="90" />
        <path className="reach line" d={cable} />
      </g>

      <g transform="translate(-42 0)">
        <rect className="foot" x="212" y="434" width="28" height="12" rx="3" />
        <rect className="foot" x="320" y="434" width="28" height="12" rx="3" />
        <rect className="case" x="192" y="76" width="176" height="360" rx="13" />
        {/* The window on the side of the case. */}
        <rect className="inside" x="208" y="150" width="144" height="222" rx="7" />
        <circle className="fan" cx="244" cy="190" r="26" />
        <g className="blades">
          <path d="M244 168v44M222 190h44" />
        </g>
        <rect className="ram" x="290" y="164" width="7" height="54" rx="2" />
        <rect className="ram" x="303" y="164" width="7" height="54" rx="2" />
        <rect className="ram" x="316" y="164" width="7" height="54" rx="2" />
        <rect className="slot" x="216" y="262" width="122" height="5" rx="2" />
        <g className={`hot gpu ${s.gpu ? "" : "out"}`} onClick={() => act("gpu")}>
          <rect className="card" x="216" y="240" width="126" height="40" rx="5" />
          <circle cx="248" cy="260" r="13" />
          <circle cx="308" cy="260" r="13" />
          <rect className="reach" x="208" y="218" width="144" height="84" />
        </g>
        <rect className="drive" x="220" y="314" width="70" height="40" rx="4" />

        <g className="hot" onClick={() => act("power")}>
          <circle className="halo" cx="226" cy="112" r="28" />
          <circle className="power" cx="226" cy="112" r="17" />
          <path className="glyph" d="M226 103v8M220.500 107a7.500 7.500 0 1 0 11 0" />
          <rect className="reach" x="176" y="68" width="84" height="84" />
        </g>
        <g className="hot" onClick={() => act("usb")}>
          <rect className="port" x="276" y="106" width="25" height="11" rx="2" />
          <rect className="port" x="312" y="106" width="25" height="11" rx="2" />
          <g className={`stick ${s.usb ? "in" : ""}`}>
            <rect className="tip" x="279" y="109" width="19" height="16" />
            <rect className="body" x="275" y="123" width="27" height="42" rx="5" />
            <rect className="collar" x="275" y="123" width="27" height="7" rx="2" />
          </g>
          <rect className="reach" x="260" y="36" width="116" height="114" />
        </g>
      </g>
    </svg>
  );
}
