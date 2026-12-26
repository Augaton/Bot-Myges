# Déploiement

Deux programmes, un seul dépôt :

- **le bot**, qui parle à Discord et à MyGES ;
- **le panel**, un site web facultatif, dans son propre processus et sans les secrets du bot.

`node index.js` lance le bot, et le panel avec lui si `PANEL_PORT` est renseigné. Il relance celui des deux qui plante.

| Tu veux… | Lis |
| --- | --- |
| Installer le bot | [1](#1-créer-lapplication-discord), [2](#2-écrire-le-env), puis [3A (Pelican)](#3a-lancer-sur-pelican-ou-pterodactyl) ou [3B (systemd)](#3b-lancer-avec-systemd) |
| Ouvrir le panel | [4](#4-ouvrir-le-panel) |
| Passer à une nouvelle version | [5](#5-mettre-à-jour) |
| Restaurer, déménager, surveiller | [6](#6-exploiter) |
| Comprendre une panne | [7](#7-dépanner) |
| Connaître un réglage ou une limite | [8](#8-référence) |

Dans tout ce document, remplace `203.0.113.10` par l'adresse IP publique du serveur.

## 1. Créer l'application Discord

1. Sur le [portail développeur](https://discord.com/developers/applications), crée une application.
2. Dans **Bot**, génère le token : c'est `DISCORD_TOKEN`. Aucun « Privileged Gateway Intent » n'est nécessaire.
3. Invite le bot, en remplaçant `ID` par l'identifiant de l'application :

```
https://discord.com/oauth2/authorize?client_id=ID&scope=bot+applications.commands&permissions=19456
```

`19456` donne trois droits : voir les salons, envoyer des messages, intégrer des liens.

## 2. Écrire le `.env`

À la racine du projet :

```env
DISCORD_TOKEN=token_du_bot
ENCRYPTION_KEY=64_caracteres_tires_au_hasard
OWNER_IDS=ton_identifiant_discord
```

Pour tirer la clé :

```bash
node -p "require('node:crypto').randomBytes(32).toString('hex')"
```

⚠️ **`ENCRYPTION_KEY` déchiffre tous les mots de passe MyGES enregistrés.** Ne la garde jamais avec `saved_data.json` sur un même support non chiffré. Ne la change pas non plus une fois le bot en service : tous les utilisateurs devraient refaire `/login`.

`OWNER_IDS` est facultatif, mais sans lui personne ne reçoit les [MP de surveillance](#surveillance). Les autres variables sont dans la [référence](#variables-denvironnement).

Pour que `/campus` donne les codes d'accès, copie aussi `campus.example.json` en `campus.json` et remplis-le. Le dépôt est public : ce fichier ne doit jamais y entrer, et git l'ignore. Il est relu à chaque appel, sans redémarrage.

## 3A. Lancer sur Pelican (ou Pterodactyl)

Le bot et le panel tournent dans un seul serveur Pelican, avec Node.js 22.18 ou plus.

1. Envoie le projet, avec le `.env` et `campus.json`.
2. Prépare le programme. Le serveur exécute `dist/`, jamais `src/` :
   - **compilé sur le serveur** : `npm ci --ignore-scripts && npm run build` ;
   - **compilé chez toi** : `npm run build`, envoie aussi `dist/`, puis `npm ci --ignore-scripts --omit=dev` sur le serveur.
3. Mets `node index.js` comme commande de démarrage. N'emploie pas `node dist/index.js` : le panel ne démarrerait pas, et plus rien ne relancerait le bot.

`npm start` convient aussi, mais recompile à chaque démarrage.

## 3B. Lancer avec systemd

```bash
sudo useradd --system --create-home --shell /usr/sbin/nologin botmyges
sudo git clone https://github.com/Augaton/Bot-Myges.git /opt/botdiscordmyges
sudo chown -R botmyges: /opt/botdiscordmyges
cd /opt/botdiscordmyges
sudo -u botmyges -H npm ci --ignore-scripts
sudo -u botmyges -H npm run build
```

Ajoute le `.env`, lisible par le compte `botmyges`, puis crée `/etc/systemd/system/botmyges.service` :

```ini
[Unit]
Description=Bot Discord MyGES
Wants=network-online.target
After=network-online.target

[Service]
Type=simple
User=botmyges
WorkingDirectory=/opt/botdiscordmyges
# systemd relance déjà le bot : inutile de passer par index.js.
ExecStart=/usr/bin/node dist/index.js
Restart=always
RestartSec=10
# Erreur de configuration (code 78) : relancer n'y changerait rien.
RestartPreventExitStatus=78
KillSignal=SIGTERM
TimeoutStopSec=20
Environment=NODE_ENV=production
# Limite la mémoire que glibc réserve pour les threads de rendu des images.
Environment=MALLOC_ARENA_MAX=2

# Durcissement
NoNewPrivileges=true
PrivateTmp=true
PrivateDevices=true
ProtectSystem=strict
ProtectHome=true
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectControlGroups=true
RestrictSUIDSGID=true
RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6
LockPersonality=true
CapabilityBoundingSet=
UMask=0077
ReadWritePaths=/opt/botdiscordmyges
# Pas de MemoryDenyWriteExecute : le compilateur à la volée de Node en a besoin.

[Install]
WantedBy=multi-user.target
```

`ProtectHome` cache `/home` : Node doit être installé pour tout le système, pas avec nvm. `command -v node` donne le chemin à mettre dans `ExecStart`.

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now botmyges
journalctl -u botmyges -f
```

**Pour le panel**, copie ce service sous le nom `panelmyges.service`, avec `ExecStart=/usr/bin/node dist/panel/server.js`. Garde le même compte : le bot écrit pour le panel des fichiers que ce compte seul peut lire. Le panel ne prend dans le `.env` que les variables `PANEL_*`.

## 4. Ouvrir le panel

L'étudiant y tape son mot de passe scolaire : **le HTTPS est obligatoire**. Le panel refuse de démarrer sur une adresse joignable du réseau sans certificat, ni proxy déclaré. Le montage conseillé met nginx devant : il apporte le HTTPS et une page « indisponible » quand le panel est arrêté.

```
Navigateur ──HTTPS──> nginx :8443 ──HTTP──> panel :8788
```

Le pare-feu doit laisser entrer les ports **80** (renouvellement du certificat) et **8443**, mais jamais 8788.

### 4.1 Régler le panel

Le réglage dépend de l'endroit où tourne le panel :

| | Pelican | systemd, même machine que nginx |
| --- | --- | --- |
| `PANEL_HOST` | `0.0.0.0` : dans le conteneur, `127.0.0.1` serait injoignable pour nginx | `127.0.0.1` |
| Adresse visée par nginx | Celle de l'interface Docker, `172.18.0.1:8788` par défaut | `127.0.0.1:8788` |

Ajoute au `.env`, avec le `PANEL_HOST` de ta colonne :

```env
PANEL_HOST=0.0.0.0
PANEL_PORT=8788
PANEL_TRUST_PROXY=1
PANEL_PUBLIC_URL=https://203.0.113.10:8443
```

Sans `PANEL_PUBLIC_URL`, le panel marche, mais `/panel` ne donne aucun lien.

**Sur Pelican**, ajoute aussi une allocation `127.0.0.1:8788` au serveur du bot, en plus de son port principal. Pelican la publie sur l'interface Docker, jamais sur l'IP publique. Une allocation sur `0.0.0.0` ou sur l'IP publique exposerait le port. Redémarre, puis relève l'adresse réelle, parfois `172.19.0.1` :

```bash
sudo docker ps --format '{{.Ports}}' | grep 8788   # ex. 172.18.0.1:8788->8788/tcp
```

### 4.2 Obtenir le certificat

**Avec un nom de domaine**, c'est le plus simple : un enregistrement DNS A vers le serveur, puis le Certbot habituel. Le certificat dure 90 jours. Mets ensuite ce nom à la place de l'IP dans `PANEL_PUBLIC_URL` et `panel.conf`, et passe à [4.3](#43-installer-nginx).

**Avec une adresse IP seule**, Let's Encrypt donne un certificat gratuit de 6 jours. Il demande **Certbot 5.4 ou plus**. Si le serveur a une version plus ancienne, ne la remplace pas : elle gère peut-être le certificat d'un autre site. Installe la récente à part, avec ses propres dossiers :

```bash
sudo apt install python3-venv
sudo python3 -m venv /opt/certbot
sudo /opt/certbot/bin/pip install --upgrade pip certbot
/opt/certbot/bin/certbot --version   # 5.4 ou plus
```

**a. Répondre à Let's Encrypt sur le port 80.** Crée `/etc/nginx/sites-available/panel-acme`. Ce bloc ne concerne que les requêtes adressées à l'IP : les sites appelés par leur domaine ne changent pas.

```nginx
server {
    listen 80;
    server_name 203.0.113.10;
    location /.well-known/acme-challenge/ { root /var/www/certbot; }
    location / { return 404; }
}
```

```bash
sudo mkdir -p /var/www/certbot
sudo ln -s /etc/nginx/sites-available/panel-acme /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

**b. Demander le certificat.**

```bash
sudo /opt/certbot/bin/certbot certonly --webroot -w /var/www/certbot \
  --preferred-profile shortlived --ip-address 203.0.113.10 \
  --deploy-hook 'systemctl reload nginx' \
  --config-dir /etc/letsencrypt-ip --work-dir /var/lib/letsencrypt-ip --logs-dir /var/log/letsencrypt-ip
sudo ls /etc/letsencrypt-ip/live/   # donne le dossier exact du certificat
```

**c. Automatiser le renouvellement**, sans quoi le panel tombe au bout de 6 jours. Crée `/etc/cron.d/panel-cert`, sur une seule ligne :

```
17 */6 * * * root /opt/certbot/bin/certbot renew -q --config-dir /etc/letsencrypt-ip --work-dir /var/lib/letsencrypt-ip --logs-dir /var/log/letsencrypt-ip
```

Puis vérifie qu'il passe :

```bash
sudo /opt/certbot/bin/certbot renew --dry-run --config-dir /etc/letsencrypt-ip --work-dir /var/lib/letsencrypt-ip --logs-dir /var/log/letsencrypt-ip
```

### 4.3 Installer nginx

Depuis le dossier du projet :

```bash
sudo mkdir -p /var/www/panel-myges
sudo cp deploy/nginx/panel-down.html /var/www/panel-myges/
sudo cp deploy/nginx/panel.conf /etc/nginx/sites-available/panel-myges
```

Dans `/etc/nginx/sites-available/panel-myges`, adapte :

- `server_name` et les deux chemins du certificat ;
- l'adresse des **trois** `proxy_pass`, d'après le tableau de [4.1](#41-régler-le-panel).

```bash
sudo ln -s /etc/nginx/sites-available/panel-myges /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

Garde le bloc `location /agenda/` tel quel : les liens d'abonnement contiennent un secret, que nginx ne doit pas écrire dans ses journaux.

`access_log off` coupe le journal des visites, et la page de connexion l'annonce aux étudiants (« Ce qu'on retient, ou pas »). Si tu le rétablis, ou si tu te passes de ce fichier, corrige aussi ce texte dans `assets/panel/app.js`. Les erreurs restent dans `/var/log/nginx/error.log`, avec l'adresse IP et la page demandée.

### 4.4 Vérifier

**Depuis une autre machine** :

```bash
curl -I https://203.0.113.10:8443/    # 200, ou 503 si le panel est arrêté
curl -m 5 http://203.0.113.10:8788/   # doit échouer
```

Si la seconde commande répond, le port est public : corrige l'allocation ou le pare-feu. Le panel refuse ces accès directs (403), mais ce n'est qu'une seconde barrière.

### Sans nginx

- **Essai en local** : `npm run panel`, puis `http://localhost:3000`. Pas `127.0.0.1` : seul `localhost` accepte le cookie sans HTTPS.
- **HTTPS servi par le panel lui-même** : `PANEL_HOST=0.0.0.0`, avec `PANEL_TLS_CERT` et `PANEL_TLS_KEY` vers une copie du certificat lisible par son compte. Pas de page « indisponible » dans ce cas.

## 5. Mettre à jour

**systemd** :

```bash
cd /opt/botdiscordmyges
sudo -u botmyges -H git pull
sudo -u botmyges -H npm ci --ignore-scripts
sudo -u botmyges -H npm run build
sudo systemctl restart botmyges   # et panelmyges, s'il existe
```

**Pelican** : envoie les nouveaux fichiers sans toucher à ceux de [« Fichiers à conserver »](#fichiers-à-conserver), refais l'étape 2 de [3A](#3a-lancer-sur-pelican-ou-pterodactyl), puis redémarre. Un fichier de `src/` envoyé seul ne change rien tant que `dist/` n'est pas reconstruit.

Ensuite :

- si `deploy/nginx/panel.conf` a changé, reporte les changements à la main dans la copie du serveur, puis recharge nginx ;
- au démarrage, le bot annonce la nouvelle version dans les salons de mise à jour, sauf pour un simple correctif (4.10.0 → 4.10.2). Si tu en as sauté plusieurs, un seul message les résume toutes. `/help` affiche la version en service.

## 6. Exploiter

### Fichiers à conserver

Tous sont à la racine du projet, ignorés par git et réservés au compte du bot.

| Fichier | Contenu | Pour déménager |
| --- | --- | --- |
| `.env` | Token et clé de chiffrement | **Indispensable** |
| `saved_data.json` | Identifiants MyGES chiffrés, réglages des serveurs et des alertes | **Indispensable** |
| `campus.json` | Codes d'accès des campus | À copier |
| `panel_sessions.json` | Sessions « Rester connecté », chiffrées. Le supprimer déconnecte tout le monde | Facultatif |
| `saved_data.json.copie-AAAA-MM-JJ` | Copies de secours des trois derniers jours | Inutile |
| `saved_data.json.etat` | Dates et causes des arrêts, pour la surveillance | Inutile |
| `panel_feeds/` | Abonnements d'agenda chiffrés, refaits toutes les 30 minutes | Inutile |
| `panel_tickets/` | Liens de connexion au panel, valables 10 minutes | Inutile |
| `logs/` | Journaux des 14 derniers jours | Inutile |

Pour déménager, arrête l'ancien bot **avant** de copier : deux bots avec le même token répondraient tous les deux.

### Copies de secours

Le bot copie `saved_data.json` une fois par jour, à côté de l'original, et garde les trois dernières copies. Elles rattrapent un fichier effacé ou abîmé, **pas la perte du disque ni du serveur**.

Pour t'en protéger, copie `saved_data.json` ailleurs, sans `ENCRYPTION_KEY`. Ne garde pas ces copies longtemps : `/logout` nettoie celles du serveur, pas les tiennes.

**Restaurer**, dans cet ordre :

1. Arrête le bot. En marche, il réécrirait le fichier avec ce qu'il a en mémoire.
2. Mets de côté le `saved_data.json` abîmé, s'il existe encore.
3. Copie la copie choisie sous le nom `saved_data.json`, avec le même propriétaire et le mode 600.
4. Relance le bot avec la même `ENCRYPTION_KEY`. Sans elle, la copie est illisible.

Ce qui a changé depuis la copie est perdu : nouveaux comptes, réglages, liens d'agenda. Quelques alertes déjà reçues peuvent repartir.

### Journaux

- **`node index.js` ou `npm start`** : `logs/bot-AAAA-MM-JJ.log` et `logs/panel-AAAA-MM-JJ.log`, à l'heure de Paris.
- **systemd** : `journalctl -u botmyges`.

| Repère | Ce qu'il dit |
| --- | --- |
| `[SANTÉ]` | Toutes les heures : mémoire, sessions, ping. Une mémoire qui grimpe sans cesse annonce un plantage |
| `[SUPERVISEUR]` | Arrêts et relances du bot et du panel |
| `[DISCORD]` | Coupures et reconnexions à Discord |
| `[MYGES]` | Erreurs de MyGES, réessayées automatiquement |
| `[FORMAT]` | Écart entre ce que MyGES envoie et ce que le bot attend |

### Surveillance

Les propriétaires (`OWNER_IDS`) reçoivent un MP dans trois cas :

- **Le bot a planté.** Le MP part au redémarrage, avec la cause si le bot a pu la noter. Un MP toutes les 6 heures au plus. Un arrêt normal n'envoie rien ; le bouton « Kill » de Pelican, si.
- **MyGES est illisible pour tout le monde** depuis au moins 3 heures. Un MP par panne.
- **La copie de secours du jour est impossible.** Un MP par jour au plus.

Ils ont aussi `/serveurs`, en lecture seule : les serveurs où est le bot, leur configuration et le résumé des lignes `[FORMAT]`. Et `/config` leur est ouvert sur tous les serveurs, même sans y être administrateurs.

**Lire `[FORMAT]`.** L'API de MyGES n'est pas documentée : un champ renommé rendrait une fonction muette, sans erreur. Le bot note donc les champs attendus qu'il n'a jamais reçus depuis son démarrage :

```
[FORMAT] MyGES, cours : champs attendus présents. Types vus : Cours, Examen.
[FORMAT] MyGES, dépôts : jamais vus : pgr_id. Reçus : …
```

Un champ « jamais vu » n'est pas toujours une erreur : MyGES peut omettre un champ vide. Les examens sont reconnus au type « Examen » ; si MyGES en écrit un autre, corrige `isExam` dans `src/utils/format.ts`.

## 7. Dépanner

| Symptôme | Cause et remède |
| --- | --- |
| Le bot s'arrête aussitôt, sans être relancé | Erreur de configuration (code 78) : le message dit laquelle. Token absent ou refusé, `ENCRYPTION_KEY` absente ou trop courte, `saved_data.json` illisible |
| Le bot tourne, mais aucun compte ne s'ouvre, avec `unable to authenticate data` dans les journaux | `ENCRYPTION_KEY` n'est plus celle qui a chiffré les données : remets l'ancienne |
| `dist/ introuvable` | `npm run build` n'a pas été lancé, ou `dist/` n'a pas été envoyé |
| Une mise à jour ne change rien | `dist/` date d'avant : reconstruis-le, puis redémarre |
| Commandes traitées deux fois, ou erreurs au hasard | Deux bots tournent avec le même token |
| `saved_data.json a disparu` dans les journaux | [Restaure une copie](#copies-de-secours) avant que des étudiants se reconnectent |
| `/panel` répond que le panel n'est pas disponible | `PANEL_PUBLIC_URL` absent, ou qui ne commence pas par `https://` |
| Page « Panel momentanément indisponible » | Panel arrêté, ou mauvaise adresse dans les `proxy_pass` : compare avec `docker ps` |
| Le panel refuse de démarrer sans HTTPS | Derrière nginx, il manque `PANEL_TRUST_PROXY=1` ; sinon, il manque le certificat |
| « Accès direct refusé » | Le port 8788 est appelé sans passer par nginx, ou `X-Forwarded-For` manque dans la configuration de nginx |
| « Origine refusée » à la connexion | nginx doit transmettre `Host $http_host`, et non `$host`, qui perd le port |
| Certificat expiré | Le renouvellement échoue : relance-le avec `--dry-run`, et vérifie que le port 80 est ouvert |
| `/campus` refuse un étudiant qui y a droit | La ligne `[CAMPUS] Accès refusé…` cite les campus de son agenda : ajoute celui qui manque à `OUR_CAMPUSES` (`src/commands/campus.ts`) |
| « Trop de tentatives » pour tout le monde au panel | 300 échecs en 15 minutes : la connexion rouvre à la fin de ce délai, les sessions ouvertes continuent |

Le bot s'arrête de lui-même, pour être relancé, dans trois cas : exception non interceptée, session Discord invalidée, ou Discord injoignable depuis plus de 15 minutes. Il lui faut donc toujours un superviseur : `index.js` ou systemd. `index.js` attend 1 s avant de relancer, puis 2 s, 4 s… jusqu'à 60 s.

## 8. Référence

### Variables d'environnement

Le `.env` est lu à la racine du projet. Une variable déjà définie dans l'environnement l'emporte. Le fuseau horaire n'est pas réglable : c'est toujours l'heure de Paris.

**Bot**

| Variable | Défaut | Rôle |
| --- | --- | --- |
| `DISCORD_TOKEN` | obligatoire | Token du bot |
| `ENCRYPTION_KEY` | obligatoire | Chiffre les identifiants MyGES. Au moins 32 caractères |
| `OWNER_IDS` | aucun | Identifiants Discord des propriétaires, séparés par des virgules |
| `PANEL_PUBLIC_URL` | aucune | Adresse `https://` du panel, donnée par `/panel` et par l'annonce de mise à jour |
| `DB_FILE` | `saved_data.json` | Données enregistrées |
| `CAMPUS_FILE` | `campus.json` | Codes d'accès des campus |

**Panel**

| Variable | Défaut | Rôle |
| --- | --- | --- |
| `PANEL_PORT` | `3000` | Port d'écoute. Renseigné, `node index.js` lance aussi le panel |
| `PANEL_HOST` | `127.0.0.1` | Adresse d'écoute |
| `PANEL_TRUST_PROXY` | absent | `1` derrière nginx, et seulement là |
| `PANEL_TLS_CERT`, `PANEL_TLS_KEY` | absents | Certificat et clé privée, sans nginx. Relus toutes les 6 h |
| `PANEL_SESSIONS_FILE` | `panel_sessions.json` | Sessions « Rester connecté » |
| `PANEL_FEEDS_DIR` | `panel_feeds` | Abonnements d'agenda, écrits par le bot, servis par le panel |
| `PANEL_TICKETS_DIR` | `panel_tickets` | Liens de connexion, écrits par le bot, supprimés par le panel à l'usage |

Le bot et le panel doivent voir les deux mêmes dossiers, distincts l'un de l'autre.

### Limites

**Bot**

| Quoi | Limite |
| --- | --- |
| Commandes | 10 par 30 s et par personne |
| Clics dans un message | 20 par 30 s et par personne |
| Partages dans un salon | 3 par minute et par personne, droit d'écrire requis |
| `/login` | 5 essais par 15 min, par compte Discord et par identifiant MyGES ; 30 échecs par 15 min en tout |
| Images en attente | 16, les suivantes sont refusées |

**Panel**

| Quoi | Limite |
| --- | --- |
| Échecs de connexion, par 15 min | 5 par identifiant et par réseau, 20 par réseau, 20 par identifiant, 300 en tout |
| Connexions réussies | 10 par compte et par 15 min |
| Sessions | 3 par compte, 30 min d'inactivité, 12 h au plus |
| « Rester connecté » | Jusqu'à l'expiration du jeton MyGES (7 jours environ), 30 jours au plus |
| Requêtes | 120 par minute et par compte, plus 300 photos |
| Changements d'équipe | 10 par compte et par 15 min |
| « Déconnecter mes autres appareils » | 5 par compte et par 15 min |
| Lectures d'un abonnement d'agenda | 60 par réseau et par 15 min |
| Téléchargements | 1 par compte, 3 en tout, 25 Mo et 5 min au plus |

Un réseau est un /24 en IPv4 et un /64 en IPv6. Ces compteurs vivent en mémoire : un redémarrage les remet à zéro.

### Ce qui est chiffré, et comment

- **Identifiants MyGES** : AES-256-GCM, avec une clé dérivée d'`ENCRYPTION_KEY` par scrypt. Le sel est dans `saved_data.json`, sous `crypto` : ne le supprime pas.
- **Notes et absences déjà signalées** : des empreintes HMAC, jamais les valeurs. Les cours déjà vus sont chiffrés comme les identifiants.
- **Sessions « Rester connecté »** : chiffrées avec une clé tirée du cookie de l'étudiant, dont le serveur ne garde que l'empreinte. Le fichier seul ne donne ni jeton, ni nom, ni identifiant.
- **Abonnements d'agenda et liens de connexion** : chiffrés avec le secret de leur lien. Le fichier seul ne donne rien, et le panel n'a jamais la clé du bot.
- **Documents et photos** : ils passent par la mémoire du panel, jamais par le disque.

### Venir d'une version antérieure à la 3.4

`ENCRYPTION_KEY` doit faire exactement 32 caractères pour relire les anciennes données. Au premier démarrage, le bot les rechiffre et garde l'original sous le nom `saved_data.json.bak-avant-scrypt`. **Supprime cette copie une fois la nouvelle version validée** : `/logout` ne l'efface pas. Pour revenir en arrière, arrête le bot et remets-la à la place de `saved_data.json`.
