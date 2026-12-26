// --- ALERTES PERSONNELLES EN MP ---
// Pour chaque utilisateur connecté (réglable via /alertes) :
//  • un MP dès qu'une nouvelle note apparaît sur MyGes ;
//  • un MP dès qu'une nouvelle absence y est enregistrée ;
//  • un MP la veille (24 h avant) et 2 h avant chaque échéance de projet ou de TP, et
//    une semaine avant à qui n'a pas encore choisi son groupe ;
//  • un MP une semaine avant les examens, puis la veille de chacun ;
//  • un MP quand un cours de la semaine à venir est annulé, déplacé, ajouté ou
//    change de salle ;
//  • un MP le soir quand un support de cours a été déposé dans une de ses matières ;
//  • un MP le soir quand l'école publie un événement ou une actualité, ou clôt bientôt des inscriptions ;
//  • sur demande, un MP chaque matin avec les cours du jour.
// Sur demande aussi, plus rien de 22 h à 7 h, sauf les rappels de rendus.
import { ActionRowBuilder, ButtonBuilder, Client, EmbedBuilder, MessageCreateOptions } from 'discord.js';
import { forgetAccount } from '../commands/logout';
import { hubButton } from '../core/hub';
import { panelPublicUrl } from '../config';
import { getAbsences, getAssignments, getCourseFiles, getCourses, getCurrentYearFor, getEvents, getGrades, getNews, getTimetable, getUid } from '../core/mygesData';
import { getSession, getUserAlerts, loadData, loginFailure, saveData, SavedData, UserAlerts } from '../core/store';
import { decrypt, encrypt, EncryptedData, fingerprint } from '../crypto';
import { MyGesError } from '../myges/errors';
import { addDays, dayKey } from '../utils/datePicker';
import { DmResult, sendDM } from '../utils/dm';
import { courseSources, toDocuments } from '../utils/documents';
import { Deadline, upcomingDeadlines } from '../utils/deadlines';
import { courseName, coursePlace, discordDeadline, getCourseIcon, groupChoiceOpen, hasDeadlineTime, isExam, newsText, ownGroup, snippet } from '../utils/format';
import { generalAverage, provisionalAverage, toSubject } from '../utils/grades';
import { log, logError } from '../utils/logger';
import { md } from '../utils/markdown';
import type { GesAuthenticationToken } from '../myges/types/auth';

// Cycle court pour tenir l'heure des rappels « 2 h avant » ; notes, absences, projets
// et agenda ne sont pour autant relus auprès de MyGes qu'une fois par heure et par personne.
export const PERSONAL_CHECK_INTERVAL = 15 * 60 * 1000;
const REFRESH_MS = 60 * 60 * 1000;
// MP fermés : rien ne peut être remis, MyGes n'est donc relu qu'une fois par jour,
// jusqu'à ce qu'un MP passe de nouveau (alerte, ou « Tester les MP » dans /alertes).
const CLOSED_DM_REFRESH_MS = 24 * 60 * 60 * 1000;
// Mot de passe refusé depuis ce délai sans connexion réussie ni nouveau /login : le
// compte est oublié, comme après un /logout. Ses identifiants ne servent plus à rien.
const REFUSED_FORGET_MS = 30 * 24 * 60 * 60 * 1000;
// Pause entre deux utilisateurs interrogeant MyGes : on reste discret.
const PAUSE_BETWEEN_USERS_MS = 2_000;

const HOUR = 60 * 60 * 1000;
export const REMINDER_THRESHOLDS = [
    { ms: 24 * HOUR, title: '📅 Rendu demain', color: 0xe67e22 },
    { ms: 2 * HOUR, title: '⏰ Rendu dans 2 h !', color: 0xe74c3c },
];

// Sans groupe : prévenu une semaine avant, quand il reste le temps d'en trouver un.
const GROUP_NOTICE_MS = 7 * 24 * HOUR;
// Un rendu à 23 h 59 ferait partir ce rappel, qui n'a rien d'urgent, en pleine nuit.
// Vaut aussi pour les rappels d'examen.
const DAYTIME_HOUR = 9;
// Les examens se suivent : le rappel d'une semaine avant donne aussi ceux de la semaine d'après.
const EXAM_WINDOW_DAYS = 14;

const FOOTER = { text: 'Désactiver ces MP : /alertes' };

// Dernières lectures MyGes, en mémoire (un redémarrage relit simplement tout).
// Rattachées à l'objet d'identifiants de l'utilisateur : un /logout ou un
// nouveau /login le remplace, on repart donc de zéro (pas de rappels tirés des
// projets d'un autre compte) et l'ancienne entrée est libérée d'elle-même.
interface Memo {
    gradesAt: number;
    absencesAt: number;
    agendaAt: number;
    // Les échéances seules : les projets bruts pèsent des centaines de Ko par étudiant.
    projects?: { at: number; deadlines: Deadline[] };
}
const memos = new WeakMap<object, Memo>();

/** Lecture mémorisée chiffrée, ou null si elle manque ou ne se lit plus : on repart alors de zéro, sans alerter. */
function unseal<T>(sealed: EncryptedData | undefined): T | null {
    if (!sealed) return null;
    try {
        return JSON.parse(decrypt(sealed));
    } catch {
        return null;
    }
}

/** Ce dont chaque vérification a besoin pour un utilisateur. */
interface UserCheck {
    client: Client;
    userId: string;
    alerts: UserAlerts;
    memo: Memo;
    /**
     * Faux si l'utilisateur s'est déconnecté ou reconnecté (peut-être à un autre
     * compte MyGes) pendant un appel : ce qui vient d'être lu ne le concerne
     * plus et ne doit rien modifier.
     */
    current: () => boolean;
}

/**
 * Envoie un MP d'alerte et retient si les MP de l'utilisateur sont fermés. Après un
 * envoi, l'appelant renvoie toujours « changé », pour que `alerts` soit enregistré.
 * L'état est mis à jour avant l'envoi (rien ne doit le modifier pendant l'attente de
 * Discord) : sur `transient`, à l'appelant de le remettre comme avant, s'il n'a pas
 * bougé entre-temps, pour que l'alerte reparte au passage suivant.
 */
async function notify({ client, userId, alerts, current }: UserCheck, payload: MessageCreateOptions): Promise<DmResult> {
    const result = await sendDM(client, userId, payload);
    if (current() && result === 'closed') alerts.dmClosed = true;
    if (current() && result === 'sent') delete alerts.dmClosed;
    return result;
}

/** Bouton qui ouvre la commande sous le MP (routé comme ceux du tableau de bord). */
const openButton = (command: string) => [new ActionRowBuilder<ButtonBuilder>().addComponents(hubButton(command))];
/** Sans adresse publique, le bouton du panel ne mènerait qu'à un refus. */
const panelButton = () => (panelPublicUrl() ? openButton('panel') : []);

// ---------------------------------------------------------------- Notes

// Format des identifiants de notes. En changer rend méconnaissables toutes les
// empreintes déjà mémorisées : elles sont alors réamorcées sans MP.
// 1 : position dans la liste. 2 : rang parmi les notes de même valeur.
// 3 : empreinte propre à chaque compte (deux camarades ayant la même note ne se
// reconnaissent pas en comparant leurs empreintes dans une sauvegarde).
const GRADE_ID_FORMAT = 3;

