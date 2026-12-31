# Patente

[English](README.md)

Les tâches de la maison et du terrain, notées en une phrase. L'app s'en souvient et en reparle au bon moment : **c'est elle
qui relance, pas l'autre personne**. Pas de compteur de retards, pas de points, pas de classement. On prend une tâche; on ne
l'assigne pas. Une des applications de [descaps.ca](https://descaps.ca), avec le même compte et les mêmes groupes. Le nom est
provisoire. Sans publicité, logiciel libre (AGPL-3.0).

## Ce qu'elle fait

- **Noter** : une phrase, une photo si on veut, et c'est tout. Le « quand » vient plus tard.
- **Répondre à « Quand? »** : « Je le fais », « Pas avant », « On le fait faire », « On ne le fera pas » ou « Un jour ». La
  personne qui a demandé voit la réponse, et sait que l'app fera le suivi.
- **Des tâches** avec des étapes, des notes, un coût, une durée, une date limite si elle est vraie, une récurrence et un
  historique. « J'ai devant moi » montre ce qui entre dans 15 minutes, une heure, une demi-journée ou plus.
- **Des tournées**, que chaque maison crée et modifie :
  - *en continu* : chaque morceau a son rythme (les robots, les plantes);
  - *une corvée* : tout une fois, aux dates choisies (les fenêtres, par étage, intérieur et extérieur);
  - *quand ça arrive* : le déneigement, par zones mises en ordre en les glissant, chacune à partir de tant de neige.
- **L'équipement** : des modèles proposent l'entretien habituel; tout se change avant et après.
- **Des rappels** : un résumé par semaine, et un avis seul pour une promesse, une vraie date limite ou le gel. Un avis ignoré
  revient une fois, pas plus.
- **La météo**, pour la neige et le gel seulement.
- Français et anglais, clair et sombre, installable.

## Les choix par défaut

Rien de ceci n'est définitif.

| | Par défaut | Où le changer |
|---|---|---|
| À qui l'app demande « quand? » | la personne qui a créé la maison | La maison |
| Qui voit la maison | tous les membres d'un groupe descaps.ca, ou soi seulement | La maison |
| Zones de déneigement, dans l'ordre | entrée 3 cm, escalier 2, chemin de l'appart 3, portes de garage 5, stationnement de côté 8, patio 15 | la tournée |
| Résumé de la semaine | dimanche, 18 h | Les rappels |
| Avis d'une date | 17 h | Les rappels |
| Avis de neige | non | Les rappels |
| « Pas avant le matériel » | l'app redemande après 14 jours | `shared/task.ts` |
| Une nouvelle tournée de déneigement | après 3 jours sans neige et sans zone à faire | `server/rounds.ts` |
| Neige et gel à signaler | 2 cm, −2 °C, d'ici 24 heures | `shared/outlook.ts` |

## Comment elle est faite

Cloudflare Pages et Functions, D1, TypeScript; aucun cadriciel dans la page. Les comptes, les groupes, les langues et l'app
installable viennent de [descaps-common](https://github.com/jocgir/descaps-common).

- `DB` contient les tables de Patente (`chore_…`), suivies dans `patente_migrations`.
- `PL` est la base partagée de descaps.ca (celle de Potluck). Patente y lit les groupes et y connecte les gens; elle n'en
  change jamais le schéma.
- `shared/` contient les règles, communes au serveur et à la page : quand une tâche revient, où elle s'affiche, quand rappeler.
- [worker/](worker/index.ts) est un petit Worker qui passe tous les quarts d'heure : il lit la météo et envoie les rappels.
  Les Functions de Pages ne peuvent pas suivre un horaire.
- [server/weather.ts](server/weather.ts) est le seul fichier qui connaît le service météo, [Open-Meteo](https://open-meteo.com)
  (gratuit pour un usage non commercial, CC BY 4.0). Il ne reçoit que la position arrondie de la ville, à une dizaine de
  kilomètres. Avec `DEV=1`, la météo est inventée et rien n'est envoyé.
- Les textes sont dans `locales/ui` (la page) et `locales/server` (les avis, les erreurs).
- [maquette/](maquette/index.html) est la maquette de départ, gardée telle quelle, sauf ses zones, qui se glissent aussi pour les
  mettre en ordre.

## La lancer

```bash
npm install
cp wrangler.example.toml wrangler.toml
cp worker/wrangler.example.toml worker/wrangler.toml
printf 'ACCOUNTS_SECRET=local-secret\nDEV=1\n' > .dev.vars
npm run db:local
npm run dev:seed
npm run dev
```

L'app est à http://127.0.0.1:8802 (pas `localhost`). `npm run dev:seed` remet une maison inventée dans les bases locales, avec
deux personnes : alex@example.test, à qui l'app demande « quand? », et camille@example.test. Le code de connexion s'affiche
dans la page.

Pour les rappels, `npm run vapid-keys` fait une paire de clés à mettre dans `.dev.vars`. `npm run dev:dist` sert la version
construite, la seule qui a le service worker, donc les avis et le mode hors ligne.

`npm run lint`, `npm run typecheck`, `npm test` et `npm run build` sont ce que la CI exécute.

## La mettre en ligne

Rien n'est automatique : pousser sur `main` lance seulement les tests. Son adresse est `patente.descaps.ca` : le projet
Cloudflare Pages `patente`, le Worker `patente-reminders` et la base D1 `patente`, à elle seule.

1. `npx descaps-secrets local --force` écrit `wrangler.toml` et `.dev.vars` (des valeurs d'essai). `worker/wrangler.toml` se
   copie de son exemple, avec les mêmes bases et la même clé publique.
2. `npm run db:remote` applique les migrations de Patente. La base partagée n'est jamais touchée.
3. `npm run deploy:reminders` publie le Worker. Sans sa clé, il n'envoie rien.
4. `npx descaps-secrets push` dit quels secrets manquent, et `--yes` les envoie : [secrets.json](secrets.json) contient des
   références à 1Password, jamais une valeur. **Ne jamais changer `ACCOUNTS_SECRET`** : il est le même dans toutes les apps.
   Changer les clés d'avis oblige chaque appareil à réactiver ses rappels.
5. `npm run deploy` construit l'app et la publie, d'une `main` à jour. Un secret changé compte au déploiement suivant.
6. La première fois, dans le tableau de bord de Cloudflare, **Workers & Pages → patente → Custom domains** : ajouter
   `patente.descaps.ca`. L'app a besoin de cette adresse pour la connexion.

## Ce qui reste

- Dix langues de la famille : es, pt, de, it, zh, ja, ru, ko, hi, ht. En attendant, elles montrent l'anglais.
- Essayer un vrai avis sur un iPhone et une Apple Watch, et la vraie météo.
- Plus tard : noter avec Siri, des liens vers Panier et Pissenlit.
