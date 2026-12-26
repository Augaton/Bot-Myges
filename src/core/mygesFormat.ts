// Ce que MyGES renvoie vraiment. Son API n'est pas documentée : un champ renommé ou absent
// rend une fonction muette, sans la moindre erreur (un rappel d'examen qui ne part jamais).
// Chaque lecture est donc comparée aux champs dont le bot se sert, et l'écart est journalisé.
// Seuls des noms de champs et des types de cours sont retenus, jamais une valeur : rien ici
// ne concerne un étudiant. Chargé aussi par le panel : ni store.ts ni crypto.ts ici.
import { log } from '../utils/logger';

const EXPECTED = {
    cours: ['reservation_id', 'name', 'type', 'start_date', 'end_date', 'rooms'],
    projets: ['project_id', 'name', 'steps', 'groups', 'project_type_group'],
    étapes: ['psp_id', 'psp_type', 'psp_limit_date', 'files'],
    dépôts: ['psf_id', 'pgr_id'],
    groupes: ['project_group_id', 'project_group_students'],
    membres: ['u_id'],
    événements: ['event_id', 'event_title', 'event_date', 'end_subscription_date'],
    actualités: ['ne_id', 'title', 'html', 'date'],
};
type Kind = keyof typeof EXPECTED;

// Une réponse aberrante ne doit ni remplir la mémoire, ni les journaux.
const MAX_FIELDS = 100;
const MAX_TYPES = 20;

// Pour tous les comptes depuis le démarrage : MyGES peut omettre un champ vide, un seul
// étudiant ne suffit donc pas à dire qu'il n'existe pas.
const fields = new Map<Kind, Set<string>>();
const courseTypes = new Set<string>();
const said = new Map<Kind, string>();

const list = (raw: unknown): any[] => (Array.isArray(raw) ? raw : []);
const missing = (kind: Kind) => EXPECTED[kind].filter((field) => !fields.get(kind)?.has(field));

/** État d'une famille, pour /serveurs et les journaux. */
function describe(kind: Kind): string {
    const absent = missing(kind);
    const types = kind === 'cours' && courseTypes.size ? ` Types vus : ${[...courseTypes].sort().join(', ')}.` : '';
    return (absent.length ? `jamais vus : ${absent.join(', ')}.` : 'champs attendus présents.') + types;
}

function note(kind: Kind, items: any[]) {
    const known = fields.get(kind) ?? new Set<string>();
    for (const item of items) {
        if (!item || typeof item !== 'object') continue;
        for (const field of Object.keys(item)) if (known.size < MAX_FIELDS && /^\w{1,40}$/.test(field)) known.add(field);
    }
    if (!known.size) return; // liste vide : elle n'apprend rien
    fields.set(kind, known);
    const state = describe(kind);
    if (said.get(kind) === state) return;
    said.set(kind, state);
    // Champ absent : la liste de ceux reçus dit souvent comment il s'appelle vraiment.
    log('FORMAT', `MyGES, ${kind} : ${state}${missing(kind).length ? ` Reçus : ${[...known].sort().join(', ')}.` : ''}`);
}

export function noteCourses(raw: unknown) {
    for (const course of list(raw)) {
        const type = String(course?.type ?? '').trim().slice(0, 40);
        if (type && courseTypes.size < MAX_TYPES) courseTypes.add(type);
    }
    note('cours', list(raw));
}

export function noteProjects(raw: unknown) {
    const projects = list(raw);
    const steps = projects.flatMap((p) => list(p?.steps));
    const groups = projects.flatMap((p) => list(p?.groups));
    note('projets', projects);
    note('étapes', steps);
    note('dépôts', steps.flatMap((s) => list(s?.files)));
    note('groupes', groups);
    note('membres', groups.flatMap((g) => list(g?.project_group_students)));
}

export const noteEvents = (raw: unknown) => note('événements', list(raw));
export const noteNews = (raw: any) => note('actualités', list(raw?.content ?? raw));

/** Une ligne par famille déjà rencontrée depuis le démarrage. */
export const formatReport = (): string[] => [...fields.keys()].map((kind) => `${missing(kind).length ? '⚠️' : '✅'} ${kind} : ${describe(kind)}`);