export interface GradeEvent {
    id: string; // identifiant stable de la note (jamais stocké en clair)
    course: string;
    trimester: string;
    kind: 'cc' | 'exam' | 'average';
    value: number;
}

/** Toutes les notes visibles, sous forme d'évènements comparables d'un cycle à l'autre. */
export function gradeEvents(raw: any[]): GradeEvent[] {
    const events: GradeEvent[] = [];
    for (const r of raw) {
        const s = toSubject(r);
        const trimester = String(r?.trimester_name ?? '');
        const base = `${trimester}|${s.name}`;
        // Une note se reconnaît à sa valeur et à son rang parmi les notes égales,
        // pas à sa position : une note retirée ou insérée en milieu de liste ne
        // fait plus passer toutes les suivantes pour des nouvelles.
        const rank = new Map<number, number>();
        for (const value of s.notes) {
            const n = (rank.get(value) ?? 0) + 1;
            rank.set(value, n);
            events.push({ id: `${base}|cc|${value}|${n}`, course: s.name, trimester, kind: 'cc', value });
        }
        // 0 en examen ou en moyenne signifie le plus souvent « pas encore noté ».
        if (s.exam) events.push({ id: `${base}|exam|${s.exam}`, course: s.name, trimester, kind: 'exam', value: s.exam });
        if (s.average) events.push({ id: `${base}|average|${s.average}`, course: s.name, trimester, kind: 'average', value: s.average });
    }
    return events;
}

const fmtGrade = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/0$/, '')).replace('.', ',');
const KIND_LABEL = { cc: 'Note', exam: 'Examen', average: 'Moyenne de la matière' } as const;

/** Moyenne générale de chaque période où une note vient de tomber : la même que celle du panel. */
function periodAverages(events: GradeEvent[], raw: any[]): string {
    return [...new Set(events.map((e) => e.trimester))].map((period) => {
        const subjects = raw.filter((r) => String(r?.trimester_name ?? '') === period).map(toSubject);
        const final = generalAverage(subjects);
        const value = final ?? provisionalAverage(subjects);
        if (value === null) return '';
        return `📊 Moyenne générale${period ? ` · ${md(period)}` : ''} : **${fmtGrade(value)}**/20${final === null ? ' (provisoire)' : ''}`;
    }).filter(Boolean).join('\n').slice(0, 1024);
}

/** Moyenne de la matière, si ces notes ne la donnent pas déjà ; vide avec une seule note, qu'elle répéterait. */
function subjectAverage(events: GradeEvent[], raw: any[]): string {
    if (events.some((e) => e.kind === 'average')) return '';
    const { course, trimester } = events[0];
    const subject = raw.filter((r) => String(r?.trimester_name ?? '') === trimester).map(toSubject).find((s) => s.name === course);
    if (!subject || subject.notes.length + (subject.exam ? 1 : 0) < 2) return '';
    if (subject.average !== null) return `\nMoyenne de la matière : **${fmtGrade(subject.average)}**/20`;
    return subject.ccAverage === null ? '' : `\nMoyenne provisoire de la matière : **${fmtGrade(subject.ccAverage)}**/20 (contrôle continu)`;
}

function gradesEmbed(events: GradeEvent[], raw: any[]): EmbedBuilder {
    const byCourse = new Map<string, GradeEvent[]>();
    for (const e of events) {
        const key = `${e.course}|${e.trimester}`;
        byCourse.set(key, [...(byCourse.get(key) ?? []), e]);
    }
    const embed = new EmbedBuilder()
        .setTitle(events.length > 1 ? `📝 ${events.length} nouvelles notes !` : '📝 Nouvelle note !')
        .setColor(0x23a55a)
        .setFooter({ text: `Détail avec /notes · ${FOOTER.text}` })
        .setTimestamp();
    const averages = periodAverages(events, raw);
    if (averages) embed.setDescription(averages);
    for (const list of [...byCourse.values()].slice(0, 25)) {
        const { course, trimester } = list[0];
        embed.addFields({
            name: `📘 ${course}${trimester ? ` · ${trimester}` : ''}`.slice(0, 256),
            value: (list.map((e) => `• ${KIND_LABEL[e.kind]} : **${fmtGrade(e.value)}**/20`).join('\n') + subjectAverage(list, raw)).slice(0, 1024),
        });
    }
    return embed;
}

/** Compare les notes à celles déjà vues ; envoie un MP s'il y en a de nouvelles. Vrai si l'état a changé. */
async function checkGrades(check: UserCheck, token: GesAuthenticationToken): Promise<boolean> {
    const { userId, alerts, current } = check;
    // L'année en cours selon MyGes : à la rentrée, l'année précédente reste suivie tant
    // que la nouvelle n'est pas ouverte, rattrapages compris. Le changement d'année, lui,
    // est mémorisé sans MP (voir plus bas).
    const year = await getCurrentYearFor(userId, token);
    const raw = await getGrades(userId, token, year);
    if (!Array.isArray(raw) || !current()) return false;
    const keyed = gradeEvents(raw).map((event) => ({ event, key: fingerprint(`${userId}|${event.id}`) }));

    // Premier passage, nouvelle année scolaire ou nouveau format d'identifiants :
    // on mémorise sans alerter, sinon tout l'historique arriverait d'un coup.
    if (alerts.gradesYear !== year || !alerts.knownGrades || alerts.gradeIdFormat !== GRADE_ID_FORMAT) {
        alerts.gradesYear = year;
        alerts.gradeIdFormat = GRADE_ID_FORMAT;
        alerts.knownGrades = keyed.map((k) => k.key);
        return true;
    }

    const known = new Set(alerts.knownGrades);
    const fresh = keyed.filter((k) => !known.has(k.key));
    if (!fresh.length) return false;

    // On ajoute sans jamais retirer : une note qui disparaît un instant (aléa
    // de l'API) puis réapparaît n'est pas annoncée une seconde fois.
    const previous = alerts.knownGrades;
    const marked = (alerts.knownGrades = [...known, ...new Set(fresh.map((k) => k.key))]);
    const result = await notify(check, { embeds: [gradesEmbed(fresh.map((k) => k.event), raw)], components: openButton('notes') });
    if (result === 'sent') log('ALERTES', `${userId} : ${fresh.length} nouvelle(s) note(s) signalée(s) en MP.`);
    // Panne de Discord : ces notes repartiront à la prochaine lecture, sauf si /alertes
    // ou un nouveau /login a touché à la liste entre-temps.
    if (result === 'transient' && alerts.knownGrades === marked) alerts.knownGrades = previous;
    return true;
}

// ---------------------------------------------------------------- Absences

export interface AbsenceEvent {
    id: string; // identifiant stable de l'absence (jamais stocké en clair)
    course: string;
    at: number;
    justified: boolean;
}

/**
 * Absences lisibles, comparables d'un cycle à l'autre. L'identifiant ignore
 * `justified` : une absence justifiée après coup n'est pas une nouvelle absence.
 */
export function absenceEvents(raw: any[]): AbsenceEvent[] {
    const events: AbsenceEvent[] = [];
    for (const a of raw) {
        const at = new Date(a?.date).getTime();
        if (!Number.isFinite(at)) continue;
        const course = String(a?.course_name || 'Matière inconnue');
        events.push({ id: `${at}|${course}`, course, at, justified: !!a?.justified });
    }
    return events;
}

