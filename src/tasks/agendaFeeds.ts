// Abonnements d'agenda. Pour chaque abonné, le bot prépare ses 12 prochaines semaines de
// cours et ses rendus, chiffrés avec le secret de son lien (voir utils/feedSeal). Le secret, lui, est
// gardé chiffré avec la clé du bot, comme les identifiants. Le panel sert le fichier
// sans jamais avoir cette clé. Seul le bot peut renouveler le token MyGes : c'est donc
// lui qui tient l'abonnement à jour.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { FEEDS_DIR } from '../config';
import { getAssignments, getCurrentYearFor, getTimetable } from '../core/mygesData';
import { getSession, loadData, saveData } from '../core/store';
import { decrypt, encrypt } from '../crypto';
import { addDays, getMonday } from '../utils/datePicker';
import { Deadline, upcomingDeadlines } from '../utils/deadlines';
import { feedId, newFeedSecret, sealFeed } from '../utils/feedSeal';
import { buildIcs, ICS_WEEKS } from '../utils/ics';
import { logError } from '../utils/logger';
import { writePrivate } from '../utils/privateFile';
import type { GesAuthenticationToken } from '../myges/types/auth';

export const FEED_INTERVAL = 30 * 60_000;
const PAUSE_BETWEEN_USERS_MS = 2_000;
// Les rendus bougent peu : relus un passage sur deux (un peu moins d'une heure, pour qu'un
// passage légèrement en avance ne les reporte pas au suivant).
const DEADLINES_REFRESH_MS = 55 * 60_000;

interface DeadlinesRead { at: number; deadlines: Deadline[] }
// Derniers rendus lus de chaque abonné, en mémoire seulement.
const lastDeadlines = new Map<string, DeadlinesRead>();

const fileOf = (secret: string) => path.join(FEEDS_DIR, `${feedId(secret)}.json`);
// Le ménage ne touche qu'aux fichiers qui portent ce nom : un PANEL_FEEDS_DIR mal réglé (la
// racine du projet, le dossier des tickets) effacerait sinon le .env et les identifiants.
const FEED_FILE = /^[0-9a-f]{64}\.json(\.tmp)?$/;

/** Secret du lien de cet utilisateur, s'il en a un. */
export function feedSecret(userId: string): string | null {
    const entry = loadData().feeds?.[userId];
    if (!entry) return null;
    try {
        return decrypt(entry.secret);
    } catch {
        return null;
    }
}

/** Supprime l'abonnement et son fichier : le lien cesse aussitôt de fonctionner. Vrai s'il existait. */
export function removeFeed(userId: string): boolean {
    lastDeadlines.delete(userId);
    const data = loadData();
    if (!data.feeds?.[userId]) return false;
    const secret = feedSecret(userId);
    if (secret) fs.rmSync(fileOf(secret), { force: true });
    delete data.feeds[userId];
    saveData(data);
    return true;
}

/** Nouveau lien ; l'ancien, s'il y en avait un, cesse de fonctionner. */
export function createFeed(userId: string): string {
    removeFeed(userId);
    const secret = newFeedSecret();
    const data = loadData();
    (data.feeds ??= {})[userId] = { secret: encrypt(secret) };
    saveData(data);
    return secret;
}

/**
 * Rendus de l'abonné, depuis `since`. Leur lecture peut échouer sans priver le calendrier
 * des cours : les derniers rendus lus y restent, au lieu de disparaître le temps d'une panne.
 */
async function readDeadlines(userId: string, token: GesAuthenticationToken, since: number): Promise<DeadlinesRead> {
    const last = lastDeadlines.get(userId);
    if (last && Date.now() - last.at < DEADLINES_REFRESH_MS) return last;
    try {
        const projects = await getAssignments(userId, token, await getCurrentYearFor(userId, token));
        return { at: Date.now(), deadlines: upcomingDeadlines(projects, since) };
    } catch (e) {
        logError('AGENDA', `${userId} : rendus non relus pour l'abonnement :`, e);
        return last ?? { at: 0, deadlines: [] };
    }
}

/** Écrit les 12 prochaines semaines et les rendus, chiffrés. Écriture atomique, lisible par le seul compte du bot. */
export async function refreshFeed(userId: string, secret: string, token: GesAuthenticationToken) {
    const monday = getMonday(new Date());
    const end = addDays(monday, ICS_WEEKS * 7 - 1);
    end.setHours(23, 59, 59);
    // Depuis lundi, comme les cours : un rendu passé hier ne s'efface pas aussitôt du calendrier.
    const [courses, read] = await Promise.all([getTimetable(userId, token, monday, end), readDeadlines(userId, token, monday.getTime())]);
    // Pendant la lecture, le lien a pu être supprimé ou remplacé (/logout, nouveau lien) :
    // ne pas recréer son fichier. Vérification et écriture sont synchrones, sans attente
    // entre elles : rien ne peut s'intercaler.
    if (feedSecret(userId) !== secret) return;
    lastDeadlines.set(userId, read);
    fs.mkdirSync(FEEDS_DIR, { recursive: true, mode: 0o700 });
    writePrivate(fileOf(secret), JSON.stringify(sealFeed(secret, buildIcs(courses, new Date(), read.deadlines))));
}

let running = false;

/** Met à jour tous les abonnements, puis retire les fichiers qui ne servent plus. */
export async function runFeedRefresh() {
    if (running) return;
    running = true;
    try {
        let pause = false;
        for (const userId of Object.keys(loadData().feeds ?? {})) {
            const secret = feedSecret(userId);
            if (!secret) continue;
            if (pause) await new Promise((resolve) => setTimeout(resolve, PAUSE_BETWEEN_USERS_MS));
            pause = true;
            // Pas de session (MyGes en panne, mot de passe changé) : le dernier fichier reste servi.
            const token = await getSession(userId);
            if (!token) continue;
            try {
                await refreshFeed(userId, secret, token);
            } catch (e) {
                logError('AGENDA', `${userId} : abonnement non mis à jour :`, e);
            }
        }
        // Liste relue maintenant, pas au début du passage : un lien créé entre-temps garde son fichier.
        const valid = new Set(Object.keys(loadData().feeds ?? {})
            .map(feedSecret)
            .filter((secret): secret is string => secret !== null)
            .map((secret) => `${feedId(secret)}.json`));
        for (const name of fs.existsSync(FEEDS_DIR) ? fs.readdirSync(FEEDS_DIR) : []) {
            if (FEED_FILE.test(name) && !valid.has(name)) fs.rmSync(path.join(FEEDS_DIR, name), { force: true });
        }
    } catch (e) {
        logError('AGENDA', 'Mise à jour des abonnements en échec :', e);
    } finally {
        running = false;
    }
}
