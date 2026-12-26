// Gestion centralisée des sessions et de la persistance des identifiants.
import * as fs from 'node:fs';
import { GesAPI } from '../myges/ges-api';
import { BadCredentialsError } from '../myges/errors';
import { createKdfParams, decrypt, encrypt, isLegacy, useKdf } from '../crypto';
import { DB_FILE } from '../config';
import { log, logError } from '../utils/logger';
import { writePrivate } from '../utils/privateFile';
import type { EncryptedData, KdfParams } from '../crypto';
import type { GesAuthenticationToken } from '../myges/types/auth';

/**
 * Configuration propre à un serveur Discord. Un même bot peut ainsi servir
 * plusieurs serveurs (ex : une promo par serveur) avec des réglages distincts.
 */
export interface GuildConfig {
    // Salon où poster les alertes de nouveaux projets.
    announcementChannelId?: string;
    // Salon où poster les annonces de mise à jour du bot.
    updateChannelId?: string;
    // Compte MyGes (utilisateur Discord connecté) servant de référence pour ce
    // serveur : c'est son emploi du temps / ses projets qui alimentent les alertes.
    referenceUserId?: string;
    // Projets déjà annoncés sur CE serveur (évite les doublons).
    knownProjectIds: number[];
    // Faux tant qu'aucun cycle n'a lu les projets du compte de référence : le premier
    // cycle réussi les marque comme vus, sans les annoncer.
    projectsSeeded?: boolean;
    // Dernière version du bot annoncée sur CE serveur.
    lastAnnouncedVersion?: string;
    // Tableau de bord à boutons publié par /config (voir core/hub) : son salon et son message.
    hubChannelId?: string;
    hubMessageId?: string;
    // Annonces de projets en pause faute de compte de référence : « lost », il s'est déconnecté
    // et reste à le dire dans le salon ; « told », c'est dit. Absent quand tout va bien.
    referenceIssue?: 'lost' | 'told';
}

/** Alertes personnelles envoyées en MP (voir tasks/personalAlerts). */
export interface UserAlerts {
    grades: boolean; // MP à chaque nouvelle note
    absences: boolean; // MP à chaque nouvelle absence
    reminders: boolean; // MP la veille et 2 h avant chaque rendu, et une semaine avant à qui n'a pas de groupe
    agenda: boolean; // MP si un cours à venir est annulé, déplacé, ajouté ou change de salle
    digest: boolean; // MP chaque matin avec les cours du jour
    documents: boolean; // MP le soir si un support de cours a été déposé
    events: boolean; // MP le soir : événement ou actualité publiés, inscriptions bientôt closes
    quiet: boolean; // de 22 h à 7 h, seuls les rappels de rendus partent
    gradesYear?: string; // année scolaire des notes mémorisées
    gradeIdFormat?: number; // format des identifiants de notes (voir tasks/personalAlerts)
    // Empreintes (HMAC) des notes déjà signalées : aucune note n'est stockée en clair.
    knownGrades?: string[];
    absencesYear?: string; // année scolaire des absences mémorisées
    // Empreintes (HMAC) des absences déjà signalées.
    knownAbsences?: string[];
    // Rappels déjà envoyés → échéance (ms), purgés une fois l'échéance passée.
    // Chiffrés : ils diraient sinon quels projets suit chaque étudiant.
    remindedSnapshot?: EncryptedData;
    reminded?: Record<string, number>; // ancien format en clair, repris puis supprimé
    // Cours à venir lors de la dernière lecture de l'agenda, chiffrés.
    agendaSnapshot?: EncryptedData;
    digestSentOn?: string; // jour (AAAA-MM-JJ) du dernier programme du matin
    // Supports de cours déjà vus cette année, chiffrés : ils diraient sinon quelles matières il suit.
    documentsSnapshot?: EncryptedData;
    documentsCheckedOn?: string; // jour (AAAA-MM-JJ) de leur dernière lecture
    // Événements déjà vus et rappels d'inscription déjà envoyés, jusqu'à leur date. Chiffrés aussi.
    eventsSnapshot?: EncryptedData;
    eventsCheckedOn?: string; // jour (AAAA-MM-JJ) de leur dernière lecture
    newsSnapshot?: EncryptedData; // actualités déjà vues
    newsCheckedOn?: string; // jour (AAAA-MM-JJ) de leur dernière lecture
    // Vrai depuis qu'un MP n'a pu être remis (MP fermés, plus de serveur en commun) :
    // MyGes n'est plus relu qu'une fois par jour. Un MP remis le remet à faux.
    dmClosed?: boolean;
}