function absencesEmbed(events: AbsenceEvent[]): EmbedBuilder {
    const lines = events
        .sort((a, b) => a.at - b.at)
        .map((e) => `• **${md(e.course)}** · <t:${Math.floor(e.at / 1000)}:f> · ${e.justified ? '✅ justifiée' : '❌ non justifiée'}`);
    return new EmbedBuilder()
        .setTitle(events.length > 1 ? `🚫 ${events.length} nouvelles absences` : '🚫 Nouvelle absence')
        .setDescription(lines.join('\n').slice(0, 4096))
        .setColor(0xe74c3c)
        .setFooter({ text: `Détail dans le panel (/panel) · ${FOOTER.text}` })
        .setTimestamp();
}

/** Compare les absences à celles déjà vues ; envoie un MP s'il y en a de nouvelles. Vrai si l'état a changé. */
async function checkAbsences(check: UserCheck, token: GesAuthenticationToken): Promise<boolean> {
    const { userId, alerts, current } = check;
    const year = await getCurrentYearFor(userId, token);
    const raw = await getAbsences(userId, token, year);
    if (!Array.isArray(raw) || !current()) return false;
    const keyed = absenceEvents(raw).map((event) => ({ event, key: fingerprint(`${userId}|${event.id}`) }));

    // Premier passage ou nouvelle année scolaire : mémorisé sans alerter.
    if (alerts.absencesYear !== year || !alerts.knownAbsences) {
        alerts.absencesYear = year;
        alerts.knownAbsences = keyed.map((k) => k.key);
        return true;
    }

    const known = new Set(alerts.knownAbsences);
    const fresh = keyed.filter((k) => !known.has(k.key));
    if (!fresh.length) return false;

    const previous = alerts.knownAbsences;
    const marked = (alerts.knownAbsences = [...known, ...new Set(fresh.map((k) => k.key))]);
    const result = await notify(check, { embeds: [absencesEmbed(fresh.map((k) => k.event))] });
    if (result === 'sent') log('ALERTES', `${userId} : ${fresh.length} nouvelle(s) absence(s) signalée(s) en MP.`);
    if (result === 'transient' && alerts.knownAbsences === marked) alerts.knownAbsences = previous; // voir checkGrades
    return true;
}

// ---------------------------------------------------------------- Rappels

/**
 * Rappels à envoyer maintenant. Pour chaque échéance, seul le seuil atteint le
 * plus proche compte : un bot redémarré 1 h avant un rendu envoie le rappel
 * « 2 h », pas aussi celui de la veille.
 */
export function dueReminders(deadlines: Deadline[], now: number, reminded: Record<string, number>) {
    const out: { id: string; deadline: Deadline; threshold: (typeof REMINDER_THRESHOLDS)[number] }[] = [];
    for (const deadline of deadlines) {
        const reached = REMINDER_THRESHOLDS.filter((t) => now >= deadline.at - t.ms);
        if (!reached.length) continue;
        const threshold = reached.reduce((a, b) => (b.ms < a.ms ? b : a));
        const id = `${deadline.key}|${threshold.ms}`;
        if (!reminded[id]) out.push({ id, deadline, threshold });
    }
    return out;
}

/** `readAt` : date de la lecture de MyGES dont vient l'état du dépôt. */
function reminderEmbed(d: Deadline, threshold: (typeof REMINDER_THRESHOLDS)[number], readAt: number): EmbedBuilder {
    const ts = Math.floor(d.at / 1000);
    const embed = new EmbedBuilder()
        .setTitle(threshold.title)
        .setDescription(`**${md(d.project)}**${d.course ? `\n📚 ${md(d.course)}` : ''}`.slice(0, 4096))
        .setColor(threshold.color)
        .addFields(
            { name: '🎯 Étape', value: md(d.type).slice(0, 1024), inline: true },
            { name: '🗓️ Échéance', value: `${hasDeadlineTime(d.at) ? `<t:${ts}:F>` : `<t:${ts}:D>`} (<t:${ts}:R>)`, inline: true },
        )
        .setFooter(FOOTER);
    if (d.deposits !== null) {
        const seen = `sur MyGES (vu <t:${Math.floor(readAt / 1000)}:R>)`;
        // Toutes les étapes n'attendent pas un fichier, et MyGES ne dit pas lesquelles.
        embed.addFields({
            name: '📤 Dépôt',
            value: d.deposits > 0
                ? `✅ ${d.deposits} fichier${d.deposits > 1 ? 's' : ''} de ton groupe ${seen}.`
                : `Aucun fichier de ton groupe ${seen}. C'est normal si cette étape n'attend pas de dépôt.`,
        });
    }
    if (d.desc) embed.addFields({ name: '📝 Consigne', value: md(d.desc).slice(0, 1024) });
    return embed;
}

/** Les échéances, avec l'état du dépôt quand l'une d'elles va faire l'objet d'un rappel avant la prochaine lecture. */
async function readDeadlines(userId: string, token: GesAuthenticationToken, projects: any[], now: number): Promise<Deadline[]> {
    const deadlines = upcomingDeadlines(projects, now);
    if (!deadlines.some((d) => d.at - now <= REMINDER_THRESHOLDS[0].ms + REFRESH_MS + PERSONAL_CHECK_INTERVAL)) return deadlines;
    try {
        return upcomingDeadlines(projects, now, await getUid(userId, token));
    } catch (e) {
        // Le rappel compte plus que l'état du dépôt : il part sans.
        logError('ALERTES', `${userId} : dépôts non vérifiés :`, e);
        return deadlines;
    }
}

/** Le prochain rendu de chaque projet à moins d'une semaine, si les étudiants y choisissent eux-mêmes leur groupe. */
export function groupDeadlines(projects: any[], now: number): { project: any; deadline: Deadline }[] {
    return projects.filter(groupChoiceOpen).flatMap((project) => {
        const [deadline] = upcomingDeadlines([project], now).sort((a, b) => a.at - b.at);
        return deadline && deadline.at - now <= GROUP_NOTICE_MS ? [{ project, deadline }] : [];
    });
}

/** Ceux de ces rendus pour lesquels l'étudiant n'a pas encore de groupe. */
async function missingGroups(userId: string, token: GesAuthenticationToken, projects: any[], now: number): Promise<Deadline[]> {
    if (new Date(now).getHours() < DAYTIME_HOUR) return [];
    const open = groupDeadlines(projects, now);
    if (!open.length) return [];
    try {
        const uid = await getUid(userId, token);
        // Identité inconnue : impossible de dire s'il a un groupe, donc aucun rappel.
        return uid === null ? [] : open.filter(({ project }) => !ownGroup(project, uid)).map(({ deadline }) => deadline);
    } catch (e) {
        // Les rappels de rendus, eux, doivent partir quand même.
        logError('ALERTES', `${userId} : groupes non vérifiés :`, e);
        return [];
    }
}

const groupKey = (d: Deadline) => `${d.key}|groupe`;

