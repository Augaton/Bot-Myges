// Export de l'emploi du temps au format iCalendar (RFC 5545), importable dans
// Google Agenda, Apple Calendrier, Outlook, etc.
import { dayKey } from './datePicker';
import type { Deadline } from './deadlines';
import { courseName, coursePlace, hasDeadlineTime, isExam } from './format';

const CRLF = '\r\n';

/** Étendue d'un export ou d'un abonnement : 12 semaines à partir du lundi courant. */
export const ICS_WEEKS = 12;

/** Échappement d'une valeur texte (RFC 5545 §3.3.11). */
export function escapeText(text: string): string {
    return text
        .replace(/\\/g, '\\\\')
        .replace(/;/g, '\\;')
        .replace(/,/g, '\\,')
        .replace(/\r\n?|\n/g, '\\n');
}

/** Date en UTC au format iCalendar (20260928T070000Z) : aucun fuseau à décrire. */
export function icsDate(d: Date): string {
    return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

/**
 * Replie une ligne trop longue (75 octets au plus, RFC 5545 §3.1) sans couper
 * un caractère UTF-8 en deux : les accents comptent pour 2 octets.
 */
export function foldLine(line: string): string {
    const parts: string[] = [];
    let current = '';
    let bytes = 0;
    for (const ch of line) {
        const size = Buffer.byteLength(ch, 'utf8');
        // Les lignes de continuation commencent par une espace, qui compte.
        const limit = parts.length === 0 ? 75 : 74;
        if (bytes + size > limit) {
            parts.push(current);
            current = '';
            bytes = 0;
        }
        current += ch;
        bytes += size;
    }
    parts.push(current);
    return parts.join(`${CRLF} `);
}

/** Titre d'un cours. Un examen le dit en tête : dans un calendrier, seul le titre se voit. */
function courseTitle(course: any): string {
    const name = courseName(course);
    return isExam(course) && !/examen/i.test(name) ? `Examen · ${name}` : name;
}

/**
 * Un rendu : un instant à l'heure limite, ou toute la journée si MyGES n'en donne pas.
 * Sans DTEND, comme le permet le format (§3.6.1), et sans marquer l'étudiant occupé.
 */
function deadlineEvent(d: Deadline, stamp: string): string[] {
    const date = new Date(d.at);
    const description = [d.course, d.desc].filter(Boolean).join('\n');
    return [
        'BEGIN:VEVENT',
        // Tiré du projet et de l'étape, pas de la date : une échéance reportée se déplace.
        `UID:rendu-${d.key.replace(/[^\w-]/g, '-')}@botmyges`,
        `DTSTAMP:${stamp}`,
        hasDeadlineTime(d.at) ? `DTSTART:${icsDate(date)}` : `DTSTART;VALUE=DATE:${dayKey(date).replace(/-/g, '')}`,
        `SUMMARY:${escapeText(`${d.type} · ${d.project}`)}`,
        ...(description ? [`DESCRIPTION:${escapeText(description)}`] : []),
        'TRANSP:TRANSPARENT',
        'END:VEVENT',
    ];
}

/** Calendrier .ics des cours MyGes donnés (items bruts de l'API agenda) et des rendus. */
export function buildIcs(courses: any[], now = new Date(), deadlines: Deadline[] = []): string {
    const lines = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//MyGes Bot//Emploi du temps//FR',
        'CALSCALE:GREGORIAN',
        'METHOD:PUBLISH',
        'X-WR-CALNAME:Cours MyGes',
        'X-WR-TIMEZONE:Europe/Paris',
    ];
    const stamp = icsDate(now);
    const seen = new Set<string>();

    for (const c of courses) {
        const start = new Date(c?.start_date);
        const end = new Date(c?.end_date);
        if (isNaN(start.getTime()) || isNaN(end.getTime())) continue;

        // UID stable par réservation MyGes : un agenda qui réimporte le
        // fichier peut reconnaître les cours déjà présents.
        // Filtré : contrairement au texte, un UID ne s'échappe pas.
        const reservation = String(c.reservation_id ?? `${start.getTime()}-${end.getTime()}`).replace(/[^\w-]/g, '');
        const uid = `myges-${reservation}@botmyges`;
        if (seen.has(uid)) continue;
        seen.add(uid);

        const location = coursePlace(c);
        const description = [
            c.teacher && `Intervenant : ${c.teacher}`,
            c.modality && `Modalité : ${c.modality}`,
            c.type && `Type : ${c.type}`,
        ].filter(Boolean).join('\n');

        lines.push(
            'BEGIN:VEVENT',
            `UID:${uid}`,
            `DTSTAMP:${stamp}`,
            `DTSTART:${icsDate(start)}`,
            `DTEND:${icsDate(end)}`,
            `SUMMARY:${escapeText(courseTitle(c))}`,
        );
        if (location) lines.push(`LOCATION:${escapeText(location)}`);
        if (description) lines.push(`DESCRIPTION:${escapeText(description)}`);
        lines.push('END:VEVENT');
    }

    for (const d of deadlines) lines.push(...deadlineEvent(d, stamp));

    lines.push('END:VCALENDAR');
    return lines.map(foldLine).join(CRLF) + CRLF;
}