/** Identifiants MyGes d'un utilisateur, chiffrés. */
export interface Credentials {
    user: EncryptedData;
    pass: EncryptedData;
    // Date (ms) du premier refus de ce mot de passe par MyGes : au bout de 30 jours sans
    // connexion réussie, le compte est oublié (voir tasks/personalAlerts).
    refusedAt?: number;
    // Date (ms) du dernier essai refusé. Un essai par jour au plus, même après un
    // redémarrage : assez rare pour ne pas faire verrouiller le compte, assez pour
    // repartir seul si MyGes s'est trompé (panne qui répond 401 à tout le monde).
    // Un nouveau /login remplace l'objet, et efface donc ces trois champs.
    retriedAt?: number;
    refusedNotified?: boolean; // MP « alertes en pause » déjà envoyé
}

export interface SavedData {
    users: { [discordId: string]: Credentials };
    guilds: { [guildId: string]: GuildConfig };
    alerts: { [discordId: string]: UserAlerts };
    // Secret du lien d'abonnement d'agenda, chiffré comme les identifiants.
    feeds?: { [discordId: string]: { secret: EncryptedData } };
    crypto?: KdfParams;
}

// --- SOURCE DE VÉRITÉ UNIQUE ---
// Le fichier n'est lu qu'une fois : ensuite, tout le monde manipule le MÊME
// objet en mémoire. Deux bénéfices :
//  • plus de lecture + parse synchrones (donc bloquants) à chaque interaction ;
//  • plus de mises à jour perdues. Avant, deux flux concurrents chargeaient
//    chacun leur copie et la dernière écriture écrasait l'autre : un /login
//    pendant un cycle d'alertes projets pouvait effacer les identifiants.
let cache: SavedData | null = null;

/** Lit le fichier et prépare la clé de chiffrement. `dirty` : à réécrire aussitôt. */
function readFromDisk(): { data: SavedData; dirty: boolean } {
    // On laisse remonter une erreur de parsing (fichier corrompu) plutôt que de
    // renvoyer un objet vide qui écraserait ensuite toutes les données.
    const data = fs.existsSync(DB_FILE) ? JSON.parse(fs.readFileSync(DB_FILE, 'utf-8')) : {};
    data.users ??= {};
    data.guilds ??= {};
    data.alerts ??= {};

    let dirty = false;
    if (!data.crypto) {
        data.crypto = createKdfParams();
        dirty = true;
    }
    useKdf(data.crypto);
    if (migrateCredentials(data) > 0) dirty = true;
    return { data, dirty };
}

/**
 * Rechiffre avec la clé dérivée (scrypt) les identifiants encore à l'ancien
 * format. Une copie du fichier d'origine est conservée : seule une version
 * antérieure du bot (≤ 3.3) sait relire l'ancien format, en cas de retour arrière.
 */
function migrateCredentials(data: SavedData): number {
    const legacy = Object.entries(data.users).filter(([, c]) => isLegacy(c.user) || isLegacy(c.pass));
    if (!legacy.length) return 0;

    const backup = `${DB_FILE}.bak-avant-scrypt`;
    try {
        if (!fs.existsSync(backup)) {
            fs.copyFileSync(DB_FILE, backup);
            fs.chmodSync(backup, 0o600);
        }
    } catch (e) {
        // Sans sauvegarde, on ne touche à rien : l'ancien format reste lisible.
        logError('STORE', `Sauvegarde ${backup} impossible, migration du chiffrement reportée :`, e);
        return 0;
    }

    let migrated = 0;
    for (const [userId, creds] of legacy) {
        try {
            const user = decrypt(creds.user);
            const pass = decrypt(creds.pass);
            const next = { user: encrypt(user), pass: encrypt(pass) };
            // Vérification avant de remplacer : on ne perd jamais un identifiant.
            if (decrypt(next.user) !== user || decrypt(next.pass) !== pass) throw new Error('relecture incohérente');
            data.users[userId] = next;
            migrated++;
        } catch (e) {
            logError('STORE', `Identifiants de ${userId} laissés à l'ancien format (illisibles avec la clé actuelle) :`, e);
        }
    }
    log('STORE', `Chiffrement renforcé (scrypt) : ${migrated}/${legacy.length} compte(s) migré(s). Copie d'origine : ${backup}`);
    return migrated;
}