function groupsEmbed(deadlines: Deadline[]): EmbedBuilder {
    const blocks = deadlines.map((d) => [
        `**${md(d.project)}**`,
        d.course && `📚 ${md(d.course)}`,
        `🗓️ ${md(d.type)} : ${discordDeadline(d.at)} (<t:${Math.floor(d.at / 1000)}:R>)`,
    ].filter(Boolean).join('\n'));
    return new EmbedBuilder()
        .setTitle('👥 Tu n\'as pas encore de groupe')
        .setDescription(`${blocks.join('\n\n')}\n\nChoisis une équipe ${panelPublicUrl() ? 'dans le panel (page Projets) ou ' : ''}sur MyGES.`.slice(0, 4096))
        .setColor(0xe67e22)
        .setFooter(FOOTER);
}

function readReminded(alerts: UserAlerts): Record<string, number> {
    if (!alerts.remindedSnapshot) return alerts.reminded ?? {};
    try {
        return JSON.parse(decrypt(alerts.remindedSnapshot));
    } catch {
        return {}; // illisible : au pire, un rappel de plus
    }
}

function writeReminded(alerts: UserAlerts, reminded: Record<string, number>) {
    alerts.remindedSnapshot = encrypt(JSON.stringify(reminded));
    delete alerts.reminded;
}

/** Envoie les rappels arrivés à échéance. Vrai si l'état a changé. */
async function checkReminders(check: UserCheck, token: GesAuthenticationToken | null): Promise<boolean> {
    const { userId, alerts, memo, current } = check;
    const now = Date.now();
    // Vérifiés sur une lecture fraîche seulement : il a pu trouver un groupe depuis la précédente.
    let groupless: Deadline[] = [];
    if (token && (!memo.projects || now - memo.projects.at >= REFRESH_MS)) {
        try {
            const projects = await getAssignments(userId, token, await getCurrentYearFor(userId, token));
            memo.projects = { at: now, deadlines: await readDeadlines(userId, token, projects, now) };
            groupless = await missingGroups(userId, token, projects, now);
        } catch (e) {
            if (!memo.projects) throw e;
            // MyGes en panne : mieux vaut un rappel sur la dernière lecture que pas de rappel.
            logError('ALERTES', `${userId} : projets non relus, rappels sur la dernière lecture :`, e);
        }
    }
    if (!memo.projects || !current()) return false;

    const reminded = readReminded(alerts);
    let changed = !!alerts.reminded; // ancien format : rechiffré dès ce passage
    for (const [id, at] of Object.entries(reminded)) {
        if (at < now) {
            delete reminded[id];
            changed = true;
        }
    }

    // Marqués avant l'envoi : des MP fermés ne doivent pas provoquer une
    // nouvelle tentative (et un nouveau log) tous les quarts d'heure.
    const due = dueReminders(memo.projects.deadlines.filter((d) => d.at > now), now, reminded);
    for (const r of due) reminded[r.id] = r.deadline.at;
    groupless = groupless.filter((d) => !reminded[groupKey(d)]);
    for (const d of groupless) reminded[groupKey(d)] = d.at;
    if (changed || due.length || groupless.length) writeReminded(alerts, reminded);
    if (!due.length && !groupless.length) return changed;

    const readAt = memo.projects.at;
    const marked = alerts.remindedSnapshot;
    let sent = 0;
    let retry = false;
    // Discord limite un MP à 6 000 caractères, tous embeds compris.
    for (let i = 0; i < due.length; i += 5) {
        const batch = due.slice(i, i + 5);
        const result = await notify(check, { embeds: batch.map((r) => reminderEmbed(r.deadline, r.threshold, readAt)) });
        if (result === 'sent') sent += batch.length;
        if (result !== 'transient') continue;
        // Panne de Discord : ces rappels repartiront au passage suivant, dans un quart d'heure.
        for (const r of batch) delete reminded[r.id];
        retry = true;
    }
    if (groupless.length) {
        const result = await notify(check, { embeds: [groupsEmbed(groupless)], components: panelButton() });
        if (result === 'sent') log('ALERTES', `${userId} : ${groupless.length} projet(s) sans groupe signalé(s) en MP.`);
        if (result === 'transient') {
            for (const d of groupless) delete reminded[groupKey(d)];
            retry = true;
        }
    }
    if (retry && alerts.remindedSnapshot === marked) writeReminded(alerts, reminded);
    if (sent) log('ALERTES', `${userId} : ${sent} rappel(s) de rendu envoyé(s) en MP.`);
    return true;
}

// ---------------------------------------------------------------- Agenda

// Heure (Paris) à partir de laquelle part le programme du jour.
const DIGEST_HOUR = 7;

/** Ce qu'on retient d'un cours pour repérer un changement. */
export interface SeenCourse {
    name: string;
    start: number;
    end: number;
    place: string;
}

/** Cours à venir lors d'une lecture, et fin de la période qu'elle couvrait. */
export interface AgendaSnapshot {
    until: number;
    courses: Record<string, SeenCourse>;
}

export interface AgendaChange {
    kind: 'cancelled' | 'moved' | 'room' | 'added';
    before?: SeenCourse;
    after?: SeenCourse;
}

/** Minuit (heure de Paris) du jour de `now`, décalé de `days` jours. */
const midnight = (now: number, days = 0): number => addDays(new Date(now), days).getTime();

/**
 * Compare l'agenda lu (couvrant au moins jusqu'à `until`) à la lecture
 * précédente. Sans lecture précédente, mémorise sans rien signaler.
 */
export function agendaChanges(courses: any[], previous: AgendaSnapshot | null, now: number, until: number) {
    const current = new Map<string, SeenCourse>();
    for (const c of courses) {
        const start = Number(c?.start_date);
        const end = Number(c?.end_date);
        if (c?.reservation_id == null || !Number.isFinite(start) || !Number.isFinite(end)) continue;
        current.set(String(c.reservation_id), { name: courseName(c), start, end, place: coursePlace(c) });
    }

    // Réponse vide alors que des cours étaient attendus : bien plus souvent un
    // raté de MyGes qu'une semaine entière annulée. On n'annonce rien et on
    // garde la lecture précédente.
    if (!current.size && previous && Object.values(previous.courses).some((c) => c.start > now)) {
        return { changes: [] as AgendaChange[], next: previous };
    }

    const next: AgendaSnapshot = { until, courses: {} };
    for (const [id, course] of current) {
        if (course.start > now && course.start <= until) next.courses[id] = course;
    }
    if (!previous) return { changes: [] as AgendaChange[], next };

    const changes: AgendaChange[] = [];
    for (const [id, before] of Object.entries(previous.courses)) {
        if (before.start <= now) continue; // commencé ou passé : plus rien à signaler
        const after = current.get(id);
        if (!after) changes.push({ kind: 'cancelled', before });
        else if (after.start !== before.start || after.end !== before.end) changes.push({ kind: 'moved', before, after });
        // Une salle attribuée après coup n'est pas un changement.
        else if (before.place && after.place !== before.place) changes.push({ kind: 'room', before, after });
    }
    for (const [id, after] of current) {
        // Seuls comptent les ajouts dans la période déjà couverte : les cours qui
        // y entrent au fil des jours ne sont pas « nouveaux ».
        if (!previous.courses[id] && after.start > now && after.start <= previous.until) changes.push({ kind: 'added', after });
    }
    changes.sort((a, b) => (a.after ?? a.before)!.start - (b.after ?? b.before)!.start);
    return { changes, next };
}

