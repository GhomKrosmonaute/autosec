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

## Installer

Rien d'autre à installer : ni Node, ni npm. Tous les fichiers sont sur la [page des versions](https://github.com/GhomKrosmonaute/autosec/releases/latest).

|                        | Windows                                                                                            | macOS   | Linux                                                                                                                                                                                                                                                                                                 |
| ---------------------- | -------------------------------------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1. PC à surveiller** | [.exe](https://github.com/GhomKrosmonaute/autosec/releases/latest/download/Autosec-win.exe)        | bientôt | [.AppImage](https://github.com/GhomKrosmonaute/autosec/releases/latest/download/Autosec-linux.AppImage), [.deb](https://github.com/GhomKrosmonaute/autosec/releases/latest/download/Autosec-linux.deb), [.rpm](https://github.com/GhomKrosmonaute/autosec/releases/latest/download/Autosec-linux.rpm) |
| **2. Relais**          | [.exe](https://github.com/GhomKrosmonaute/autosec/releases/latest/download/Autosec-relais-win.exe) | bientôt | [x64](https://github.com/GhomKrosmonaute/autosec/releases/latest/download/Autosec-relais-linux)                                                                                                                                                                                                       |

**3. Téléphone** : [Android](https://github.com/GhomKrosmonaute/autosec/releases/latest/download/Autosec-android.apk). Sur iPhone, l'app se compile avec un Mac, voir [Développer](#développer).

### 1. Le PC à surveiller

Les installateurs ne sont pas encore signés :

- **Windows** : dans l'avertissement SmartScreen, choisissez « Informations complémentaires », puis « Exécuter quand même ».
- **macOS** : après un premier essai refusé, ouvrez Réglages Système, « Confidentialité et sécurité », puis « Ouvrir quand même ».
- **Linux** : pour l'AppImage, `chmod +x Autosec-linux.AppImage` avant de l'ouvrir.

### 2. Le relais

Lancez-le sur une autre machine, toujours allumée. C'est lui qui vous prévient si le PC est coupé. Il affiche l'adresse à saisir dans Autosec au premier lancement. Sur macOS et Linux, rendez d'abord le fichier exécutable, puis lancez-le dans un terminal :

```sh
chmod +x Autosec-relais-linux && ./Autosec-relais-linux
```

Pour recevoir des alertes hors de chez vous, donnez-lui une adresse publique en HTTPS, derrière un proxy (Caddy, nginx, Traefik…), et mettez `TRUST_PROXY=true`.

Sur un serveur, deux autres façons de le lancer, la première avec Node 24 ou plus (elle convient aussi aux Mac Intel), la seconde depuis une copie de ce dépôt :

```sh
npx @ghom/autosec
```

```sh
docker build -f apps/relay/Dockerfile -t autosec-relay .
docker run -d --restart unless-stopped -p 8787:8787 -v autosec:/data autosec-relay
```

Il écoute sur le port 8787 et garde sa base dans `./data`.

| Variable du relais      | Défaut                | Effet                                                                         |
| ----------------------- | --------------------- | ----------------------------------------------------------------------------- |
| `PORT`, `HOST`          | `8787`, `0.0.0.0`     | Adresse d'écoute                                                              |
| `DATABASE_PATH`         | `./data/relay.sqlite` | Base de données                                                               |
| `TRUST_PROXY`           | `false`               | À mettre à `true` derrière un proxy, pour limiter les abus par adresse réelle |
| `OFFLINE_GRACE_SECONDS` | `45`                  | Attente avant l'alerte « connexion coupée »                                   |
| `RETENTION_DAYS`        | `30`                  | Durée de conservation des messages chiffrés                                   |
| `NTFY_URL`              | `https://ntfy.sh`     | Serveur ntfy                                                                  |
| `EXPO_ACCESS_TOKEN`     | aucun                 | Jeton Expo, si votre projet l'exige                                           |

### 3. Le téléphone

Ouvrez `Autosec-android.apk` sur le téléphone et autorisez l'installation depuis cette source.

### 4. Relier les deux

Scannez avec le téléphone le QR code affiché par le PC, puis activez la surveillance : à la main, selon un horaire ou au verrouillage de l'écran. Pour surveiller aussi avant l'ouverture de session, installez le service de veille depuis les réglages du PC.

### Notifications

- **ntfy** : renseignez un sujet dans les réglages du téléphone. Aucun compte requis.
- **Expo** : demande une version compilée (`pnpm --filter @autosec/mobile android` ou `ios`), un `projectId` EAS et, sur Android, une configuration Firebase. Expo Go ne suffit pas.

## Développer

```sh
pnpm install
pnpm dev:relay      # relais, port 8787
pnpm dev:desktop    # application du PC
pnpm dev:mobile     # application du téléphone
pnpm dev:web        # site, http://localhost:3100
```

Avec Node 24 ou plus et pnpm 10, après `git clone https://github.com/GhomKrosmonaute/autosec.git`.

### Compiler

```sh
pnpm package                                  # installateur du PC, dans apps/desktop/dist
pnpm --filter @ghom/autosec build:executable  # relais autonome, dans apps/relay/dist/bin (Node 26)
pnpm --filter @autosec/mobile android         # app sur un téléphone branché, avec Android Studio
pnpm --filter @autosec/mobile ios             # la même sur iPhone, sur un Mac avec Xcode
```

Sous Linux, le `.deb` et le `.rpm` demandent `libcrypt.so.1` (sur Fedora : `sudo dnf install libxcrypt-compat`), et le `.rpm` demande `rpmbuild`. L'AppImage est créée avant et n'en a pas besoin.

### Publier une version

```sh
git tag v0.1.1 && git push origin v0.1.1
```

La CI construit tous les fichiers et les publie dans une version GitHub. Le site pointe toujours vers la dernière. L'APK est signé avec la clé des secrets `ANDROID_KEYSTORE_BASE64` et `ANDROID_KEYSTORE_PASSWORD` : gardez-en une copie, car sans elle les téléphones refuseront les mises à jour.

Le site https://autosec.ghom.fr est déployé par Vercel à chaque push sur `main`. `NEXT_PUBLIC_SITE_URL` contient son adresse.

### Publication sur npm

Un push sur `main` publie `@ghom/autosec` si les tests passent et si sa version n'est pas encore sur npm. Pour sortir une version :

```sh
cd apps/relay && npm version patch --no-git-tag-version
```

puis commit et push. npm fait confiance au workflow `ci.yml`, sans jeton à stocker. Cette autorisation, déjà en place, a été donnée avec :

```sh
npm trust github @ghom/autosec --repo GhomKrosmonaute/autosec --file ci.yml --allow-publish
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
