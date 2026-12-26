// MP aux propriétaires du bot (OWNER_IDS) quand il va mal : redémarrage après un plantage,
// MyGES illisible pour tout le monde, copie de secours impossible. Sans cela, tout ne se
// voit que dans les journaux. Aucun identifiant ni donnée d'étudiant dans ces messages.
import * as fs from 'node:fs';
import { Client, EmbedBuilder } from 'discord.js';
import { DB_FILE, OWNER_IDS } from '../config';
import { outageSince } from '../myges/health';
import { sendDM } from '../utils/dm';
import { logError } from '../utils/logger';
import { writePrivate } from '../utils/privateFile';

const HOUR = 60 * 60 * 1000;
export const HEALTH_CHECK_INTERVAL = HOUR;
// Un bot qui plante en boucle ne doit pas envoyer un MP par minute.
const CRASH_PAUSE_MS = 6 * HOUR;
const OUTAGE_MS = 3 * HOUR;
const BACKUP_PAUSE_MS = 24 * HOUR;
// Un MP cite les derniers redémarrages ; les plus anciens restent dans les journaux.
const MAX_CRASHES = 10;

// À part de saved_data.json : on y écrit pendant un plantage, quand l'état du bot n'est
// plus sûr. Ce moment ne doit pas risquer les identifiants.
const STATE_FILE = `${DB_FILE}.etat`;

interface RunState {
    running: boolean; // vrai du démarrage à un arrêt voulu
    reason?: string; // cause de l'arrêt, si le bot a pu la noter
    crashes: { at: number; reason: string }[]; // plantages pas encore signalés, à l'heure du redémarrage
    warnedAt: number;
}

let state: RunState = { running: false, crashes: [], warnedAt: 0 };
let warnedOutage = 0;
let backupWarnedAt = 0;

function readState(): RunState {
    try {
        const saved = JSON.parse(fs.readFileSync(STATE_FILE, 'utf-8'));
        return {
            running: saved.running === true,
            reason: typeof saved.reason === 'string' ? saved.reason : undefined,
            crashes: Array.isArray(saved.crashes) ? saved.crashes : [],
            warnedAt: Number(saved.warnedAt) || 0,
        };
    } catch {
        return { running: false, crashes: [], warnedAt: 0 }; // premier démarrage, ou fichier abîmé
    }
}

function saveState() {
    try {
        writePrivate(STATE_FILE, JSON.stringify(state));
    } catch (e) {
        logError('SANTÉ', `Écriture de ${STATE_FILE} impossible :`, e);
    }
}

/** À la connexion à Discord. Le démarrage précédent n'a pas fini par un arrêt voulu : c'était un plantage. */
export function markStarted() {
    if (!OWNER_IDS.size) return;
    const previous = readState();
    const crash = { at: Date.now(), reason: previous.reason ?? 'Arrêt brutal, sans message (mémoire épuisée, processus tué ou machine coupée)' };
    state = {
        running: true,
        crashes: previous.running ? [...previous.crashes, crash].slice(-MAX_CRASHES) : previous.crashes,
        warnedAt: previous.warnedAt,
    };
    saveState();
}

/** À l'arrêt. `code` : 0 pour un arrêt voulu. */
export function markStopped(reason: string, code: number) {
    if (!state.running) return; // jamais connecté à Discord, ou aucun propriétaire
    state = code === 0 ? { ...state, running: false } : { ...state, reason };
    saveState();
}

/** Vrai si le MP est remis, ou s'il ne pourra jamais l'être : inutile alors d'insister. */
async function tellOwners(client: Client, title: string, description: string): Promise<boolean> {
    const embed = new EmbedBuilder().setTitle(title).setDescription(description).setColor(0xe74c3c)
        .setFooter({ text: 'Envoyé aux propriétaires du bot (OWNER_IDS)' });
    let settled = false;
    for (const id of OWNER_IDS) settled = (await sendDM(client, id, { embeds: [embed] })) !== 'transient' || settled;
    return settled;
}

const at = (ms: number, style = 'f') => `<t:${Math.floor(ms / 1000)}:${style}>`;

async function warnCrashes(client: Client) {
    const { crashes, warnedAt } = state;
    if (!crashes.length || Date.now() - warnedAt < CRASH_PAUSE_MS) return;
    // Noté avant l'envoi : s'il plante de nouveau pendant ce temps, le MP ne part pas deux fois.
    state = { ...state, crashes: [], warnedAt: Date.now() };
    saveState();
    const sent = await tellOwners(client,
        crashes.length > 1 ? `💥 Le bot a planté ${crashes.length} fois` : '💥 Le bot a planté, puis redémarré',
        `${crashes.map((c) => `• Redémarré le ${at(c.at)} : ${c.reason}.`).join('\n')}\n\n`
        + 'La cause est dans les journaux, juste avant cette heure : dossier `logs`, fichier du jour (ou `journalctl -u botmyges` sous systemd).');
    if (sent) return;
    state = { ...state, crashes: [...crashes, ...state.crashes], warnedAt };
    saveState();
}

async function warnOutage(client: Client) {
    const since = outageSince(OUTAGE_MS);
    if (!since || since === warnedOutage) return; // un seul MP par panne
    const sent = await tellOwners(client, '🔌 MyGES est illisible',
        `Aucune lecture n'a réussi depuis ${at(since)} (${at(since, 'R')}), pour aucun compte. Les alertes attendent et repartiront seules.\n\n`
        + 'Si le site de MyGES marche dans ton navigateur, l\'adresse du serveur est peut-être bloquée : cherche les lignes `[MYGES]` des journaux.');
    if (sent) warnedOutage = since;
}

async function warnBackup(client: Client) {
    if (Date.now() - backupWarnedAt < BACKUP_PAUSE_MS) return;
    const sent = await tellOwners(client, '💾 Copie de secours impossible',
        'La copie du jour de `saved_data.json` n\'a pas pu être faite. Vérifie la place libre sur le disque et les droits du dossier : le bot réessaie toutes les heures.\n\n'
        + 'L\'erreur est dans les journaux, à la ligne « Copie de secours impossible ».');
    if (sent) backupWarnedAt = Date.now();
}

/** Point d'entrée, au démarrage puis toutes les heures. `backedUp` : résultat de backupData(). */
export async function runHealthCheck(client: Client, backedUp: boolean) {
    if (!OWNER_IDS.size) return;
    try {
        await warnCrashes(client);
        await warnOutage(client);
        if (!backedUp) await warnBackup(client);
    } catch (e) {
        logError('SANTÉ', 'Vérification impossible :', e);
    }
}