const slot = (c: SeenCourse) => `<t:${Math.floor(c.start / 1000)}:F> – <t:${Math.floor(c.end / 1000)}:t>`;

function agendaField(change: AgendaChange): { name: string; value: string } {
    const { before, after } = change;
    const name = md((after ?? before)!.name);
    switch (change.kind) {
        case 'cancelled':
            return { name: `❌ Cours annulé · ${name}`, value: `Prévu ${slot(before!)}\nIl n'apparaît plus dans ton agenda.` };
        case 'moved':
            return { name: `🔀 Cours déplacé · ${name}`, value: `~~${slot(before!)}~~\n➜ **${slot(after!)}**` };
        case 'room':
            return { name: `📍 Changement de salle · ${name}`, value: `${slot(after!)}\n~~${md(before!.place)}~~ ➜ **${md(after!.place) || 'non définie'}**` };
        case 'added':
            return { name: `➕ Nouveau cours · ${name}`, value: `${slot(after!)}${after!.place ? `\n📍 ${md(after!.place)}` : ''}` };
    }
}

function agendaEmbed(changes: AgendaChange[]): EmbedBuilder {
    return new EmbedBuilder()
        .setTitle(changes.length > 1 ? `🗓️ ${changes.length} changements dans ton agenda` : '🗓️ Changement dans ton agenda')
        .setColor(0xf1c40f)
        .addFields(changes.slice(0, 25).map(agendaField).map((f) => ({ name: f.name.slice(0, 256), value: f.value.slice(0, 1024) })))
        .setFooter({ text: `Détail avec /agenda · ${FOOTER.text}` })
        .setTimestamp();
}

function digestEmbed(courses: any[]): EmbedBuilder {
    const lines = courses.map((c) => {
        const name = courseName(c);
        const place = coursePlace(c);
        const time = `<t:${Math.floor(Number(c.start_date) / 1000)}:t> – <t:${Math.floor(Number(c.end_date) / 1000)}:t>`;
        return `${getCourseIcon(name, String(c?.modality ?? ''))} **${time}** · ${md(name)}${place ? `\n📍 ${md(place)}` : ''}`;
    });
    return new EmbedBuilder()
        .setTitle('☀️ Ton programme du jour')
        .setDescription(lines.join('\n\n').slice(0, 4096))
        .setColor(0xf39c12)
        .setFooter({ text: `Semaine complète avec /agenda · ${FOOTER.text}` })
        .setTimestamp();
}

/** Le programme du matin est-il à envoyer maintenant ? */
function digestDue(alerts: UserAlerts, now: number): boolean {
    return alerts.digest && new Date(now).getHours() >= DIGEST_HOUR && alerts.digestSentOn !== dayKey(new Date(now));
}

/**
 * Vrai si `next` n'apporte rien de neuf par rapport à `previous`. Les cours
 * commencés entre-temps n'y comptent pas (agendaChanges les ignore) : sans
 * cela, chaque début de cours ferait rechiffrer et réécrire tout le fichier.
 */
function sameSnapshot(next: AgendaSnapshot, previous: AgendaSnapshot | null, now: number): boolean {
    if (next === previous) return true;
    if (!previous || next.until !== previous.until) return false;
    const upcoming = Object.entries(previous.courses).filter(([, c]) => c.start > now);
    return JSON.stringify(Object.fromEntries(upcoming)) === JSON.stringify(next.courses);
}

/** Examens de l'agenda qui n'ont pas commencé, du plus proche au plus lointain. */
export function upcomingExams(courses: any[], now: number) {
    return courses
        .filter((c) => isExam(c) && Number(c?.start_date) > now && Number.isFinite(Number(c?.end_date)))
        .map((c) => {
            const exam: SeenCourse = { name: courseName(c), start: Number(c.start_date), end: Number(c.end_date), place: coursePlace(c) };
            return { ...exam, key: `examen|${c.reservation_id ?? `${exam.name}|${exam.start}`}` };
        })
        .sort((a, b) => a.start - b.start);
}

function examsEmbed(title: string, color: number, exams: SeenCourse[]): EmbedBuilder {
    const blocks = exams.map((e) => [
        `**${md(e.name)}**`,
        `🗓️ ${slot(e)} (<t:${Math.floor(e.start / 1000)}:R>)`,
        e.place && `📍 ${md(e.place)}`,
    ].filter(Boolean).join('\n'));
    return new EmbedBuilder()
        .setTitle(title)
        // Deux embeds au plus par MP, que Discord limite à 6 000 caractères.
        .setDescription(blocks.join('\n\n').slice(0, 2800))
        .setColor(color)
        .setFooter({ text: `Salles à vérifier avec /agenda · ${FOOTER.text}` });
}

/** Rappelle les examens, une semaine avant puis la veille. Vrai si l'état a changé. */
async function checkExams(check: UserCheck, courses: any[], now: number): Promise<boolean> {
    const { userId, alerts } = check;
    if (new Date(now).getHours() < DAYTIME_HOUR) return false;
    const reminded = readReminded(alerts);
    const exams = upcomingExams(courses, now);
    const eveKey = (e: { key: string }) => `${e.key}|veille`;
    const weekKey = (e: { key: string }) => `${e.key}|semaine`;

    // « Demain », et aujourd'hui pour un examen ajouté au dernier moment.
    const eve = exams.filter((e) => e.start < midnight(now, 2) && !reminded[eveKey(e)]);
    // Un seul MP pour toute une session d'examens, et non un par épreuve.
    const unseen = exams.filter((e) => !eve.includes(e) && !reminded[weekKey(e)]);
    const week = unseen.some((e) => e.start < midnight(now, 8)) ? unseen : [];
    if (!eve.length && !week.length) return false;

    const marks = [...eve.flatMap((e) => [[eveKey(e), e.start], [weekKey(e), e.start]] as const), ...week.map((e) => [weekKey(e), e.start] as const)];
    writeReminded(alerts, { ...reminded, ...Object.fromEntries(marks) });
    const marked = alerts.remindedSnapshot;

    const embeds: EmbedBuilder[] = [];
    if (eve.length) {
        const tomorrow = midnight(now, 1);
        const when = eve[0].start >= tomorrow ? 'demain' : eve[eve.length - 1].start < tomorrow ? 'aujourd\'hui' : 'd\'ici demain';
        embeds.push(examsEmbed(eve.length > 1 ? `🎓 ${eve.length} examens ${when}` : `🎓 Examen ${when}`, 0xe74c3c, eve));
    }
    if (week.length) embeds.push(examsEmbed(week.length > 1 ? `🎓 ${week.length} examens à venir` : '🎓 Examen à venir', 0xe67e22, week));
    const result = await notify(check, { embeds, components: openButton('agenda') });
    if (result === 'sent') log('ALERTES', `${userId} : ${eve.length + week.length} examen(s) rappelé(s) en MP.`);
    // Panne de Discord : la prochaine lecture de l'agenda les retrouvera.
    if (result === 'transient' && alerts.remindedSnapshot === marked) writeReminded(alerts, reminded);
    return true;
}

