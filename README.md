# Autosec

Votre PC prévient votre téléphone quand quelqu'un l'allume, ouvre une session, lance une application, branche une clé USB ou retire un composant. Windows, macOS et Linux.

| Dossier             | Rôle                                                                                         |
| ------------------- | -------------------------------------------------------------------------------------------- |
| `apps/desktop`      | Application du PC (Electron) : surveillance, réglages, actions à distance                    |
| `apps/mobile`       | Application du téléphone (Expo, Android et iOS) : alertes, historique, commandes             |
| `apps/relay`        | Relais entre les deux (Fastify, SQLite). Il ne peut pas lire les événements ni les commandes |
| `apps/web`          | Site de présentation (Next.js, export statique)                                              |
| `packages/agent`    | Détection par système, habitudes, service de veille                                          |
| `packages/protocol` | Messages, chiffrement, catalogue des événements                                              |
| `packages/theme`    | Couleurs et polices communes                                                                 |

## Démarrer

Il faut Node 24 ou plus et pnpm 10.

```sh
pnpm install
pnpm dev:relay      # relais, port 8787
pnpm dev:desktop    # application du PC
pnpm dev:mobile     # application du téléphone
pnpm dev:web        # site, http://localhost:3100
```

Au premier lancement, l'application du PC demande l'adresse du relais. Le téléphone doit pouvoir la joindre : prenez l'adresse du PC sur votre réseau, pas `localhost`. Scannez ensuite le QR code avec le téléphone.

Pour recevoir des alertes quand le PC est loin de chez vous, le relais doit tourner ailleurs que sur le PC surveillé, derrière HTTPS :

```sh
docker build -f apps/relay/Dockerfile -t autosec-relay .
docker run -d -p 8787:8787 -v autosec:/data autosec-relay
```

| Variable du relais      | Défaut                | Effet                                                                         |
| ----------------------- | --------------------- | ----------------------------------------------------------------------------- |
| `PORT`, `HOST`          | `8787`, `0.0.0.0`     | Adresse d'écoute                                                              |
| `DATABASE_PATH`         | `./data/relay.sqlite` | Base de données                                                               |
| `TRUST_PROXY`           | `false`               | À mettre à `true` derrière un proxy, pour limiter les abus par adresse réelle |
| `OFFLINE_GRACE_SECONDS` | `45`                  | Attente avant l'alerte « connexion coupée »                                   |
| `RETENTION_DAYS`        | `30`                  | Durée de conservation des messages chiffrés                                   |
| `NTFY_URL`              | `https://ntfy.sh`     | Serveur ntfy                                                                  |
| `EXPO_ACCESS_TOKEN`     | aucun                 | Jeton Expo, si votre projet l'exige                                           |

Le relais existe aussi en paquet npm : `npx autosec-relay`.

### Notifications

- **ntfy** : renseignez un sujet dans les réglages du téléphone. Aucun compte requis.
- **Expo** : demande une version compilée (`pnpm --filter @autosec/mobile android` ou `ios`), un `projectId` EAS et, sur Android, une configuration Firebase. Expo Go ne suffit pas.

### Installateurs

`pnpm package` crée l'installateur du système courant dans `apps/desktop/dist` : `.exe`, `.dmg`, ou `.deb`, `.rpm` et `.AppImage`. Ils ne sont pas signés, donc Windows et macOS afficheront un avertissement. Le paquet `.rpm` demande `rpmbuild`. Sur les distributions sans `libcrypt.so.1`, passez par la CI, qui construit les trois systèmes à chaque étiquette `v*`.

Avant de publier, définissez `NEXT_PUBLIC_SITE_URL` et `NEXT_PUBLIC_RELEASES_URL` pour le site. Sans cette dernière, le site n'affiche pas de bouton de téléchargement.

### Publication sur npm

Un push sur `main` publie `autosec-relay` si les tests passent et si sa version n'est pas encore sur npm. Pour sortir une version :

```sh
cd apps/relay && npm version patch --no-git-tag-version
```

puis commit et push. La toute première version se publie à la main, car npm n'accepte de faire confiance à un workflow que pour un paquet existant :

```sh
npm login
cd apps/relay && pnpm pack --out relay.tgz && npm publish ./relay.tgz
npm trust github autosec-relay --repo GhomKrosmonaute/autosec --file ci.yml --allow-publish
```

## Fonctions

- **Détection** : allumage, veille, session, mot de passe refusé, applications, USB, composants, réseau, fichiers leurres.
- **Service de veille** : surveille avant l'ouverture de session. S'installe depuis les réglages, avec les droits d'administrateur.
- **Habitudes** : après 7 jours, un score compare l'activité à vos heures et applications habituelles. Un modèle Ollama installé sur le PC peut l'affiner et l'expliquer. Seule une adresse locale est acceptée.
- **À distance** : verrouiller, prendre une photo (désactivé par défaut), localiser, sirène, message, extinction, mode perdu.
- **Règles** : armement au verrouillage ou selon un horaire, réglage par type d'événement, code PIN.

## Sécurité

- La clé est créée sur le PC et ne voyage que dans le QR code. Tout est chiffré en XChaCha20-Poly1305.
- Le relais voit les identifiants, les heures, la gravité, l'adresse IP et l'état en ligne. Pas le détail des événements.
- Le texte des notifications n'est pas chiffré : le relais, puis Expo ou ntfy, peuvent le lire. Par défaut il se limite au type d'événement. Vous pouvez tout masquer ou tout afficher.
- Les commandes expirent en 2 minutes, sauf le mode perdu, qui attend 90 jours.
- Les événements sont numérotés : le téléphone signale un trou dans la suite.

## Limites

- Un PC éteint, hors ligne ou au disque effacé n'envoie plus rien. Vous recevez l'alerte de coupure, pas la suite. Chiffrez votre disque.
- La position vient de l'adresse IP : une ville, souvent approximative.
- Un administrateur du PC peut désinstaller Autosec. L'arrêt déclenche une alerte.
- Le capteur d'ouverture du boîtier n'est lu que sous Linux, si la carte mère en a un.
- Sous macOS, le verrouillage à distance suppose que le mot de passe est exigé au réveil.
- Sous Linux, les applications sont suivies sous GNOME, KDE ou X11.

Autosec est fait pour vos propres appareils. Son icône reste visible, il n'enregistre ni la frappe ni l'écran, et prévenez les personnes qui partagent le PC : surveiller quelqu'un à son insu est illégal.

## Vérifier

```sh
pnpm lint && pnpm typecheck && pnpm test && pnpm build
```
