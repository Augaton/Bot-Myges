# Bot-Myges

Ton agenda, tes notes, tes absences et tes projets MyGES, dans Discord et sur un site web, avec des alertes en message privé.

- **Dans Discord** : ta semaine et tes moyennes en image, visibles par toi seul.
- **Dans le panel**, un site web fait pour l'ordinateur comme pour le téléphone : tout le reste, des examens aux supports de cours.
- **En message privé** : une note tombe, un cours est déplacé, un rendu approche, tu le sais.

Service non officiel, sans lien avec MyGES ni le Réseau GES. Une même instance peut servir plusieurs serveurs Discord.

**Sommaire** : [Commandes](#commandes) · [Panel étudiant](#panel-étudiant) · [Alertes](#alertes-en-message-privé) · [Installer sur un serveur Discord](#sur-ton-serveur-discord) · [Tes données](#tes-données) · [Héberger le bot](#héberger-le-bot) · [Développer](#développer)

## Commandes

Commence par `/login`, avec ton identifiant MyGES (`p.nom`).

| Commande | Rôle |
| --- | --- |
| `/login` | Se connecter à MyGES |
| `/agenda` | Ta semaine ou ta journée en image, le prochain cours en tête |
| `/notes` | Tes moyennes par matière en image ; option `annee` pour une année passée |
| `/panel` | Ouvrir le panel sans retaper ton mot de passe, et t'abonner à ton agenda depuis ton calendrier |
| `/alertes` | Choisir tes alertes en message privé |
| `/campus` | Adresses et codes d'accès des campus, réservés aux étudiants qui y ont cours |
| `/help` | Les commandes, l'état de MyGES et les nouveautés |
| `/logout` | Se déconnecter et supprimer ses données |
| `/config` | Régler le bot sur un serveur (administrateurs) |

Les réponses ne sont visibles que par toi. Le bouton « Partager dans le salon » publie une copie de la vue affichée ; `/campus` n'en a pas.

## Panel étudiant

Il est réservé aux comptes étudiants. On y trouve :

- **Accueil** : le cours en cours ou le prochain, la journée, les échéances et les cinq prochains jours.
- **Agenda** : à la semaine ou au mois, coloré par campus, avec l'adresse et l'itinéraire, l'impression et l'export `.ics`.
- **Notes** : « Quelle note me faut-il ? », un simulateur de moyenne et l'évolution d'une année à l'autre.
- **Examens** : ceux des 12 prochaines semaines, avec la salle, la note à viser et les supports de la matière.
- **Absences** et **Projets** : l'historique, les étapes, les équipes et les rendus à venir.
- **Documents** : aperçu des PDF, des images, du texte, du code et du contenu des archives ZIP avant de télécharger. Un dossier entier se télécharge en une archive.
- **Annuaire**, **Actualités** et **Événements** de l'école.

« Aller à… » (Ctrl K ou `/`) cherche parmi les pages, les cours, les rendus, les notes et les documents. Notes, absences et documents se consultent aussi pour les années passées. Le panel s'installe sur un téléphone comme une application.

**Abonnement calendrier.** `/panel` donne un lien à coller dans Google Agenda ou sur un iPhone : les 12 prochaines semaines de cours et les rendus s'y mettent à jour seuls. Ce lien est personnel : qui l'a voit ton agenda. Tu peux le remplacer ou le supprimer à tout moment.

## Alertes en message privé

Elles sont toutes actives après `/login`, sauf le programme du matin. `/alertes` les coupe une par une.

La même commande propose le **silence la nuit**, désactivé par défaut : de 22 h à 7 h, seuls les rappels de rendus partent. Le reste attend le matin.

| Alerte | Quand |
| --- | --- |
| Nouvelles notes, nouvelles absences | Vérifiées toutes les heures. Une note arrive avec la moyenne de la matière et la moyenne générale |
| Changements d'agenda de la semaine à venir | Vérifiés toutes les heures : cours annulé, déplacé, ajouté ou changé de salle |
| Rendus de projets et de TP | 24 h puis 2 h avant, avec le nombre de fichiers déjà déposés par ton groupe |
| Pas encore de groupe | Une semaine avant le rendu, si tu peux choisir ton équipe |
| Examens | Une semaine avant, puis la veille, avec l'heure et la salle |
| Nouveaux supports de cours | Une fois par jour, après 18 h |
| Événements de l'école | Après 18 h, à la publication, puis avant la fin des inscriptions |
| Actualités de l'école | Une fois par jour, après 18 h |
| Programme du matin | Vers 7 h, désactivé par défaut |

Si tes messages privés sont fermés, le bot ne lit plus MyGES qu'une fois par jour pour toi.

## Sur ton serveur Discord

`/config`, réservé aux administrateurs, règle quatre choses, propres à chaque serveur :

- **Le tableau de bord** : un message à boutons (Se connecter, Agenda, Notes, Panel…) qui évite à tous de retenir les commandes. Chacun reçoit sa réponse en privé. Publie-le dans un salon où les membres ne peuvent pas écrire, pour qu'il reste visible.
- **Le salon des alertes projets** : chaque nouveau projet MyGES y est annoncé.
- **Le compte de référence** : celui dont les projets sont annoncés. Un administrateur ne peut désigner que le sien, après `/login`. S'il se déconnecte ou si MyGES refuse son mot de passe, le bot le signale une fois dans le salon des alertes.
- **Le salon des mises à jour** : les nouveautés du bot, à chaque nouvelle version.

Le bot a besoin de trois droits dans ces salons : voir le salon, envoyer des messages, intégrer des liens. `/config` signale ceux qui manquent.

## Tes données

**Le bot garde ton identifiant et ton mot de passe MyGES sur la machine qui l'héberge.** Il en a besoin pour lire MyGES à ta place. Ils sont chiffrés (AES-256-GCM, clé dérivée par scrypt), mais l'hébergeur détient la clé. Ne te connecte donc qu'à une instance dont tu connais l'hébergeur et à qui tu fais confiance.

- `/logout` supprime tes données, y compris dans les copies de secours que le bot garde trois jours sur la même machine. Seul son journal reste : il cite ton pseudo et ton identifiant Discord, et s'efface au bout de 14 jours.
- Si MyGES refuse ton mot de passe enregistré, le bot ne le réessaie qu'une fois par jour. Après 30 jours de refus sans nouveau `/login`, il supprime tes données.
- Le panel, lui, n'enregistre jamais ton mot de passe : il sert une fois à obtenir un jeton de MyGES. La case « Rester connecté » garde ta session (ce jeton, ton nom, ton identifiant et ton numéro MyGES), chiffrée, jusqu'à l'expiration du jeton (7 jours environ). « Mon profil » permet de déconnecter tes autres appareils. Le détail est sur la page de connexion, sous « Ce qu'on retient, ou pas ».
- Tes documents et les photos ne font que passer : ils ne sont pas enregistrés sur le serveur.

## Héberger le bot

Il faut Node.js 22.18 ou plus, et le token d'une [application Discord](https://discord.com/developers/applications).

```bash
git clone https://github.com/Augaton/Bot-Myges.git
cd Bot-Myges
npm ci --ignore-scripts
```

Crée un fichier `.env` à la racine :

```env
DISCORD_TOKEN=token_du_bot
ENCRYPTION_KEY=au_moins_32_caracteres_aleatoires
```

Puis lance-le :

```bash
npm start
```

Le panel est facultatif et demande un certificat HTTPS, possible sur une simple adresse IP. [DEPLOY.md](DEPLOY.md) couvre toute la mise en service : application Discord, Pelican ou systemd, panel, mises à jour, copies de secours et dépannage.

## Développer

Écrit en TypeScript avec [discord.js](https://discord.js.org/) et [@napi-rs/canvas](https://github.com/Brooooooklyn/canvas) pour les images. Le panel n'emploie ni framework ni étape de construction.

```bash
npm test            # compilation et tests, sans token ni accès à MyGES
npm run typecheck   # types seuls
npm run dev         # recompile et relance à chaque modification
```

`npm run dev` se connecte avec le token du `.env` : prends celui d'une application Discord de test, sinon deux bots répondront aux mêmes commandes.

| Dossier | Contenu |
| --- | --- |
| `src/commands` | Une commande Discord par fichier |
| `src/tasks` | Tâches de fond : alertes, annonces, abonnements d'agenda |
| `src/core` | Données enregistrées, sessions, cache des lectures de MyGES |
| `src/myges` | Client de l'API de MyGES |
| `src/panel`, `assets/panel` | Serveur et interface du panel |
| `src/utils` | Images, dates, formats, limites de fréquence |
| `deploy` | Configuration nginx du panel |

[AGENTS.md](AGENTS.md) donne les règles du code, pour un assistant comme pour un humain.