/** Signale les changements d'agenda, rappelle les examens et envoie le programme du jour. Vrai si l'état a changé. */
async function checkAgenda(check: UserCheck, token: GesAuthenticationToken): Promise<boolean> {
    const { userId, alerts, memo, current } = check;
    const now = Date.now();
    // Bornes calées sur minuit : stables toute la journée, ce qui évite de
    // réécrire la lecture mémorisée à chaque passage.
    const until = midnight(now, 8);
    const courses = await getTimetable(userId, token, new Date(midnight(now)), new Date(midnight(now, alerts.reminders ? EXAM_WINDOW_DAYS + 1 : 8)));
    memo.agendaAt = now;
    if (!current()) return false;

    // Tout l'état est mis à jour avant le premier envoi : rien ne doit plus le
    // modifier une fois qu'on attend Discord.
    let changed = false;
    let changes: AgendaChange[] = [];
    const previousSnapshot = alerts.agendaSnapshot;
    if (alerts.agenda) {
        const previous = unseal<AgendaSnapshot>(alerts.agendaSnapshot);
        const result = agendaChanges(courses, previous, now, until);
        changes = result.changes;
        if (!sameSnapshot(result.next, previous, now)) {
            alerts.agendaSnapshot = encrypt(JSON.stringify(result.next));
            changed = true;
        }
    }
    let today: any[] = [];
    if (digestDue(alerts, now)) {
        // Marqué même sans cours : on ne relit pas l'agenda tous les quarts d'heure.
        alerts.digestSentOn = dayKey(new Date(now));
        changed = true;
        const tomorrow = midnight(now, 1);
        today = courses
            .filter((c) => Number(c?.end_date) > now && Number(c?.start_date) < tomorrow)
            .sort((a, b) => Number(a.start_date) - Number(b.start_date));
    }

    if (changes.length) {
        const marked = alerts.agendaSnapshot;
        const result = await notify(check, { embeds: [agendaEmbed(changes)], components: openButton('agenda') });
        if (result === 'sent') log('ALERTES', `${userId} : ${changes.length} changement(s) d'agenda signalé(s) en MP.`);
        // Panne de Discord : la lecture précédente est remise, la prochaine retrouvera ces changements.
        if (result === 'transient' && alerts.agendaSnapshot === marked) alerts.agendaSnapshot = previousSnapshot;
    }
    if (today.length) {
        const sentOn = alerts.digestSentOn;
        const result = await notify(check, { embeds: [digestEmbed(today)], components: openButton('agenda') });
        if (result === 'sent') log('ALERTES', `${userId} : programme du jour envoyé en MP (${today.length} cours).`);
        if (result === 'transient' && alerts.digestSentOn === sentOn) delete alerts.digestSentOn; // réessayé au passage suivant
    }
    if (alerts.reminders && current() && (await checkExams(check, courses, now))) changed = true;
    return changed || changes.length > 0 || today.length > 0;
}

// ---------------------------------------------------------------- Supports de cours

// Supports et événements se lisent une seule fois par jour, en fin de journée : une
// lecture par matière, et les enseignants ont eu le temps de déposer leurs fichiers. Le
// jour est enregistré : un redémarrage ne relit rien.
const EVENING_HOUR = 18;
const eveningDue = (checkedOn: string | undefined, now: number): boolean =>
    new Date(now).getHours() >= EVENING_HOUR && checkedOn !== dayKey(new Date(now));

// Silence de nuit, en option. Rien n'est lu : au matin, la première lecture trouve d'un coup
// tout ce qui a changé. Les rappels de rendus partent quand même, l'échéance n'attend pas.
const NIGHT_HOUR = 22;
function isQuiet(alerts: UserAlerts, now: number): boolean {
    const hour = new Date(now).getHours();
    return alerts.quiet && (hour >= NIGHT_HOUR || hour < DIGEST_HOUR);
}

// Un enseignant dépose parfois tout un semestre d'un coup.
const MAX_LISTED_DOCUMENTS = 15;

interface CourseDocument {
    id: string;
    course: string;
    title: string;
}

/** Supports connus d'un étudiant, pour une année scolaire. */
interface DocumentsSnapshot {
    year: string;
    ids: string[];
}

function documentsEmbed(documents: CourseDocument[]): EmbedBuilder {
    const byCourse = new Map<string, string[]>();
    for (const { course, title } of documents.slice(0, MAX_LISTED_DOCUMENTS)) {
        byCourse.set(course, [...(byCourse.get(course) ?? []), `• ${md(title)}`]);
    }
    const blocks = [...byCourse].map(([course, lines]) => `**${md(course)}**\n${lines.join('\n')}`);
    const others = documents.length - MAX_LISTED_DOCUMENTS;
    if (others > 0) blocks.push(`… et ${others} autre${others > 1 ? 's' : ''}.`);
    return new EmbedBuilder()
        .setTitle(documents.length > 1 ? `📚 ${documents.length} nouveaux supports de cours` : '📚 Nouveau support de cours')
        .setDescription(blocks.join('\n\n').slice(0, 4096))
        .setColor(0x16a085)
        .setFooter({ text: `À ouvrir dans le panel (/panel) · ${FOOTER.text}` })
        .setTimestamp();
}

/** Signale les supports déposés depuis la dernière lecture. Vrai si l'état a changé. */
async function checkDocuments(check: UserCheck, token: GesAuthenticationToken): Promise<boolean> {
    const { userId, alerts, current } = check;
    const year = await getCurrentYearFor(userId, token);
    const courses = await getCourses(userId, token, year);
    const found: CourseDocument[] = [];
    for (const { id, name } of courseSources(courses)) {
        try {
            const files = toDocuments(await getCourseFiles(userId, token, id));
            found.push(...files.map((file) => ({ id: `${id}/${file.id}`, course: name, title: file.title })));
        } catch (e) {
            // Une matière fermée à cet étudiant ne cache pas les autres. Toute autre erreur
            // arrête la lecture, reprise au passage suivant : mémorisée incomplète, elle
            // ferait passer demain de vieux fichiers pour des nouveaux.
            if (!(e instanceof MyGesError) || (e.status !== 403 && e.status !== 404)) throw e;
        }
    }
    if (!current()) return false;

    alerts.documentsCheckedOn = dayKey(new Date());
    // Aucune matière : bien plus souvent un raté de MyGes qu'un étudiant sans cours.
    if (!courses.length) return true;

    const before = alerts.documentsSnapshot;
    const previous = unseal<DocumentsSnapshot>(before);
    // Premier passage ou nouvelle année scolaire : mémorisé sans alerter.
    const known = previous?.year === year ? new Set(previous.ids) : null;
    const fresh = known ? found.filter((document) => !known.has(document.id)) : [];
    if (known && !fresh.length) return true;

    const next: DocumentsSnapshot = { year, ids: [...(known ?? []), ...(known ? fresh : found).map((document) => document.id)] };
    const marked = (alerts.documentsSnapshot = encrypt(JSON.stringify(next)));
    if (!fresh.length) return true;

    const result = await notify(check, { embeds: [documentsEmbed(fresh)], components: panelButton() });
    if (result === 'sent') log('ALERTES', `${userId} : ${fresh.length} nouveau(x) support(s) de cours signalé(s) en MP.`);
    // Panne de Discord : la lecture précédente est remise, le prochain passage les retrouvera.
    if (result === 'transient' && alerts.documentsSnapshot === marked) {
        alerts.documentsSnapshot = before;
        delete alerts.documentsCheckedOn;
    }
    return true;
}

// ---------------------------------------------------------------- Événements

