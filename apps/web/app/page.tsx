import { type EventPayload, generateKey, sealEvent } from "@autosec/protocol";
import { Hero } from "../components/hero";
import { Week } from "../components/week";

const repo = "https://github.com/GhomKrosmonaute/autosec";
const download = (file: string) => `${repo}/releases/latest/download/${file}`;

const WATCHED = [
  [
    "Le courant",
    "Allumage, extinction, sortie de veille, chargeur débranché. Et la coupure brutale : c'est alors le relais qui vous prévient, puisque le PC ne le peut plus.",
    "Connexion coupée sans prévenir",
  ],
  [
    "La session",
    "Session ouverte, écran déverrouillé, mot de passe refusé, connexion à distance, souris qui bouge alors que vous êtes sorti.",
    "Mot de passe refusé",
  ],
  [
    "Le matériel",
    "Clé USB, disque externe, clavier inconnu. À chaque démarrage, Autosec compare aussi disques, mémoire et carte graphique à ceux du démarrage précédent.",
    "Retiré : carte graphique",
  ],
  [
    "Les applications",
    "Chaque application ouverte ou fermée. Le titre des fenêtres reste privé, sauf si vous demandez à le voir.",
    "Application ouverte : Firefox",
  ],
  [
    "Le réseau",
    "Le PC se connecte à un Wi-Fi qu'il n'a jamais vu : il n'est sans doute plus chez vous.",
    "Réseau inconnu : Livebox-8C21",
  ],
  [
    "Les fichiers pièges",
    "Posez un faux « mots de passe.txt » sur le bureau. Personne d'honnête ne l'ouvre.",
    "mots de passe.txt a été ouvert",
  ],
] as const;

const ACTIONS = [
  ["Verrouiller", "L'écran se ferme, votre mot de passe redevient nécessaire."],
  [
    "Prendre une photo",
    "Si vous l'avez autorisée, la webcam photographie la personne assise devant. Le voyant s'allume, comme il se doit.",
  ],
  ["Faire hurler", "Une sirène, volume poussé au maximum."],
  ["Écrire à l'écran", "Votre message en plein écran, impossible à manquer."],
  [
    "Déclarer volé",
    "Même éteint, le PC recevra l'ordre à sa prochaine connexion, pendant 90 jours. Il se verrouille, affiche votre message et envoie régulièrement son adresse IP et sa position approximative.",
  ],
] as const;

const SUPPORT = [
  ["Allumage, veille, extinction", "Oui", "Oui", "Oui"],
  ["Sessions et mots de passe refusés", "Oui", "Oui", "Oui"],
  ["Applications ouvertes", "Oui", "Oui", "GNOME, KDE, ou X11"],
  ["USB et composants", "Oui", "Oui", "Oui"],
  ["Surveillance avant l'ouverture de session", "Oui", "Oui", "Oui"],
  ["Verrouillage à distance", "Oui", "Si le mot de passe est exigé au réveil", "Oui"],
  ["Capteur d'ouverture du boîtier", "Non", "Non", "Si la carte mère en a un"],
] as const;

const FAQ = [
  [
    "Et si le voleur efface le disque ?",
    "Autosec disparaît avec le reste. Il vous reste ce qu'il a envoyé avant : l'heure, la photo, le réseau et l'adresse IP, à joindre à votre plainte. Chiffrez votre disque : c'est ce qui protège vos fichiers.",
  ],
  [
    "Et sans Internet ?",
    "Le PC garde les événements et les envoie dès qu'il retrouve une connexion. Si la coupure est soudaine, le relais vous alerte au bout d'une minute environ.",
  ],
  [
    "Un intrus peut-il l'arrêter ?",
    "Un code PIN protège les réglages et l'arrêt. Quelqu'un qui a les droits administrateur finira par y arriver, mais l'arrêt lui-même déclenche une alerte.",
  ],
  [
    "Faut-il un gros PC pour l'analyse des habitudes ?",
    "Non. Les statistiques suffisent à repérer un horaire étrange. Si Ollama est installé, un modèle local relit les cas douteux et vous les explique en une phrase.",
  ],
  [
    "Puis-je surveiller le PC de quelqu'un d'autre ?",
    "Non. Autosec n'a pas de mode caché : son icône reste visible. Installez-le sur vos machines et prévenez les personnes qui s'en servent.",
  ],
] as const;

/** A genuine message, encrypted while this page is built. */
function sealedSample() {
  const event: EventPayload = {
    type: "usb.connected",
    source: "session",
    seq: 1204,
    detail: "Kingston DataTraveler",
  };
  return sealEvent(
    generateKey(),
    "site-sample",
    { id: "site-sample-event", at: 1, severity: "critical", notify: true },
    event,
  ).box;
}

function Downloads({ files }: { files: [system: string, file: string][] }) {
  return (
    <span className="downloads">
      {files.map(([system, file]) => (
        <a key={file} href={download(file)}>
          {system}
        </a>
      ))}
    </span>
  );
}

