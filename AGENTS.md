# Guide pour les assistants de code

Bot Discord et panel web pour MyGES. TypeScript, Node.js ≥ 22.18, npm. Le bot garde de vrais mots de passe scolaires : en cas de doute, choisis la solution la plus prudente.

[README.md](README.md) décrit les fonctions, [DEPLOY.md](DEPLOY.md) l'hébergement. Ce fichier ne dit que ce que le code ne montre pas.

## Interdits

- **Ne lance ni `npm start`, ni `npm run dev`, ni `node index.js`.** Ils connectent le vrai bot avec le token du `.env`, en double de celui en service. Pour essayer du code, écris un test.
- **N'affiche ni ne copie** `.env`, `saved_data.json*`, `campus.json`, `panel_sessions.json`, `panel_feeds/`, `panel_tickets/`, `logs/`.
- **Le dépôt est public.** Aucun code d'accès de campus, identifiant Discord, adresse de serveur ni donnée d'étudiant dans le code, les tests, la documentation ou les commits.
- **N'appelle pas la vraie API de MyGES** sans accord explicite. Des échecs répétés peuvent verrouiller le compte d'un étudiant.
- Pas de nouvelle dépendance sans accord. Il y en a deux à l'exécution, c'est voulu.

## Commandes

```bash
npm run typecheck                                   # le plus rapide
npm run build && node --test test/ics.test.js       # un seul fichier de test
TZ=UTC npm test                                     # tout, comme la CI
```

Les tests lisent `dist/` : sans `build`, ils vérifient l'ancien code. La CI tourne en UTC, sur Node 22 et 26 : un test qui suppose l'heure de Paris passe ici et échoue là-bas.

## Architecture

Deux processus, lancés et relancés par `index.js` :

- **le bot** : `src/index.ts`, puis `src/commands` et `src/tasks` ;
- **le panel** : `src/panel/server.ts`, et `assets/panel` servi tel quel, sans construction.

Ils ne se parlent que par des fichiers chiffrés : `panel_feeds/` (`utils/feedSeal.ts`) et `panel_tickets/` (`utils/panelTicket.ts`).

| Besoin | Où |
| --- | --- |
| Lire MyGES | `core/mygesData.ts`, avec cache par utilisateur. Pas les services de `myges/` directement |
| Session et données d'un utilisateur | `core/store.ts` (`getSession`, `loadData`, `saveData`) |
| Écrire un fichier privé | `utils/privateFile.ts` (atomique, mode 600) |
| Limiter une fréquence | `utils/rateLimit.ts` |
| Reconnaître un examen | `isExam` dans `utils/format.ts`, seul endroit qui connaît le nom du type |
| Bouton durable, sans collecteur | Routé dans `src/index.ts` ; tableau de bord dans `core/hub.ts` |

### Frontières à ne pas franchir

- **Le panel n'importe jamais `config.ts`, `crypto.ts` ni `core/store.ts`**, même indirectement : ils chargent les secrets du bot. Un module de `utils/` ou de `core/` partagé avec lui doit s'en passer aussi.
- **`config.ts` reste le premier import de `src/index.ts`** : il charge le `.env` et fixe le fuseau.
- **Les threads de rendu ne chargent pas discord.js** : c'est pourquoi `utils/markdown.ts` est séparé de `utils/format.ts`.

## Pièges

**MyGES**
- L'API n'est pas documentée. Une réponse peut être vide (204, donc `null`), et un champ absent ou renommé. Un nouveau champ employé s'ajoute à `core/mygesFormat.ts`.
- Un 401 ferme la session. Un 403 vient du pare-feu : ce n'est pas un mauvais mot de passe.
- Un mot de passe refusé n'est réessayé qu'une fois par jour. N'ajoute jamais de nouvelle tentative.
- Le jeton ne part que vers une adresse validée par `isTrustedMygesUrl`.
- Une première lecture est silencieuse : l'historique d'un étudiant n'est pas une nouveauté.

**Discord**
- Réponds en moins de 3 s : `deferReply` avant tout appel à MyGES.
- Les réponses sont éphémères. Un texte de MyGES passe par `md()`, et un message public porte `allowedMentions: { parse: [] }`.
- Les images se dessinent dans `utils/renderPool.ts`, jamais sur le thread principal.

**Panel**
- Dans `app.js`, tout texte passe par `h()`, jamais par `innerHTML`.
- La CSP interdit styles et scripts en ligne : une valeur dynamique passe par `withVars()`.
- Couleurs et rayons viennent des jetons de `:root`, dans les deux thèmes. `test/panel-style.test.js` le vérifie, contrastes compris.
- La fenêtre « Ce qu'on retient, ou pas » de la connexion est une promesse aux étudiants. Changer ce que le panel, nginx ou le bot garde, ou pour combien de temps, oblige à corriger son texte dans `app.js`.
- Les tests simulent un DOM et ne voient pas le rendu. N'annonce pas un écran comme fini sans qu'un humain l'ait regardé.

## Conventions

- Textes, commentaires, messages d'erreur et commits en français, noms du code en anglais. Le bot tutoie.
- Un commentaire dit pourquoi, pas quoi.
- Ni `enum`, ni `namespace`, ni propriété déclarée dans un constructeur (`erasableSyntaxOnly`).
- Une logique non triviale vient avec un test. Il charge `test/helpers.js` avant le code du bot, pour ne jamais toucher aux vraies données, et remplace `fetch`.
- Un nouveau fichier de données s'ajoute à `.gitignore` et au tableau « Fichiers à conserver » de `DEPLOY.md`. Une nouvelle variable d'environnement s'ajoute à sa référence.

## Versions

- Le numéro vit dans `package.json` et son verrou : `npm version X.Y.Z --no-git-tag-version`.
- **Changer X ou Y publie `utils/changelog.ts` sur tous les serveurs au prochain démarrage** : réécris ce texte avant, et résume l'ancien en tête de `PAST_RELEASES` : un serveur qui saute des versions en reçoit la compilation. Un correctif (Z) n'est pas annoncé, sauf s'il est nommé dans `ANNOUNCED_PATCH`.
- Le changelog et `/help` s'adressent aux étudiants : rien sur les outils du propriétaire (`/serveurs`, MP de surveillance).
- Commit : titre `VX.Y.Z`, ligne vide, corps court en français. Aucune ligne d'attribution à un outil. Ne commite et ne pousse que sur demande.