/**
 * Renvoie l'état partagé. L'objet est mutable : le modifier puis appeler
 * `saveData()` suffit à persister. Ne jamais en conserver une copie figée.
 */
export function loadData(): SavedData {
    if (!cache) {
        const { data, dirty } = readFromDisk();
        cache = data;
        if (dirty) saveData(data);
    }
    return cache;
}

/**
 * Préférences d'alertes d'un utilisateur (créées au besoin : tout est activé
 * par défaut). L'objet fait partie de `data` : le modifier puis saveData suffit.
 */
export function getUserAlerts(data: SavedData, userId: string): UserAlerts {
    const alerts = (data.alerts[userId] ??= { grades: true, absences: true, reminders: true, agenda: true, digest: false, documents: true, events: true, quiet: false });
    // Préférences apparues après coup : valeurs par défaut pour les comptes existants.
    alerts.absences ??= true;
    alerts.agenda ??= true;
    alerts.digest ??= false; // programme du matin : uniquement sur demande
    alerts.documents ??= true;
    alerts.events ??= true;
    alerts.quiet ??= false; // silence la nuit : uniquement sur demande
    return alerts;
}

/**
 * Retire de `data` tout ce qui concerne un utilisateur, y compris son rôle de compte de
 * référence. Renvoie le nombre de serveurs dont il était la référence.
 */
export function eraseUser(data: SavedData, userId: string): number {
    delete data.users[userId];
    delete data.alerts[userId];
    delete data.feeds?.[userId];
    let removedRefs = 0;
    for (const cfg of Object.values(data.guilds)) {
        if (cfg.referenceUserId === userId) {
            delete cfg.referenceUserId;
            // Sans un mot, le serveur croirait ses annonces de projets toujours actives.
            if (cfg.announcementChannelId) cfg.referenceIssue ??= 'lost';
            removedRefs++;
        }
    }
    return removedRefs;
}

/**
 * Oublie ce que les alertes ont déjà vu (notes, rappels, agenda, supports, événements, actualités) en gardant les
 * préférences : au passage suivant, tout est réamorcé sans MP.
 */
export function resetAlertHistory(alerts: UserAlerts) {
    delete alerts.gradesYear;
    delete alerts.gradeIdFormat;
    delete alerts.knownGrades;
    delete alerts.absencesYear;
    delete alerts.knownAbsences;
    delete alerts.reminded;
    delete alerts.remindedSnapshot;
    delete alerts.agendaSnapshot;
    delete alerts.digestSentOn;
    delete alerts.documentsSnapshot;
    delete alerts.documentsCheckedOn;
    delete alerts.eventsSnapshot;
    delete alerts.eventsCheckedOn;
    delete alerts.newsSnapshot;
    delete alerts.newsCheckedOn;
}

/**
 * Récupère (en la créant au besoin) la configuration d'un serveur.
 * L'objet renvoyé fait partie de `data` : le modifier puis appeler saveData suffit.
 */
export function getGuildConfig(data: SavedData, guildId: string): GuildConfig {
    if (!data.guilds[guildId]) data.guilds[guildId] = { knownProjectIds: [] };
    const cfg = data.guilds[guildId];
    if (!Array.isArray(cfg.knownProjectIds)) cfg.knownProjectIds = [];
    cfg.projectsSeeded ??= cfg.knownProjectIds.length > 0; // ancienne configuration
    return cfg;
}

/**
 * Persiste l'état partagé. L'argument est optionnel (et ignoré s'il s'agit déjà
 * du cache) : il n'est là que pour rester compatible avec les appels existants.
 */