// Avec une lecture par jour, deux jours de marge laissent au moins 24 h pour s'inscrire.
const SIGNUP_NOTICE_MS = 48 * HOUR;
// Les deux listes peuvent partir dans le même MP, que Discord limite à 6 000 caractères.
const MAX_LISTED_EVENTS = 10;

export interface SchoolEvent {
    key: string;
    title: string;
    at: number;
    location: string;
    signupEnd: number | null;
    joined: boolean;
}

/** Événements à venir de l'école, du plus proche au plus lointain. */
export function upcomingEvents(raw: any, now: number): SchoolEvent[] {
    return (Array.isArray(raw) ? raw : [])
        .map((e: any) => {
            const title = snippet(String(e?.event_title || 'Événement'), 160);
            const at = Number(e?.event_date);
            return {
                // Sans identifiant, un événement se reconnaît à son titre et à sa date.
                key: String(e?.event_id ?? `${title}|${at}`),
                title,
                at,
                location: snippet(String(e?.location ?? ''), 160),
                signupEnd: Number(e?.end_subscription_date) || null,
                joined: e?.is_participant_subscribed === true,
            };
        })
        .filter((e) => e.at > now)
        .sort((a, b) => a.at - b.at);
}

function eventsEmbed(title: string, color: number, events: SchoolEvent[], now: number): EmbedBuilder {
    const blocks = events.slice(0, MAX_LISTED_EVENTS).map((e) => [
        `**${md(e.title)}**`,
        `🗓️ ${discordDeadline(e.at)}`,
        e.location && `📍 ${md(e.location)}`,
        e.signupEnd !== null && e.signupEnd > now && `✍️ Inscription sur MyGES jusqu'au ${discordDeadline(e.signupEnd)} (<t:${Math.floor(e.signupEnd / 1000)}:R>)`,
    ].filter(Boolean).join('\n'));
    const others = events.length - MAX_LISTED_EVENTS;
    if (others > 0) blocks.push(`… et ${others} autre${others > 1 ? 's' : ''}.`);
    return new EmbedBuilder()
        .setTitle(title)
        .setDescription(blocks.join('\n\n').slice(0, 2800))
        .setColor(color)
        .setFooter({ text: `Détail dans le panel (/panel) · ${FOOTER.text}` });
}

/** Signale les événements publiés depuis la dernière lecture, et ceux dont les inscriptions se terminent. */
async function checkEvents(check: UserCheck, token: GesAuthenticationToken): Promise<boolean> {
    const { userId, alerts, current } = check;
    const raw = await getEvents(userId, token);
    if (!current()) return false;
    const now = Date.now();
    // Déjà inscrit : plus rien à lui apprendre.
    const events = upcomingEvents(raw, now);
    const open = events.filter((e) => !e.joined);

    const before = alerts.eventsSnapshot;
    // Ce qui a été vu ou rappelé → date de l'événement, oubliée une fois passée.
    const previous = unseal<Record<string, number>>(before);
    const signupKey = (e: SchoolEvent) => `${e.key}|inscription`;
    // Premier passage : les événements déjà en ligne sont mémorisés sans alerter.
    const fresh = previous ? open.filter((e) => !previous[e.key]) : [];
    const ending = open.filter((e) => e.signupEnd !== null && e.signupEnd > now && e.signupEnd - now <= SIGNUP_NOTICE_MS && !previous?.[signupKey(e)]);
    // Publié et bientôt clos à la fois : l'annonce donne déjà la date limite.
    const closing = ending.filter((e) => !fresh.includes(e));

    const next = Object.fromEntries(Object.entries(previous ?? {}).filter(([, at]) => at > now));
    for (const e of events) next[e.key] = e.at;
    for (const e of ending) next[signupKey(e)] = e.at;
    alerts.eventsCheckedOn = dayKey(new Date(now));
    const marked = (alerts.eventsSnapshot = encrypt(JSON.stringify(next)));
    if (!fresh.length && !closing.length) return true;

    const embeds: EmbedBuilder[] = [];
    if (fresh.length) embeds.push(eventsEmbed(fresh.length > 1 ? `🎉 ${fresh.length} nouveaux événements` : '🎉 Nouvel événement', 0x9b59b6, fresh, now));
    if (closing.length) embeds.push(eventsEmbed('⏳ Inscriptions bientôt closes', 0xe67e22, closing, now));
    const result = await notify(check, { embeds, components: panelButton() });
    if (result === 'sent') log('ALERTES', `${userId} : ${fresh.length} nouvel(s) événement(s) et ${closing.length} fin(s) d'inscription signalé(s) en MP.`);
    // Panne de Discord : la lecture précédente est remise, le prochain passage les retrouvera.
    if (result === 'transient' && alerts.eventsSnapshot === marked) {
        alerts.eventsSnapshot = before;
        delete alerts.eventsCheckedOn;
    }
    return true;
}

// ---------------------------------------------------------------- Actualités

// MyGes n'en renvoie que dix : une ancienne y remonte quand une plus récente est retirée.
const NEWS_MAX_AGE_MS = 7 * 24 * HOUR;
const MAX_LISTED_NEWS = 5;
const MAX_KNOWN_NEWS = 200;

export interface NewsItem {
    key: string;
    title: string;
    text: string;
    at: number | null;
}

export function newsItems(raw: any): NewsItem[] {
    const rows = raw?.content ?? raw;
    return (Array.isArray(rows) ? rows : []).map((n: any) => {
        const title = snippet(String(n?.title || n?.subject || 'Sans titre'), 160);
        const at = n?.date ? new Date(n.date).getTime() : NaN;
        // Sans identifiant, une actualité se reconnaît à son titre et à sa date.
        return { key: String(n?.ne_id ?? `${title}|${at}`), title, text: snippet(newsText(n), 300), at: Number.isFinite(at) ? at : null };
    });
}

function newsEmbed(news: NewsItem[]): EmbedBuilder {
    const blocks = news.slice(0, MAX_LISTED_NEWS).map((n) => `**${md(n.title)}**${n.text ? `\n${md(n.text)}` : ''}`);
    const others = news.length - MAX_LISTED_NEWS;
    if (others > 0) blocks.push(`… et ${others} autre${others > 1 ? 's' : ''}.`);
    return new EmbedBuilder()
        .setTitle(news.length > 1 ? `📰 ${news.length} actualités de l'école` : '📰 Actualité de l\'école')
        .setDescription(blocks.join('\n\n').slice(0, 4096))
        .setColor(0x3498db)
        .setFooter({ text: `À lire dans le panel (/panel) · ${FOOTER.text}` })
        .setTimestamp();
}

