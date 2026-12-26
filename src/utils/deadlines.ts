// Échéances des projets et TP : pour les rappels en MP et le calendrier abonné.
import { groupFiles, ownGroup, snippet } from './format';

export interface Deadline {
    key: string;
    at: number;
    project: string;
    course: string;
    type: string;
    desc: string;
    /** Fichiers déjà déposés par le groupe de l'étudiant ; null si on ne peut pas le dire. */
    deposits: number | null;
}

/**
 * Échéances à venir de tous les projets (étapes, ou fin de projet à défaut).
 * `uid` : l'identifiant MyGES de l'étudiant, sans lequel ses dépôts restent inconnus.
 */
export function upcomingDeadlines(projects: any[], now: number, uid: number | null = null): Deadline[] {
    const out: Deadline[] = [];
    for (const p of projects) {
        const group = ownGroup(p, uid);
        const project = String(p?.name || 'Projet');
        const course = String(p?.course_name || '');
        const steps: any[] = Array.isArray(p?.steps) && p.steps.length
            ? p.steps
            : [{ psp_limit_date: p?.end_date, psp_type: 'Rendu final', psp_id: 'fin' }];
        for (const s of steps) {
            const at = Number(s?.psp_limit_date);
            if (!Number.isFinite(at) || at <= now) continue;
            out.push({
                key: `${p?.project_id}|${s?.psp_id ?? s?.psp_number ?? at}`,
                at,
                project,
                course,
                type: String(s?.psp_type || 'Étape'),
                desc: snippet(s?.psp_desc || '', 200),
                deposits: group && s?.psp_id !== 'fin' ? groupFiles(s, group).length : null,
            });
        }
    }
    return out;
}