export function saveData(data: SavedData = loadData()) {
    // Un appelant qui aurait construit son propre objet remplace l'état courant.
    if (data !== cache) cache = data;

    try {
        writePrivate(DB_FILE, JSON.stringify(data, null, 2));
    } catch (e) {
        logError('STORE', `Échec d'écriture de ${DB_FILE} (permissions ? disque plein ?) :`, e);
    }
}

// --- SESSIONS MYGES ---
// Token MyGes en mémoire vive, indexé par ID Discord. Une session n'est plus
// rouverte pour tout le monde au démarrage : elle est rétablie à la demande,
// au premier usage, à partir des identifiants chiffrés. Avantages :
//  • le bot est pleinement utilisable dès son démarrage ;
//  • une panne de MyGes au moment d'un redémarrage ne laisse plus les
//    utilisateurs « déconnectés » jusqu'au redémarrage suivant.
const sessions = new Map<string, GesAuthenticationToken>();
const restoring = new Map<string, Promise<GesAuthenticationToken | null>>();

// Dernier échec de reconnexion par utilisateur.
const failures = new Map<string, { at: number; badCredentials: boolean }>();
// MyGes en panne : on ne le relance pas à chaque commande.
const RETRY_AFTER_FAILURE_MS = 60_000;
// Mot de passe refusé : un nouvel essai par jour au plus (voir Credentials.retriedAt).
const RETRY_AFTER_REFUSAL_MS = 24 * 60 * 60 * 1000;

/** Retire aux autres comptes de la machine tout accès à ces fichiers (au démarrage). */
export function tightenPermissions(files: string[]) {
    for (const file of files) {
        try {
            if ((fs.statSync(file).mode & 0o077) === 0) continue;
            fs.chmodSync(file, 0o600);
            log('STORE', `Droits de ${file} resserrés (600).`);
        } catch (e: any) {
            if (e?.code !== 'ENOENT') logError('STORE', `Droits de ${file} à vérifier :`, e);
        }
    }
}

/** L'utilisateur a des identifiants enregistrés (qu'il ait une session ouverte ou non). */
export function hasAccount(userId: string): boolean {
    return !!loadData().users[userId];
}

/** « refused » : le compte existe, mais MyGes refuse son mot de passe. Il ne lit donc plus rien. */
export function accountState(userId: string): 'ok' | 'refused' | 'absent' {
    const creds = loadData().users[userId];
    if (!creds) return 'absent';
    return creds.refusedAt ? 'refused' : 'ok';
}

export function sessionCount(): number {
    return sessions.size;
}

/** Cause du dernier échec de reconnexion, pour un message d'erreur précis. */
export function loginFailure(userId: string): 'bad-credentials' | 'unavailable' | null {
    if (loadData().users[userId]?.refusedAt) return 'bad-credentials';
    const f = failures.get(userId);
    if (!f) return null;
    return f.badCredentials ? 'bad-credentials' : 'unavailable';
}

/** Ouvre une session après un /login réussi (efface tout échec antérieur). */
export function openSession(userId: string, token: GesAuthenticationToken) {
    failures.delete(userId);
    sessions.set(userId, makeSession(userId, token));
}

export function closeSession(userId: string) {
    sessions.delete(userId);
    failures.delete(userId);
}

/**
 * Identifiants refusés : on n'insiste pas, des essais répétés avec un mot de passe
 * périmé risqueraient de faire verrouiller le compte MyGes. Un essai par jour au plus,
 * retenu sur disque (voir Credentials.retriedAt). Après une panne, on attend un peu.
 */
function loginBlocked(userId: string): boolean {
    const retriedAt = loadData().users[userId]?.retriedAt;
    if (retriedAt && Date.now() - retriedAt < RETRY_AFTER_REFUSAL_MS) return true;
    const failure = failures.get(userId);
    return !!failure && !failure.badCredentials && Date.now() - failure.at < RETRY_AFTER_FAILURE_MS;
}

/** Retient sur disque que MyGes refuse ces identifiants (voir Credentials.refusedAt). */
function markRefused(creds: Credentials) {
    creds.refusedAt ??= Date.now();
    creds.retriedAt = Date.now();
    saveData();
}

/** Connexion réussie avec ces identifiants : un refus passé était une erreur de MyGes. */
function clearRefusal(creds: Credentials) {
    if (!creds.refusedAt && !creds.retriedAt && !creds.refusedNotified) return;
    delete creds.refusedAt;
    delete creds.retriedAt;
    delete creds.refusedNotified;
    saveData();
}

