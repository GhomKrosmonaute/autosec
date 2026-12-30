# @ghom/autosec

Relais d'Autosec, qui prévient votre téléphone quand on touche à votre PC. Il transmet les messages chiffrés entre les deux et envoie les notifications.

```sh
npx @ghom/autosec
```

Il faut Node 24 ou plus. Le relais écoute sur le port 8787 et garde sa base dans `./data`. Placez-le derrière HTTPS, sur une autre machine que le PC surveillé.

| Variable                | Défaut                |
| ----------------------- | --------------------- |
| `PORT`, `HOST`          | `8787`, `0.0.0.0`     |
| `DATABASE_PATH`         | `./data/relay.sqlite` |
| `TRUST_PROXY`           | `false`               |
| `OFFLINE_GRACE_SECONDS` | `45`                  |
| `RETENTION_DAYS`        | `30`                  |
| `NTFY_URL`              | `https://ntfy.sh`     |
| `EXPO_ACCESS_TOKEN`     | aucun                 |

Le relais ne peut pas lire le détail des événements ni les commandes. Il voit les heures, la gravité, l'adresse IP et le texte des notifications.