/** Signale les actualités publiées depuis la dernière lecture. Même réglage que les événements. */
async function checkNews(check: UserCheck, token: GesAuthenticationToken): Promise<boolean> {
    const { userId, alerts, current } = check;
    const news = newsItems(await getNews(userId, token));
    if (!current()) return false;
    const now = Date.now();
    alerts.newsCheckedOn = dayKey(new Date(now));
    // Liste vide : la mémoriser au premier passage ferait annoncer demain toutes les anciennes.
    if (!news.length) return true;

    const before = alerts.newsSnapshot;
    const previous = unseal<string[]>(before);
    const known = new Set(previous ?? []);
    const unseen = news.filter((n) => !known.has(n.key));
    if (previous && !unseen.length) return true;
    const marked = (alerts.newsSnapshot = encrypt(JSON.stringify([...unseen.map((n) => n.key), ...known].slice(0, MAX_KNOWN_NEWS))));
    // Premier passage : celles déjà en ligne sont mémorisées sans alerter.
    const fresh = previous ? unseen.filter((n) => n.at === null || now - n.at <= NEWS_MAX_AGE_MS) : [];
    if (!fresh.length) return true;

    const result = await notify(check, { embeds: [newsEmbed(fresh)], components: panelButton() });
    if (result === 'sent') log('ALERTES', `${userId} : ${fresh.length} actualité(s) signalée(s) en MP.`);
    // Panne de Discord : la lecture précédente est remise, le prochain passage les retrouvera.
    if (result === 'transient' && alerts.newsSnapshot === marked) {
        alerts.newsSnapshot = before;
        delete alerts.newsCheckedOn;
    }
    return true;
}

// ---------------------------------------------------------------- Cycle

let running = false;

/** Point d'entrée : n'exécute jamais deux cycles en parallèle. */
export async function runPersonalCheck(client: Client) {
    if (running) return;
    running = true;
    try {
        await checkAllUsers(client);
    } catch (e) {
        logError('ALERTES', 'Cycle des alertes personnelles en échec :', e);
    } finally {
        running = false;
    }
}

/** Mot de passe refusé : un MP, une seule fois, sinon l'étudiant croit ses alertes actives. */
async function warnRefused(client: Client, data: SavedData, userId: string, creds: SavedData['users'][string]) {
    if (loginFailure(userId) !== 'bad-credentials' || creds.refusedNotified) return;
    creds.refusedNotified = true;
    saveData(data);
    await sendDM(client, userId, {
        embeds: [new EmbedBuilder()
            .setTitle('🔒 Alertes en pause')
            .setColor(0xffa500)
            .setDescription('MyGES refuse ton mot de passe enregistré. Tes alertes sont en pause, et le bot ne réessaie plus qu\'une fois par jour pour éviter de faire verrouiller ton compte. Refais `/login` pour les relancer. Sans connexion réussie d\'ici 30 jours, tes données seront supprimées.')],
    });
}

async function checkAllUsers(client: Client) {
    const data = loadData();
    let pause = false;

    // D'abord les rappels : ils se calculent sur la dernière lecture, sans appel à MyGes.
    // Une panne, qui peut faire durer le cycle bien plus longtemps, ne les retarde pas.
    for (const userId of Object.keys(data.users)) {
        const creds = data.users[userId];
        const memo = memos.get(creds);
        const alerts = getUserAlerts(data, userId);
        if (!memo?.projects || !alerts.reminders) continue;
        const check: UserCheck = { client, userId, alerts, memo, current: () => data.users[userId] === creds };
        try {
            if ((await checkReminders(check, null)) && check.current()) saveData(data);
        } catch (e) {
            logError('ALERTES', `${userId} : vérification des rendus impossible :`, e);
        }
    }

    for (const userId of Object.keys(data.users)) {
        const creds = data.users[userId];
        if (!creds) continue; // déconnecté pendant le cycle
        if (creds.refusedAt && Date.now() - creds.refusedAt >= REFUSED_FORGET_MS) {
            forgetAccount(userId);
            log('AUTH', `${userId} : mot de passe refusé depuis ${REFUSED_FORGET_MS / 86_400_000} jours, compte oublié.`);
            continue;
        }
        let memo = memos.get(creds);
        if (!memo) memos.set(creds, (memo = { gradesAt: 0, absencesAt: 0, agendaAt: 0 }));

        const alerts = getUserAlerts(data, userId);
        const now = Date.now();
        const refresh = alerts.dmClosed ? CLOSED_DM_REFRESH_MS : REFRESH_MS;
        const awake = !isQuiet(alerts, now);
        const wantsGrades = awake && alerts.grades && now - memo.gradesAt >= refresh;
        const wantsAbsences = awake && alerts.absences && now - memo.absencesAt >= refresh;
        const projectsStale = now - (memo.projects?.at ?? 0) >= refresh;
        // L'agenda sert aussi aux rappels d'examen.
        const wantsAgenda = awake && (((alerts.agenda || alerts.reminders) && now - memo.agendaAt >= refresh) || digestDue(alerts, now));
        const wantsDocuments = awake && alerts.documents && eveningDue(alerts.documentsCheckedOn, now);
        const wantsEvents = awake && alerts.events && eveningDue(alerts.eventsCheckedOn, now);
        const wantsNews = awake && alerts.events && eveningDue(alerts.newsCheckedOn, now);
        if (!wantsGrades && !wantsAbsences && !alerts.reminders && !wantsAgenda && !wantsDocuments && !wantsEvents && !wantsNews) continue;

        // Une session (et donc un appel MyGes) n'est nécessaire que pour relire
        // notes, absences, projets, agenda, supports, événements ou actualités ; sinon, les rappels se calculent sur la dernière lecture.
        let token: GesAuthenticationToken | null = null;
        if (wantsGrades || wantsAbsences || wantsAgenda || wantsDocuments || wantsEvents || wantsNews || (alerts.reminders && projectsStale)) {
            if (pause) await new Promise((r) => setTimeout(r, PAUSE_BETWEEN_USERS_MS));
            pause = true;
            token = await getSession(userId);
            if (!token) {
                if (awake) await warnRefused(client, data, userId, creds);
                continue; // pas de session (MyGes en panne, mot de passe changé…)
            }
        }

        const check: UserCheck = { client, userId, alerts, memo, current: () => data.users[userId] === creds };
        let changed = false;
        if (wantsGrades && token) {
            try {
                changed = (await checkGrades(check, token)) || changed;
                memo.gradesAt = Date.now();
            } catch (e) {
                logError('ALERTES', `${userId} : vérification des notes impossible :`, e);
            }
        }
        if (wantsAbsences && token) {
            try {
                changed = (await checkAbsences(check, token)) || changed;
                memo.absencesAt = Date.now();
            } catch (e) {
                logError('ALERTES', `${userId} : vérification des absences impossible :`, e);
            }
        }
        if (alerts.reminders) {
            try {
                changed = (await checkReminders(check, token)) || changed;
            } catch (e) {
                logError('ALERTES', `${userId} : vérification des rendus impossible :`, e);
            }
        }
        if (wantsAgenda && token) {
            try {
                changed = (await checkAgenda(check, token)) || changed;
            } catch (e) {
                logError('ALERTES', `${userId} : vérification de l'agenda impossible :`, e);
            }
        }
        if (wantsDocuments && token) {
            try {
                changed = (await checkDocuments(check, token)) || changed;
            } catch (e) {
                logError('ALERTES', `${userId} : vérification des supports de cours impossible :`, e);
            }
        }
        if (wantsEvents && token) {
            try {
                changed = (await checkEvents(check, token)) || changed;
            } catch (e) {
                logError('ALERTES', `${userId} : vérification des événements impossible :`, e);
            }
        }
        if (wantsNews && token) {
            try {
                changed = (await checkNews(check, token)) || changed;
            } catch (e) {
                logError('ALERTES', `${userId} : vérification des actualités impossible :`, e);
            }
        }
        if (changed && check.current()) saveData(data);
    }
}