/**
 * Session MyGes de l'utilisateur, rétablie si besoin à partir des identifiants
 * enregistrés. null s'il n'a pas de compte ou si la reconnexion échoue.
 */
export async function getSession(userId: string): Promise<GesAuthenticationToken | null> {
    const active = sessions.get(userId);
    if (active) return active;

    const creds = loadData().users[userId];
    if (!creds) return null;

    if (loginBlocked(userId)) return null;

    // Plusieurs commandes simultanées ne déclenchent qu'une seule connexion.
    let pending = restoring.get(userId);
    if (!pending) {
        pending = restore(userId, creds).finally(() => restoring.delete(userId));
        restoring.set(userId, pending);
    }
    return pending;
}

async function restore(userId: string, creds: Credentials): Promise<GesAuthenticationToken | null> {
    try {
        const token = await GesAPI.login(decrypt(creds.user), decrypt(creds.pass));
        // Entre-temps, l'utilisateur a pu se déconnecter ou se reconnecter avec
        // d'autres identifiants : on ne réinstalle pas une session périmée.
        if (loadData().users[userId] !== creds) return sessions.get(userId) ?? null;
        failures.delete(userId);
        clearRefusal(creds);
        const session = makeSession(userId, token);
        sessions.set(userId, session);
        log('AUTH', `Session MyGes rétablie pour ${userId}.`);
        return session;
    } catch (e) {
        const badCredentials = e instanceof BadCredentialsError;
        failures.set(userId, { at: Date.now(), badCredentials });
        if (badCredentials) {
            // Sauf si un /logout ou un /login a remplacé ces identifiants entre-temps.
            if (loadData().users[userId] === creds) markRefused(creds);
            logError('AUTH', `Reconnexion de ${userId} : identifiants refusés par MyGes (refaire /login).`);
        } else {
            logError('AUTH', `Reconnexion de ${userId} impossible :`, e);
        }
        return null;
    }
}

// Session auto-rafraîchissante : BaseService appelle __refresh en cas de 401 ou
// d'expiration imminente du token, pour se reconnecter de façon transparente.
function makeSession(userId: string, token: GesAuthenticationToken): GesAuthenticationToken {
    let refreshing: Promise<GesAuthenticationToken | null> | null = null;
    return {
        token_type: token.token_type,
        access_token: token.access_token,
        expires_at: token.expires_at,
        // Plusieurs requêtes peuvent constater l'expiration en même temps : une
        // seule reconnexion, partagée par toutes.
        __refresh: () => {
            refreshing ??= refreshToken(userId).finally(() => {
                refreshing = null;
            });
            return refreshing;
        },
    };
}

async function refreshToken(userId: string): Promise<GesAuthenticationToken | null> {
    const creds = loadData().users[userId];
    if (!creds) {
        sessions.delete(userId);
        return null;
    }
    // Un cycle garde le même jeton pour toutes ses lectures : sans ce contrôle, chacune
    // retenterait une connexion, et un mot de passe périmé serait essayé en rafale.
    if (loginBlocked(userId)) return null;
    try {
        const fresh = await GesAPI.login(decrypt(creds.user), decrypt(creds.pass));
        failures.delete(userId);
        if (loadData().users[userId] === creds) clearRefusal(creds);
        log('AUTH', `Token rafraîchi pour ${userId}.`);
        return fresh;
    } catch (e) {
        // /login ou /logout entre-temps : cet échec ne concerne plus le compte actuel.
        if (loadData().users[userId] !== creds) return null;
        const badCredentials = e instanceof BadCredentialsError;
        failures.set(userId, { at: Date.now(), badCredentials });
        if (badCredentials) {
            // Mot de passe changé côté MyGes : la session n'est plus récupérable.
            sessions.delete(userId);
            markRefused(creds);
            logError('AUTH', `Rafraîchissement pour ${userId} : identifiants refusés par MyGes (refaire /login).`);
        } else {
            logError('AUTH', `Échec du rafraîchissement de token pour ${userId} :`, e);
        }
        return null;
    }
}