export default function Page() {
  return (
    <>
      <Hero cta={{ href: "#installer", label: "Installer Autosec" }} />
      <main>
        <section className="watched">
          <h2>Ce qu'il remarque</h2>
          <dl>
            {WATCHED.map(([name, text, example]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>
                  {text}
                  <span className="example">{example}</span>
                </dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="habits" id="habitudes">
          <div className="intro">
            <h2>Il sait quand ce n'est pas vous</h2>
            <p>
              En une semaine, Autosec apprend vos heures et vos applications. Ensuite, un modèle de langage
              installé sur votre PC juge ce qui sort de l'ordinaire. Rien de tout cela ne quitte la machine.
            </p>
          </div>
          <Week />
        </section>

        <section className="act" id="agir">
          <div>
            <h2>À vous de jouer</h2>
            <dl>
              {ACTIONS.map(([name, text]) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>{text}</dd>
                </div>
              ))}
            </dl>
          </div>
          <figure className="takeover">
            <div className="display">
              <p>Ce PC est suivi. Rappelez‑moi au 06&nbsp;12&nbsp;34&nbsp;56&nbsp;78, on s'arrange.</p>
            </div>
            <figcaption>Ce que voit la personne devant l'écran.</figcaption>
          </figure>
        </section>

        <section className="privacy" id="confidentialite">
          <div className="intro">
            <h2>Un mouchard qui ne vous espionne pas</h2>
            <p>
              La clé de chiffrement passe de l'écran du PC à l'appareil photo de votre téléphone, par un QR
              code. Le relais qui transporte les alertes ne l'a jamais.
            </p>
          </div>
          <div className="views">
            <figure>
              <figcaption>Vous lisez</figcaption>
              <p>Périphérique USB branché : Kingston DataTraveler</p>
            </figure>
            <figure>
              <figcaption>Le relais lit</figcaption>
              <p className="cipher">{sealedSample().replace(/=+$/, "")}</p>
            </figure>
          </div>
          <p>
            Il connaît tout de même l'heure, la gravité et votre adresse IP. Par défaut, les notifications
            affichent aussi le type d'événement, que le relais lit donc ; vous pouvez le masquer. Et le relais
            tient dans un conteneur Docker : hébergez-le chez vous si vous préférez.
          </p>
          <p className="never">Pas de frappe enregistrée, pas de capture d'écran, pas de mode caché.</p>
        </section>

        <section className="support">
          <h2>Sur votre système</h2>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <td />
                  <th scope="col">Windows</th>
                  <th scope="col">macOS</th>
                  <th scope="col">Linux</th>
                </tr>
              </thead>
              <tbody>
                {SUPPORT.map(([name, ...cells]) => (
                  <tr key={name}>
                    <th scope="row">{name}</th>
                    {cells.map((c, i) => (
                      <td key={i} data-os={["Windows", "macOS", "Linux"][i]}>
                        {c}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            L'application mobile existe pour Android et iPhone. Autosec est en bêta : Linux est le système le
            plus éprouvé à ce jour.
          </p>
        </section>

        <section className="faq">
          <h2>Bonnes questions</h2>
          <div>
            {FAQ.map(([q, a]) => (
              <details key={q}>
                <summary>{q}</summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </section>
      </main>

      <footer id="installer">
        <h2>Prêt avant votre prochaine sortie</h2>
        <ol>
          <li>
            <strong>Installez Autosec sur le PC à surveiller.</strong> Windows prévient que l'éditeur est
            inconnu : l'application n'est pas encore signée. La version macOS arrive.
            <Downloads
              files={[
                ["Windows", "Autosec-win.exe"],
                ["Linux", "Autosec-linux.AppImage"],
                ["Debian, Ubuntu", "Autosec-linux.deb"],
                ["Fedora", "Autosec-linux.rpm"],
              ]}
            />
          </li>
          <li>
            <strong>Lancez le relais sur une autre machine.</strong> Elle doit rester allumée : c'est elle qui
            vous prévient si le PC est coupé. Le relais affiche l'adresse à saisir dans Autosec.
            <Downloads
              files={[
                ["Windows", "Autosec-relais-win.exe"],
                ["Linux", "Autosec-relais-linux"],
              ]}
            />
          </li>
          <li>
            <strong>Installez l'app sur le téléphone.</strong> Android demande d'autoriser l'installation
            depuis le navigateur. Sur iPhone, il faut encore la compiler avec un Mac : le guide explique
            comment.
            <Downloads files={[["Android", "Autosec-android.apk"]]} />
          </li>
          <li>
            <strong>Scannez le code et activez la surveillance.</strong> Le téléphone et le PC partagent alors
            une clé que personne d'autre n'a. La surveillance démarre à la main, à heures fixes, ou quand vous
            verrouillez l'écran.
          </li>
        </ol>
        <p>
          Pour être prévenu hors de chez vous, le relais doit être joignable depuis Internet.{" "}
          <a href={`${repo}#installer`}>Lire le guide complet</a>
        </p>
        <p className="small">Ce site ne dépose aucun cookie et ne mesure pas votre visite.</p>
      </footer>
    </>
  );
}
