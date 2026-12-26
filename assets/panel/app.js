// Panel étudiant. Tout ce qui vient du serveur est inséré par h() en tant que texte :
// aucune chaîne n'est jamais interprétée comme du HTML.
const root = document.getElementById('app');

const paris = { timeZone: 'Europe/Paris' };
const timeFormat = new Intl.DateTimeFormat('fr-FR', { ...paris, hour: '2-digit', minute: '2-digit' });
const dayFormat = new Intl.DateTimeFormat('fr-FR', { ...paris, weekday: 'long', day: 'numeric', month: 'long' });
const dateFormat = new Intl.DateTimeFormat('fr-FR', { ...paris, day: 'numeric', month: 'long', year: 'numeric' });
const shortFormat = new Intl.DateTimeFormat('fr-FR', { ...paris, day: 'numeric', month: 'long' });
const isoFormat = new Intl.DateTimeFormat('sv-SE', paris);
const gradeFormat = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const DAY = 86_400_000;
const time = (t) => timeFormat.format(t);
const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const day = (t) => capitalize(dayFormat.format(t));
const grade = (v) => gradeFormat.format(v);
// MyGES enregistre parfois une échéance sans heure, à minuit (UTC ou Paris) : date seule alors.
const hasTime = (t) => t % DAY !== 0 && time(t) !== '00:00';
const deadline = (t, format = shortFormat) => (hasTime(t) ? `${format.format(t)} à ${time(t)}` : format.format(t));
const plural = (n, word) => `${n} ${word}${n > 1 ? 's' : ''}`;
// Pour chercher sans accents ni majuscules : « ecole » trouve « École ».
const plain = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'class') el.className = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

/**
 * Balayage horizontal, à étaler dans les propriétés de h() : `go(1)` vers la gauche, `go(-1)`
 * vers la droite. Le geste doit être nettement horizontal, pour ne pas gêner le défilement.
 * Zoomer à deux doigts, ou se déplacer dans une page zoomée, n'en est pas un.
 */
function onSwipe(go) {
  let touch = null;
  return {
    ontouchstart: (e) => { touch = e.touches.length === 1 && !(window.visualViewport?.scale > 1.01) ? e.touches[0] : null; },
    ontouchend: (e) => {
      if (!touch) return;
      const dx = e.changedTouches[0].clientX - touch.clientX;
      const dy = e.changedTouches[0].clientY - touch.clientY;
      if (Math.abs(dx) > 70 && Math.abs(dx) > 2 * Math.abs(dy)) go(dx < 0 ? 1 : -1);
    },
  };
}

// Icônes de la navigation : tracés de 2 px sur une grille de 24, dessinés ici (aucune
// bibliothèque). Elles sont décoratives : le nom est toujours écrit à côté.
const ICONS = {
  home: 'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10',
  calendar: 'M5 5h14a2 2 0 012 2v12a2 2 0 01-2 2H5a2 2 0 01-2-2V7a2 2 0 012-2zM3 10h18M8 3v4M16 3v4',
  notes: 'M5 21V11M12 21V4M19 21v-7',
  flag: 'M5 21V4M5 4h11l-2 4 2 4H5',
  exam: 'M2 9l10-5 10 5-10 5zM6 11.5V16c0 1.7 2.7 3 6 3s6-1.3 6-3v-4.5M22 9v6',
  absences: 'M15 20v-1a4 4 0 00-4-4H7a4 4 0 00-4 4v1M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7M17 8l5 5M22 8l-5 5',
  docs: 'M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2z',
  news: 'M4 4h13a1 1 0 011 1v15a1 1 0 01-1 1H6a2 2 0 01-2-2zM18 9h2a1 1 0 011 1v8a2 2 0 01-2 2M8 8h6M8 12h6M8 16h4',
  star: 'M12 3l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.3 6.8 19l1-5.8L3.6 9.1l5.8-.8z',
  users: 'M16 20v-1a4 4 0 00-4-4H6a4 4 0 00-4 4v1M9 11a4 4 0 100-8 4 4 0 000 8M22 20v-1a4 4 0 00-3-3.9M16 3.1a4 4 0 010 7.8',
  user: 'M20 21v-1a5 5 0 00-5-5H9a5 5 0 00-5 5v1M12 11a4 4 0 100-8 4 4 0 000 8',
  grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  search: 'M11 19a8 8 0 100-16 8 8 0 000 16M21 21l-4.3-4.3',
  logout: 'M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9',
  alert: 'M12 3l10 18H2zM12 10v5M12 18h.01',
  info: 'M12 21a9 9 0 100-18 9 9 0 000 18M12 11v5M12 8h.01',
};

/** Comme h(), pour un dessin SVG : construit nœud par nœud, sans style en ligne, que le CSP interdit. */
function svg(tag, attributes, ...children) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, value);
  el.append(...children);
  return el;
}

const icon = (name) => svg('svg', { class: 'ic', viewBox: '0 0 24 24', 'aria-hidden': 'true' }, svg('path', { d: ICONS[name] }));

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** Message d'une réponse sans JSON : elle vient de nginx, pas du panel. */
function proxyMessage(status) {
  if (status === 429) return 'Trop de tentatives. Réessaie dans une minute.';
  return status >= 502 ? 'Le panel redémarre. Réessaie dans un instant.' : 'Une erreur est survenue.';
}

// Inactivité au bout de laquelle le serveur ferme une session (IDLE_MS de panel/sessions.ts).
const IDLE_MS = 30 * 60_000;
// Avant cet instant, inutile de demander au serveur si la session vit encore.
let aliveUntil = 0;

/**
 * Une session s'éteint côté serveur sans que l'écran le sache : sur un ordinateur partagé, un
 * onglet oublié montrerait encore les notes. Passé le délai, on demande au serveur ; s'il dit
 * non, api() ramène à la connexion. « Rester connecté » et un autre onglet actif, eux, la
 * gardent ouverte. Un document en cours de lecture n'est jamais refermé.
 */
async function checkSession() {
  if (!main?.isConnected || Date.now() < aliveUntil || root.querySelector('dialog.viewer')) return;
  try {
    const { left } = await api('/api/session');
    aliveUntil = Date.now() + left;
  } catch {
    // Panne ou réseau coupé : rien ne dit que la session est morte. Nouvel essai dans une minute.
  }
}
setInterval(checkSession, 60_000);

async function api(path, options) {
  let res;
  try {
    res = await fetch(path, options);
  } catch {
    throw new ApiError(0, 'Connexion au panel impossible. Vérifie ton réseau.');
  }
  // Le serveur prolonge la session à chaque demande, sauf /api/session : checkSession corrige alors.
  if (res.ok) aliveUntil = Math.max(aliveUntil, Date.now() + IDLE_MS);
  if (res.ok && !res.headers.get('content-type')?.includes('json')) return res;
  const body = await res.json().catch(() => null);
  if (res.status === 401 && path !== '/api/login') {
    // Aucun écran ouvert : c'est une première visite, rien n'a expiré.
    showLogin(main ? 'Ta session a expiré. Reconnecte-toi.' : '');
    throw new ApiError(401, '');
  }
  if (!res.ok) throw new ApiError(res.status, body?.error ?? proxyMessage(res.status));
  return body;
}

const post = (path, body) => api(path, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body ?? {}),
});

// Réponses gardées une minute : revenir sur un écran est immédiat. Tout est vidé à
// chaque retour à la connexion, pour que rien ne reste d'un compte à l'autre.
const CACHE_MS = 60_000;
const cache = new Map();
let cacheEpoch = 0;

/** Vide le cache. Une réponse encore en route à cet instant ne sera pas gardée. */
function clearCache() {
  cacheEpoch++;
  cache.clear();
}

async function load(path) {
  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.data;
  const epoch = cacheEpoch;
  const data = await api(path);
  if (epoch === cacheEpoch) cache.set(path, { at: Date.now(), data });
  return data;
}

/** Remet un fichier déjà en mémoire au navigateur, qui l'enregistre. */
function saveBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  h('a', { href: url, download: fileName }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Télécharge un fichier depuis un bouton ; une erreur s'affiche dans `zone`. */
async function downloadFile(path, fileName, button, zone, status = button) {
  const label = status.textContent;
  button.disabled = true;
  status.textContent = 'Envoi…';
  zone.querySelector('[role="alert"]')?.remove();
  try {
    const res = await api(`${path}${path.includes('?') ? '&' : '?'}name=${encodeURIComponent(fileName)}`);
    saveBlob(await res.blob(), fileName);
  } catch (e) {
    if (e.status !== 401) {
      const notice = h('p', { class: 'field-error', role: 'alert' }, e.message);
      zone.prepend(notice);
      notice.scrollIntoView({ block: 'nearest' });
    }
  }
  button.disabled = false;
  status.textContent = label;
}

// --- Connexion ---

/**
 * Semaine type dessinée à côté du formulaire : un motif fixe, sans donnée d'un compte. Seule
 * la colonne du jour s'éclaire. Pour chaque jour : début et fin des cours, en heures.
 */
const LOGIN_WEEK = [
  ['L', [9.75, 13], [14, 17.25]],
  ['M', [8, 11.25], [11.5, 13], [15.75, 19]],
  ['M', [8, 9.5], [14, 15.5], [15.75, 19]],
  ['J', [8, 9.5], [9.75, 13], [14, 17.25]],
  ['V', [9.75, 11.25], [11.5, 13], [14, 17.25]],
];

function loginWeek() {
  const y = (hour) => 48 + 56 * (hour - 8);
  const today = new Date(`${isoFormat.format(Date.now())}T12:00:00Z`).getUTCDay() - 1; // lundi : 0
  return svg('svg', { viewBox: '0 0 600 640', preserveAspectRatio: 'xMinYMin slice', 'aria-hidden': 'true' },
    svg('path', { d: Array.from({ length: 11 }, (_, i) => `M0 ${y(8 + i)}H600`).join('') }),
    ...LOGIN_WEEK.flatMap(([letter, ...courses], i) => {
      const x = i * 123;
      const lit = i === today;
      return [
        ...(lit ? [svg('rect', { x: x - 7, y: -8, width: 122, height: 660, rx: 6, 'fill-opacity': 0.1 })] : []),
        svg('text', { x: x + 2, y: 28, ...(lit ? { class: 'today' } : {}) }, letter),
        ...courses.map(([from, to], n) => svg('rect', {
          x, y: y(from) + 1, width: 108, height: 56 * (to - from) - 2, rx: 6,
          'fill-opacity': lit ? (n === 1 ? 1 : 0.3) : (n === 1 ? 0.26 : 0.16),
        })),
      ];
    }));
}

// Ce que la fenêtre « Ce qu'on retient, ou pas » promet aux étudiants. À tenir à jour avec
// panel/sessions.ts (durées, contenu d'une session), core/mygesData.ts (cache), index.js
// (journaux), deploy/nginx/panel.conf, core/backups.ts, tasks/agendaFeeds.ts, utils/panelTicket.ts
// et commands/logout.ts. [donnée, combien de temps, détail]
const NEVER_KEPT = [
  ['Ton mot de passe', '', 'Il part une seule fois vers MyGES pour vérifier ton compte, puis il est oublié.'],
  ['Tes documents et les photos', '', 'Ils ne font que passer : rien n\'est écrit sur le serveur.'],
  ['Publicité et mesure d\'audience', '', 'Il n\'y en a pas. Un seul cookie, celui de ta session.'],
];
const KEPT_A_WHILE = [
  ['Tes essais de connexion', '15 min', 'Ton identifiant et ton réseau, en mémoire, pour bloquer les essais en rafale.'],
  ['Tes notes, absences et cours', '1 h au plus', 'Lus sur MyGES et gardés en mémoire, pour ne pas les redemander à chaque page.'],
  ['Ta session', '30 min d\'inactivité', 'Ton nom, ton identifiant, ton numéro MyGES et un jeton d\'accès, en mémoire. 12 h au plus. L\'écran revient ensuite à la connexion.'],
  ['« Rester connecté »', '7 jours environ', 'Si tu coches la case, ta session est aussi écrite sur le serveur, chiffrée. La clé est dans ton cookie : sans lui, le fichier est illisible.'],
  ['Le journal du panel', '14 jours', 'Connexion réussie ou refusée, sans nom ni identifiant.'],
  ['Ton adresse IP', 'En cas d\'erreur', 'Le serveur web ne note pas tes visites. Si une demande échoue, il écrit ton adresse et la page demandée dans son journal d\'erreurs.'],
];
const KEPT_BY_BOT = [
  ['Ton identifiant et ton mot de passe', 'Jusqu\'à /logout', 'Le bot, lui, les garde si tu as fait /login : il lit MyGES à ta place. Ils sont chiffrés, mais l\'hébergeur a la clé. Il retient aussi tes réglages d\'alertes et ce qu\'elles t\'ont déjà signalé.'],
  ['Un mot de passe remplacé', '3 jours environ', 'Le bot garde ses trois dernières copies de secours, une par jour. L\'ancien mot de passe y reste, chiffré, jusqu\'à leur effacement.'],
  ['Ton abonnement calendrier', 'Jusqu\'à sa suppression', 'Si tu en as créé un : tes cours des 12 prochaines semaines et tes rendus, chiffrés. « Supprimer l\'abonnement », sous /panel, les efface.'],
  ['Le lien « Ouvrir le panel »', 'Valable 10 min', 'Ton identifiant et un jeton d\'accès, chiffrés. Ils sont effacés dès que le lien sert, sinon à la création d\'un prochain lien.'],
  ['Le journal du bot', '14 jours', 'Ton pseudo et ton identifiant Discord, les commandes que tu lances et les alertes envoyées. Ni ton mot de passe, ni tes notes.'],
];

function showRetention() {
  const group = (title, rows) => h('section', { class: 'stack kept-group' }, h('h3', {}, title),
    h('dl', { class: 'rows kept' }, rows.map(([name, duration, detail]) => h('div', {},
      h('dt', {}, name),
      duration && h('dd', { class: 'kept-time' }, duration),
      h('dd', { class: 'muted' }, detail)))));
  showDialog('Ce qu\'on retient, ou pas',
    group('Jamais retenu', NEVER_KEPT),
    group('Retenu un moment', KEPT_A_WHILE),
    group('Et le bot Discord ?', KEPT_BY_BOT),
    h('section', { class: 'stack kept-group' }, h('h3', {}, 'Tout effacer'),
      h('p', { class: 'muted small' }, '« Déconnexion » efface ta session du serveur tout de suite. « Mon profil » ferme aussi celles de tes autres appareils : une empreinte de ton compte est alors gardée 30 jours. Sur Discord, /logout supprime tout ce que le bot a retenu, sauf son journal, qui s\'efface au bout de 14 jours.')));
}

/** `failed` : le message dit une panne ou un refus, pas une simple information. */
function showLogin(message = '', failed = false) {
  document.title = 'Connexion | Panel étudiant';
  aliveUntil = 0;
  clearCache();
  bundle?.stop.abort(); // rien ne se télécharge plus pour un compte déconnecté
  setSchoolYear('');
  // Deux places pour un message : sous le champ si c'est la saisie, au-dessus du formulaire
  // sinon. Vides, elles ne prennent pas de place.
  const banner = h('div', { class: 'login-banner', role: 'alert' });
  const error = h('p', { class: 'field-error', id: 'password-error', role: 'alert' });
  const announce = (text, danger) => banner.replaceChildren(
    ...(text ? [h('p', { class: danger ? 'failed' : 'info' }, icon(danger ? 'alert' : 'info'), h('span', {}, text))] : []));
  announce(message, failed);

  const username = h('input', { id: 'username', name: 'username', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', required: true, maxlength: 100 });
  const caps = h('p', { class: 'caps-lock small', role: 'status' });
  // Le remplissage automatique envoie des évènements clavier sans getModifierState.
  const checkCaps = (e) => { caps.textContent = e.getModifierState?.('CapsLock') ? 'Verr. Maj est activé.' : ''; };
  const password = h('input', {
    id: 'password', name: 'password', type: 'password', autocomplete: 'current-password', required: true, maxlength: 200,
    onkeydown: checkCaps, onkeyup: checkCaps, onblur: () => { caps.textContent = ''; },
  });
  const reveal = h('button', { type: 'button', onclick: () => showPassword(password.getAttribute('type') === 'password') });
  const showPassword = (visible) => {
    password.setAttribute('type', visible ? 'text' : 'password');
    reveal.textContent = visible ? 'Masquer' : 'Afficher';
    reveal.setAttribute('aria-label', `${visible ? 'Masquer' : 'Afficher'} le mot de passe`);
  };
  showPassword(false);
  const remember = h('input', { id: 'remember', name: 'remember', type: 'checkbox' });
  const submit = h('button', { type: 'submit', class: 'primary' }, 'Se connecter');
  let refusals = 0;

  const form = h('form', {
    onsubmit: async (event) => {
      event.preventDefault();
      submit.disabled = true;
      submit.textContent = 'Connexion…';
      announce('');
      error.replaceChildren();
      password.removeAttribute('aria-invalid');
      password.removeAttribute('aria-describedby');
      // Masqué avant l'envoi : le navigateur ne le retient pas comme un texte ordinaire.
      showPassword(false);
      try {
        const { name } = await post('/api/login', { username: username.value, password: password.value, remember: remember.checked === true });
        password.value = '';
        showShell(name);
      } catch (e) {
        submit.disabled = false;
        submit.textContent = 'Se connecter';
        if (e.status === 401 || e.status === 400) {
          // 400 : la saisie n'a pas la forme attendue, MyGES n'a rien refusé.
          if (e.status === 401) refusals++;
          const advice = refusals > 1 ? ' Vérifie-les sur le site de MyGES avant de réessayer : trop d\'échecs peuvent bloquer ton compte.' : ' Ce sont ceux de MyGES, pas de Discord.';
          error.replaceChildren(icon('alert'), h('span', {}, e.message + (e.status === 401 ? advice : '')));
          password.setAttribute('aria-invalid', 'true');
          password.setAttribute('aria-describedby', 'password-error');
          password.value = '';
          password.focus();
        } else {
          // Rien ne dit que le mot de passe est faux : il reste, et Entrée suffit pour réessayer.
          announce(e.message, true);
          submit.focus();
        }
      }
    },
  },
  h('div', {}, h('label', { for: 'username' }, 'Identifiant MyGES'), username),
  h('div', {}, h('label', { for: 'password' }, 'Mot de passe'), h('div', { class: 'password' }, password, reveal), caps, error),
  h('div', {},
    h('label', { class: 'check', for: 'remember' }, remember, h('span', {}, 'Rester connecté sur cet appareil')),
    h('p', { class: 'muted small check-hint' }, 'À éviter sur un ordinateur partagé.')),
  submit);

  root.replaceChildren(h('div', { class: 'login' },
    h('div', { class: 'login-side' },
      h('div', { class: 'login-brand' }, h('span', { 'aria-hidden': 'true' }, 'P'), h('h1', {}, 'Panel étudiant')),
      h('p', { class: 'login-pitch' }, 'Ton agenda, tes notes et tes documents au même endroit.'),
      h('div', { class: 'login-week' }, loginWeek())),
    h('main', { class: 'login-pane' }, h('div', { class: 'login-box' },
      h('div', {}, h('h2', {}, 'Connexion'), h('p', { class: 'muted' }, 'Avec ton compte MyGES.')),
      banner,
      form,
      h('p', { class: 'login-bot small' }, h('strong', {}, 'Déjà connecté au bot ?'), ' Tape ', h('code', {}, '/panel'), ' sur Discord : son bouton « Ouvrir le panel » te connecte sans mot de passe.'),
      h('div', { class: 'notice' },
        h('p', {}, 'Service non officiel, sans lien avec MyGES ni le Réseau GES.'),
        h('p', {}, 'Ton mot de passe sert une seule fois à vérifier ton compte auprès de MyGES : il n\'est jamais enregistré.'),
        h('button', { type: 'button', onclick: showRetention }, 'Ce qu\'on retient, ou pas'))))));
  username.focus();
}

// --- Cadre ---

const VIEWS = {
  accueil: { label: 'Accueil', icon: 'home', render: homeView },
  agenda: { label: 'Agenda', icon: 'calendar', render: agendaView },
  notes: { label: 'Notes', icon: 'notes', render: notesView },
  examens: { label: 'Examens', icon: 'exam', render: examsView },
  absences: { label: 'Absences', icon: 'absences', render: absencesView },
  projets: { label: 'Projets', icon: 'flag', render: projectsView },
  documents: { label: 'Documents', icon: 'docs', render: documentsView },
  actualites: { label: 'Actualités', icon: 'news', render: newsView },
  annuaire: { label: 'Annuaire', icon: 'users', render: directoryView },
  evenements: { label: 'Événements', icon: 'star', render: eventsScreen },
  projet: { label: 'Projet', render: projectView, parent: 'projets' },
  profil: { label: 'Mon profil', icon: 'user', render: profileView, parent: 'accueil' },
};

// Sur téléphone, ces écrans sont dans la barre du bas ; les autres, sous « Plus ».
// Sur ordinateur, la barre latérale les range en trois groupes.
const PRIMARY = ['accueil', 'agenda', 'notes', 'projets'];
const MORE = [['Suivi', ['examens', 'absences', 'documents']], ['École', ['actualites', 'evenements', 'annuaire']]];
const SKELETON_DELAY_MS = 150;

let main;
let plus;
let links = {};
let userName = '';
let renderId = 0;
// Chrome et Edge proposent l'installation par cet évènement, à garder pour un clic de l'utilisateur.
let installPrompt = null;
let currentView = '';
let currentPage = '';
// Position de défilement de chaque page : deux projets n'ont pas la même.
const scrolls = {};
// Quand l'écran a été dessiné pour la dernière fois, et l'âge auquel il est redessiné au retour sur
// l'onglet. L'accueil affiche des durées (« dans 1 h 15 ») ; ailleurs, plus tôt ferait perdre pour
// rien une recherche en cours.
let shownAt = 0;
const STALE_MS = 10 * 60_000;
let more = null;

const MAC = /Mac|iPhone|iPad/.test(globalThis.navigator?.platform ?? '');
const setMenu = (open) => plus?.setAttribute('aria-expanded', String(open));

function showShell(name) {
  userName = name;
  main = h('main', {
    id: 'contenu',
    onclick: () => setMenu(false),
    ...onSwipe((step) => { if (currentView === 'agenda') stepAgenda(step); }),
  });
  links = Object.fromEntries(Object.entries(VIEWS).filter(([, view]) => !view.parent).map(([id, view]) => [id, h('a', { href: `#${id}` }, icon(view.icon), h('span', {}, view.label))]));
  const logout = h('button', {
    type: 'button',
    class: 'logout',
    onclick: async () => {
      let failure = null;
      await post('/api/logout').catch((e) => { if (e.status !== 401) failure = e; });
      if (failure) {
        // Le cookie ne s'efface que côté serveur : surtout ne pas faire croire que c'est fait.
        main.querySelector('[role="alert"]')?.remove();
        main.prepend(h('p', { class: 'field-error', role: 'alert' }, `La déconnexion a échoué, ta session reste ouverte. ${failure.message}`));
        window.scrollTo(0, 0);
        return;
      }
      history.replaceState(null, '', location.pathname);
      showLogin();
    },
  }, icon('logout'), h('span', {}, 'Déconnexion'));
  plus = h('button', {
    type: 'button',
    class: 'plus',
    'aria-expanded': 'false',
    'aria-controls': 'plus-menu',
    onclick: () => setMenu(plus.getAttribute('aria-expanded') !== 'true'),
  }, icon('grid'), h('span', {}, 'Plus'));
  const search = h('button', {
    type: 'button',
    class: 'search',
    'aria-label': 'Aller à une page ou une information',
    'aria-keyshortcuts': MAC ? 'Meta+K' : 'Control+K',
    onclick: openPalette,
  }, icon('search'), h('span', { class: 'search-label' }, 'Aller à…'), h('kbd', {}, MAC ? '⌘ K' : 'Ctrl K'));

  root.replaceChildren(h('div', { class: 'shell' },
    h('div', { class: 'side' },
      h('header', { class: 'top' },
        h('span', { class: 'brand' }, 'Panel étudiant'),
        h('a', { class: 'who', href: '#profil', 'aria-label': `Mon profil, ${name}` }, avatar({ id: 'moi', name }), h('span', {}, name)),
        search),
      h('nav', { 'aria-label': 'Navigation' },
        h('p', { class: 'group' }, 'Principal'),
        PRIMARY.map((id) => links[id]),
        plus,
        more = h('div', {
          class: 'more',
          id: 'plus-menu',
          // Tab vers le contenu : le menu ne reste pas ouvert par-dessus.
          onfocusout: (e) => { if (e.relatedTarget && !more.parentNode.contains(e.relatedTarget)) setMenu(false); },
        }, MORE.flatMap(([title, ids]) => [h('p', { class: 'group' }, title), ...ids.map((id) => links[id])]), logout))),
    main));
  render();
}

/**
 * Pastille d'une personne : ses initiales, recouvertes par sa photo si elle se charge.
 * Le nom est toujours écrit à côté : l'image n'apporte rien aux lecteurs d'écran.
 */
function avatar(person) {
  const initials = person.name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]).join('').toUpperCase();
  const photo = person.id && h('img', { src: `/api/photos/${person.id}`, alt: '', loading: 'lazy', decoding: 'async', onerror: () => photo.remove() });
  return h('span', { class: 'avatar', 'aria-hidden': 'true' }, initials, photo);
}

const peopleList = (members) => h('ul', { class: 'people' }, members.map((person) => h('li', {}, avatar(person), h('span', {}, person.name))));

const skeleton = () => h('div', { class: 'skeleton', 'aria-label': 'Chargement' }, h('div'), h('div'), h('div'));

/** Dessine l'écran de l'adresse. `quiet` : le rafraîchir sur place, en gardant l'ancien si la lecture échoue. */
async function render({ quiet = false } = {}) {
  const [route, param, tab] = location.hash.slice(1).split('/');
  const id = VIEWS[route] ? route : 'accueil';
  const active = VIEWS[id].parent ?? id;
  const current = ++renderId;
  if (currentView) scrolls[currentPage] = window.scrollY;
  currentView = id;
  currentPage = location.hash;
  main.setAttribute('data-view', id); // l'agenda s'imprime en paysage
  setMenu(false);
  for (const [key, link] of Object.entries(links)) {
    if (key === active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (PRIMARY.includes(active)) {
    plus.removeAttribute('data-current');
    plus.removeAttribute('aria-current');
  } else {
    plus.setAttribute('data-current', 'true');
    plus.setAttribute('aria-current', 'true'); // la page courante est dans le menu
  }

  const title = h('h1', { tabindex: '-1' }, VIEWS[id].label);
  document.title = `${VIEWS[id].label} | Panel étudiant`;
  // L'écran précédent reste affiché un instant : une réponse rapide ne clignote pas.
  const waiting = setTimeout(() => {
    if (current === renderId && !quiet) main.replaceChildren(title, skeleton());
  }, SKELETON_DELAY_MS);
  try {
    const content = await VIEWS[id].render(title, param, tab);
    if (current !== renderId) return; // l'étudiant a changé de page entre-temps
    clearTimeout(waiting);
    shownAt = Date.now();
    main.replaceChildren(title, ...[content].flat().filter(Boolean));
    const saved = scrolls[currentPage];
    window.scrollTo(0, saved ?? 0);
    title.focus({ preventScroll: true });
  } catch (e) {
    clearTimeout(waiting);
    if (current !== renderId || e.status === 401 || quiet) return;
    main.replaceChildren(title, h('div', { class: 'error', role: 'alert' },
      h('p', {}, e.message),
      h('button', { type: 'button', onclick: render }, 'Réessayer')));
  }
}

/**
 * Bouton d'impression, et la mention qui n'apparaît que sur le papier : un relevé imprimé
 * d'ici ne doit pas passer pour un document de l'école.
 */
const printTools = (label) => [
  h('p', { class: 'print-only small' }, `${userName} · Document non officiel, imprimé depuis le panel étudiant.`),
  h('div', { class: 'toolbar' }, h('button', { type: 'button', onclick: () => window.print() }, label)),
];

const section = (title, ...content) => h('section', { class: 'stack' }, h('h2', {}, title), ...content);
const empty = (text) => h('p', { class: 'empty' }, text);
const unavailable = () => empty('Indisponible pour le moment.');

/** Fenêtre de détail : se ferme avec Échap, le bouton Fermer ou un clic à côté. */
function showDialog(title, ...content) {
  const body = h('div', { class: 'sheet-body' }, content);
  const dialog = h('dialog', {
    class: 'sheet',
    'aria-labelledby': 'dialog-title',
    onclose: () => dialog.remove(),
    onclick: (e) => {
      if (e.target === dialog) dialog.close();
    },
  },
  h('div', { class: 'sheet-head' },
    h('h2', { id: 'dialog-title' }, title),
    h('button', { type: 'button', onclick: () => dialog.close() }, 'Fermer')),
  body);
  root.append(dialog);
  dialog.showModal();
  return { dialog, body };
}

const facts = (rows) => h('dl', { class: 'facts' }, rows.filter(([, value]) => value).flatMap(([label, value]) => [h('dt', {}, label), h('dd', {}, value)]));

function duration(ms) {
  const total = Math.round(ms / 60_000);
  const hours = Math.floor(total / 60);
  return `${hours ? `${hours} h ` : ''}${total % 60 ? `${total % 60} min` : ''}`.trim();
}

/** Pastille de couleur d'un campus. Le nom est toujours écrit à côté : la couleur n'est qu'un repère. */
const swatch = (campus) => h('span', { class: `swatch c-${campus.key}`, 'aria-hidden': 'true' });

const mapsSearch = (address) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
const mapsRoute = (address) => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}`;

/** Carte du campus d'un cours : son nom, son adresse, l'itinéraire. */
function campusCard(campus) {
  const copy = h('button', {
    type: 'button',
    onclick: async () => {
      try {
        await navigator.clipboard.writeText(campus.address);
        copy.textContent = 'Adresse copiée';
      } catch {
        copy.textContent = 'Copie impossible';
      }
    },
  }, 'Copier l\'adresse');
  return h('div', { class: `campus-card c-${campus.key}` },
    h('p', { class: 'campus-name' }, swatch(campus), campus.name),
    campus.address && h('p', { class: 'small' }, campus.address),
    campus.address && h('div', { class: 'toolbar' },
      h('a', { class: 'button primary-link', href: mapsRoute(campus.address), target: '_blank', rel: 'noopener' }, 'Itinéraire'),
      copy));
}

/** Détail d'un cours. `subject` : ses notes, pour un examen dont on cherche la note à viser. */
function showCourse(c, subject = null) {
  const rooms = c.rooms?.filter((r) => r.name) ?? [];
  const { dialog, body } = showDialog(c.name, c.campus && campusCard(c.campus), facts([
    ['Date', day(c.start)],
    ['Horaire', `${time(c.start)} à ${time(c.end)} (${duration(c.end - c.start)})`],
    ['Lieu', c.place],
    ['Étage', [...new Set(rooms.map((r) => r.floor).filter(Boolean))].join(', ')],
    ['Intervenant', c.teacher],
    ['Type', c.type],
    ['Modalité', c.modality],
    ['Période', c.period],
    ['Groupe', c.group],
    ['Effectif', c.students && `${c.students} étudiants`],
    ['Présence', c.signature && 'Signature électronique'],
  ]), c.comment && h('p', { class: 'body-text' }, c.comment));
  if (subject && awaitsExam(subject)) body.append(examGoal(subject));
  if (c.rcId) addCourseExtras(c.rcId, dialog, body);
}

/** Ouvre dans Documents les supports d'une matière ; `year` vide pour l'année en cours. */
function openSupports(rcId, year = '') {
  setSchoolYear(year);
  openFolder = rcId;
  location.hash = '#documents';
}

/** Supports et syllabus de la matière, ajoutés dès qu'ils sont là : la fenêtre s'ouvre sans attendre. */
async function addCourseExtras(rcId, dialog, body, year = '') {
  const [sources, syllabus] = await Promise.all([
    load(year ? `/api/documents?year=${year}` : '/api/documents').catch(() => []),
    load(`/api/courses/${rcId}/syllabus`).catch(() => null),
  ]);
  if (!dialog.isConnected) return;
  if (sources.some((source) => source.id === rcId)) {
    body.append(h('button', {
      type: 'button',
      onclick: () => {
        dialog.close();
        openSupports(rcId, year);
      },
    }, 'Voir les supports de cours'));
  }
  if (!syllabus) return;
  const parts = [
    syllabus.evaluation.length > 0 && section('Évaluation', h('p', {}, syllabus.evaluation.join(', '))),
    syllabus.criteria && section('Critères', h('p', { class: 'body-text' }, syllabus.criteria)),
    syllabus.prerequisite && section('Prérequis', h('p', { class: 'body-text' }, syllabus.prerequisite)),
    syllabus.plan && section('Programme', h('p', { class: 'body-text' }, syllabus.plan)),
    syllabus.sessions.length > 0 && h('details', {}, h('summary', {}, plural(syllabus.sessions.length, 'séance')),
      h('ol', { class: 'sessions' }, syllabus.sessions.map((text) => h('li', {}, text)))),
  ].filter(Boolean);
  body.append(...parts);
}

// En jours de calendrier, heure de Paris : un cours à 14 h vu à 10 h a lieu aujourd'hui.
const calendarDay = (t) => Date.parse(isoFormat.format(t)) / DAY;

function relative(date) {
  const days = calendarDay(date) - calendarDay(Date.now());
  if (days <= 0) return 'aujourd\'hui';
  return days === 1 ? 'demain' : `dans ${days} jours`;
}

/** Barre d'avancement. Le nombre d'étapes est toujours écrit à côté. */
const progressBar = (done, total) => withVars(h('span', { class: 'bar plain', 'aria-hidden': 'true' }, h('span', { class: 'bar-fill' })), { '--value': total ? done / total : 0 });

const stepsPassed = (p) => `${p.stepsDone} ${p.stepsDone > 1 ? 'étapes passées' : 'étape passée'} sur ${p.stepsTotal}`;

function deadlineRow(p) {
  const soon = p.date !== null && p.date - Date.now() <= 3 * DAY;
  return h('li', {}, h('a', { class: 'course', href: `#projet/${p.id}` },
    h('span', { class: 'grow' },
      h('span', { class: 'line name' }, p.practical && h('span', { class: 'tag' }, 'TP'), p.practical && ' ', p.name),
      p.course && h('span', { class: 'line small muted' }, p.course),
      p.date !== null && p.stepsTotal > 0 && h('span', { class: 'line muted small' }, stepsPassed(p)),
      p.date !== null && p.stepsTotal > 0 && progressBar(p.stepsDone, p.stepsTotal),
      p.date !== null && p.group === null && h('span', { class: 'line small danger' }, 'Pas encore de groupe')),
    h('span', { class: 'end small' },
      p.date === null
        ? [h('span', { class: 'line muted' }, 'Terminé'), p.last > 0 && h('span', { class: 'line muted' }, shortFormat.format(p.last))]
        : [h('span', { class: `line ${soon ? 'danger' : ''}` }, relative(p.date)), h('span', { class: 'line muted' }, deadline(p.date))])));
}

/** Carte d'un projet en cours : mêmes zones, à la même place, d'une carte à l'autre. */
function projectCard(p) {
  const soon = p.date - Date.now() <= 3 * DAY;
  return h('li', {}, h('a', { class: 'project-card', href: `#projet/${p.id}` },
    h('span', { class: 'card-top small' },
      h('span', { class: 'kind' }, p.practical ? 'TP' : 'Projet'),
      h('span', { class: `due${soon ? ' soon' : ''}` }, capitalize(relative(p.date)))),
    h('span', { class: 'card-title' }, p.name),
    p.course && h('span', { class: 'card-course muted small' }, p.course),
    h('span', { class: 'card-foot' },
      h('span', { class: 'line small' }, `${p.type}, ${deadline(p.date)}`),
      p.stepsTotal > 0 && progressBar(p.stepsDone, p.stepsTotal),
      p.stepsTotal > 0 && h('span', { class: 'line small muted' }, stepsPassed(p)),
      p.group === null
        ? h('span', { class: 'line small danger' }, 'Pas encore de groupe')
        : h('span', { class: 'line small muted' }, p.group))));
}

// --- Écrans ---

/** Lignes d'un bloc de l'accueil ; un bloc en panne le dit au lieu de disparaître. */
const homeBlock = (title, items, row, emptyText, link) => section(title,
  !items ? unavailable() : items.length ? h('ul', { class: 'rows' }, items.map(row)) : empty(emptyText),
  items && link);

function showEvent(event) {
  const open = event.subscribeUntil && event.subscribeUntil >= Date.now();
  showDialog(event.title, facts([
    ['Date', day(event.date)],
    ['Heure', time(event.date)],
    ['Lieu', event.location],
    ['Type', event.type],
    ['Organisateur', event.organizer],
    ['Inscription', event.subscribed ? 'Tu es inscrit' : open ? `Sur MyGES, jusqu'au ${shortFormat.format(event.subscribeUntil)}` : ''],
  ]), event.description && h('p', { class: 'body-text' }, event.description));
}

const eventRow = (event) => h('li', {}, h('button', { type: 'button', class: 'course', onclick: () => showEvent(event) },
  h('span', { class: 'grow' },
    h('span', { class: 'line name' }, event.title),
    event.location && h('span', { class: 'line muted small' }, event.location),
    event.subscribed && h('span', { class: 'line small ok' }, 'Tu es inscrit')),
  h('span', { class: 'end small' }, h('span', { class: 'line' }, shortFormat.format(event.date)), h('span', { class: 'line muted' }, time(event.date)))));

let eventTab = 'avenir';

async function eventsScreen() {
  const { upcoming, past } = await load('/api/evenements');
  if (!upcoming.length && !past.length) return empty('Aucun événement pour le moment.');
  const list = h('div', { class: 'stack' });
  const show = () => {
    const events = eventTab === 'avenir' ? upcoming : past;
    const months = new Map();
    for (const event of events) {
      const key = capitalize(monthFormat.format(event.date));
      months.set(key, [...(months.get(key) ?? []), event]);
    }
    list.replaceChildren(...(events.length
      ? [...months].map(([month, items]) => h('section', { class: 'stack' }, h('h3', { class: 'day-title' }, `${month} (${items.length})`), h('ul', { class: 'rows' }, items.map(eventRow))))
      : [empty(eventTab === 'avenir' ? 'Aucun événement à venir.' : 'Aucun événement passé.')]));
  };
  show();
  return [
    filterChips('Filtrer les événements', [['avenir', `À venir (${upcoming.length})`], ['passes', `Passés (${past.length})`]], eventTab, (id) => { eventTab = id; show(); }),
    list,
  ];
}

// --- Accueil ---

const weekdayShort = new Intl.DateTimeFormat('fr-FR', { ...paris, weekday: 'short' });
const dayNumber = new Intl.DateTimeFormat('fr-FR', { ...paris, day: 'numeric' });
const shortWeekday = (t) => capitalize(weekdayShort.format(t).replace('.', ''));
const MINUTE = 60_000;

/** « 1 h 15 » ou « 50 min », jamais vide même à quelques secondes de l'échéance. */
const inTime = (ms) => duration(Math.max(ms, MINUTE));

/** Campus d'un cours : couleur et nom écrit. */
const campusChip = (campus) => h('span', { class: `chip c-${campus.key}` }, swatch(campus), campus.name);

/** La salle, sans le campus que la pastille écrit déjà : « Salle 12 (Nation 1) » devient « Salle 12 ». */
function room(c) {
  const name = c.campus ? c.place.replace(` (${c.campus.name})`, '') : c.place;
  return name === c.campus?.name ? '' : name;
}

/** Le cours qui suit, avec la pause qui l'en sépare s'ils tombent le même jour. */
function thenLine(after, then) {
  if (isoFormat.format(after.end) !== isoFormat.format(then.start)) {
    const days = calendarDay(then.start) - calendarDay(Date.now());
    return `Ensuite : ${then.name}, ${days <= 1 ? relative(then.start) : day(then.start).toLowerCase()} à ${time(then.start)}`;
  }
  const gap = then.start - after.end;
  return `Ensuite : ${then.name} à ${time(then.start)}${gap >= 15 * MINUTE ? `, après ${duration(gap)} de pause` : ''}`;
}

/** Ce qu'il faut savoir tout de suite : le cours en cours, le suivant, ou pourquoi il n'y en a pas. */
function homeHero(courses, todays, now) {
  if (!courses) {
    return h('div', { class: 'hero down' },
      h('p', { class: 'name' }, 'Les cours sont indisponibles pour le moment.'),
      h('button', { type: 'button', onclick: () => { cache.delete('/api/home'); render(); } }, 'Réessayer'));
  }
  const next = courses[0];
  if (!next) return h('p', { class: 'hero' }, 'Aucun cours dans les 6 prochaines semaines.');
  const live = next.start <= now;
  const today = isoFormat.format(next.start) === isoFormat.format(now);
  const wait = inTime(next.start - now);
  let label = `Cours en cours, jusqu'à ${time(next.end)}`;
  if (!live && today) label = todays.some((c) => c.end <= now) ? `Pause, prochain cours dans ${wait}` : `Prochain cours, dans ${wait}`;
  if (!live && !today) label = `${todays.length ? 'Journée terminée. ' : 'Pas de cours aujourd\'hui. '}Prochain cours, ${relative(next.start)}`;
  const meta = [live ? '' : `${today ? 'Aujourd\'hui' : day(next.start)} à ${time(next.start)}`, room(next), next.teacher].filter(Boolean).join(' · ');
  return h('button', { type: 'button', class: `hero${live ? ' live' : ''}`, onclick: () => showCourse(next) },
    h('span', { class: 'hero-top' }, h('span', {}, label), next.campus && campusChip(next.campus)),
    h('span', { class: 'name' }, next.name),
    (meta || next.exam) && h('span', { class: 'hero-meta' }, meta, next.exam && h('span', { class: 'tag' }, 'Examen')),
    live && withVars(h('span', { class: 'pbar', 'aria-hidden': 'true' }, h('span', { class: 'bar-fill' })), { '--value': (now - next.start) / (next.end - next.start) }),
    live && h('span', { class: 'hero-foot num' }, h('span', {}, time(next.start)), h('span', {}, `Reste ${inTime(next.end - now)}`), h('span', {}, time(next.end))),
    courses[1] && h('span', { class: 'hero-then' }, thenLine(next, courses[1])));
}

/** La journée en frise : horaires, pauses, cours en cours repéré, cours finis marqués. */
function todaySection(todays, now) {
  if (!todays.length) return null;
  const items = todays.flatMap((c, i) => {
    const gap = i ? c.start - todays[i - 1].end : 0;
    const live = c.start <= now && now < c.end;
    const over = c.end <= now;
    const where = [room(c), c.teacher].filter(Boolean).join(' · ');
    return [
      gap >= 10 * MINUTE && h('li', { class: 'flow-gap' }, `Pause, ${duration(gap)}`),
      h('li', { class: `flow-item${live ? ' live' : ''}${over ? ' over' : ''}` },
        h('span', { class: 'flow-time num' }, h('b', {}, time(c.start)), h('span', { class: 'muted' }, time(c.end))),
        h('span', { class: `flow-dot${c.campus ? ` c-${c.campus.key}` : ''}`, 'aria-hidden': 'true' }),
        h('button', { type: 'button', class: 'flow-body', onclick: () => showCourse(c) },
          h('span', { class: 'flow-name' }, c.name, live && h('span', { class: 'tag live-tag' }, 'En cours'), over && h('span', { class: 'tag' }, 'Terminé'), c.exam && h('span', { class: 'tag exam' }, 'Examen')),
          (c.campus || where) && h('span', { class: 'flow-meta' }, c.campus && campusChip(c.campus), where && h('span', { class: 'muted' }, where)),
          live && withVars(h('span', { class: 'mini', 'aria-hidden': 'true' }, h('span', { class: 'bar-fill' })), { '--value': (now - c.start) / (c.end - c.start) }))),
    ];
  });
  return section(`Aujourd'hui, ${todays.length} cours`, h('ol', { class: 'flow' }, items));
}

/** Quatre chiffres. Ce qui est en retard ou sous 10 est en rouge, écrit et marqué d'une icône. */
function statTiles(data, courses) {
  const semester = data.semester;
  const average = semester?.average ?? semester?.provisional ?? null;
  const soonest = data.deadlines?.reduce((first, p) => (first === null || p.date < first ? p.date : first), null) ?? null;
  const tile = (name, label, value, href, { unit, note, bad, gauge } = {}) => h('li', {}, h('a', { class: `tile${bad ? ' bad' : ''}`, href },
    h('span', { class: 'tile-label' }, icon(name), label),
    h('span', { class: 'tile-value num' }, value, unit && h('small', {}, unit)),
    gauge !== undefined && withVars(h('span', { class: 'gauge', 'aria-hidden': 'true' }, h('span', { class: 'gauge-fill' }), h('span', { class: 'gauge-mark' })), { '--value': Math.min(Math.max(gauge, 0), 1) }),
    note && h('span', { class: 'tile-note' }, bad && icon('alert'), note)));
  const tiles = [
    average !== null && tile('notes', semester.average === null ? 'Moyenne provisoire' : 'Moyenne', grade(average), '#notes', { unit: '/20', gauge: average / 20, bad: average < 10, note: average < 10 ? `Sous 10 de ${grade(10 - average)}` : '' }),
    data.absences && tile('absences', 'Absences non justifiées', String(data.absences.unjustified), '#absences', { bad: data.absences.unjustified > 0, note: `${data.absences.total} au total` }),
    data.deadlines && tile('flag', 'Projets en cours', String(data.deadlines.length), '#projets', { note: soonest === null ? '' : `Prochain rendu ${relative(soonest)}` }),
    courses && tile('calendar', 'Cours à venir', String(courses.length), '#agenda', { note: 'D\'ici 6 semaines' }),
  ].filter(Boolean);
  return tiles.length ? h('ul', { class: 'tiles', 'aria-label': 'Chiffres du semestre' }, tiles) : null;
}

/** Une échéance : sa date, son nom, ce qu'elle est, et dans combien de temps. `foot` : une seconde ligne, hors du bouton. */
function dueRow({ date, title, meta, campus, href, open, foot }) {
  const soon = date - Date.now() <= 3 * DAY;
  const content = [
    h('span', { class: 'date-chip num' }, h('span', {}, shortWeekday(date)), h('b', {}, dayNumber.format(date))),
    h('span', { class: 'grow' },
      h('span', { class: 'line name' }, title),
      h('span', { class: 'line small muted' }, meta.join(' · '), campus && ' ', campus && campusChip(campus))),
    h('span', { class: `rel${soon ? ' hot' : ''}` }, capitalize(relative(date))),
  ];
  return h('li', { class: foot && 'footed' }, href ? h('a', { class: 'course', href }, content) : h('button', { type: 'button', class: 'course', onclick: open }, content), foot);
}

/** Le prochain examen (sous 14 jours) et les rendus, dans l'ordre des dates. */
function dueSection(data, courses, now) {
  const exam = courses?.find((c) => c.exam && c.start - now <= 14 * DAY);
  const rows = [
    exam && { date: exam.start, row: dueRow({ date: exam.start, title: exam.name, meta: ['Examen', time(exam.start)], campus: exam.campus, open: () => showCourse(exam) }) },
    ...(data.deadlines ?? []).slice(0, 3).map((p) => ({ date: p.date, row: dueRow({ date: p.date, title: p.name, meta: [p.practical ? 'TP' : p.type, deadline(p.date)], href: `#projet/${p.id}` }) })),
  ].filter(Boolean).sort((a, b) => a.date - b.date);
  return section('Échéances',
    !data.deadlines && !exam ? unavailable() : rows.length ? h('ul', { class: 'rows dues' }, rows.map((r) => r.row)) : empty('Rien à rendre pour le moment.'),
    h('div', { class: 'toolbar' },
      data.deadlines && h('a', { href: '#projets', class: 'small' }, 'Tous les projets'),
      exam && h('a', { href: '#examens', class: 'small' }, 'Tous les examens')));
}

/**
 * Cinq jours à partir d'aujourd'hui, week-ends vides sautés : combien de cours, un examen,
 * un rendu. Un appui ouvre la semaine de ce jour dans l'agenda.
 */
function nextDaysSection(courses, deadlines, now) {
  // Agenda en panne : « Sans cours » serait faux, et le hero le dit déjà.
  if (!courses) return null;
  const days = new Map();
  const entry = (key) => {
    if (!days.has(key)) days.set(key, { count: 0, exam: false, due: false });
    return days.get(key);
  };
  for (const c of courses) {
    const e = entry(isoFormat.format(c.start));
    e.count++;
    e.exam ||= c.exam;
  }
  for (const p of deadlines ?? []) entry(isoFormat.format(p.date)).due = true;
  // Midi : ajouter des jours entiers reste dans le bon jour au changement d'heure.
  const noon = Date.parse(`${isoFormat.format(now)}T12:00:00`);
  const cells = [];
  for (let i = 0; i < 21 && cells.length < 5; i++) {
    const t = noon + i * DAY;
    const key = isoFormat.format(t);
    const weekend = [0, 6].includes(new Date(`${key}T12:00:00Z`).getUTCDay());
    if (i > 0 && weekend && !days.has(key)) continue;
    cells.push({ t, key, today: i === 0, ...days.get(key) });
  }
  return section('Prochains jours', h('ul', { class: 'ahead' }, cells.map(({ t, key, today, count, exam, due }) => h('li', {},
    h('a', {
      class: `ahead-day${today ? ' today' : ''}`,
      href: '#agenda',
      'aria-current': today ? 'date' : null,
      onclick: () => { agendaWeek = key; agendaMode = 'semaine'; delete scrolls['#agenda']; },
    },
    h('span', { class: 'ahead-name' }, shortWeekday(t)),
    h('b', { class: 'ahead-num num' }, dayNumber.format(t)),
    h('span', { class: 'small' }, count ? `${count} cours` : 'Sans cours'),
    exam && h('span', { class: 'flag exam' }, 'Examen'),
    due && h('span', { class: 'flag rendu' }, 'Rendu'))))));
}

/** Une phrase pour la journée : cours restants, examen et rendus sous 7 jours. */
function daySummary(data, courses, todays, now) {
  const parts = [];
  if (courses) {
    const left = todays.filter((c) => c.end > now).length;
    if (!todays.length) parts.push('Pas de cours aujourd\'hui');
    else if (!left) parts.push('Journée terminée');
    else if (left < todays.length) parts.push(`Encore ${left} cours aujourd'hui`);
    else parts.push(`${left} cours aujourd'hui${todays[0].start > now ? `, le premier à ${time(todays[0].start)}` : ''}`);
  }
  const exam = courses?.find((c) => c.exam && c.start - now <= 7 * DAY);
  if (exam) parts.push(`examen ${relative(exam.start)}`);
  const due = (data.deadlines ?? []).filter((p) => p.date - now <= 7 * DAY);
  if (due.length === 1) parts.push(`rendu ${relative(due[0].date)}`);
  if (due.length > 1) parts.push(`${due.length} rendus cette semaine`);
  return parts.length ? `${capitalize(parts.join(', '))}.` : '';
}

const newsStrip = (news) => section('Actualités',
  !news ? unavailable() : news.length
    ? h('ul', { class: 'news-grid' }, news.map((n) => h('li', {}, h('a', { class: 'news-card', href: '#actualites' },
      h('span', { class: 'name' }, n.title),
      n.date && h('span', { class: 'muted small' }, dateFormat.format(n.date))))))
    : empty('Aucune actualité.'),
  news && h('a', { href: '#actualites', class: 'small' }, 'Toutes les actualités'));

async function homeView(title) {
  const data = await load('/api/home');
  title.textContent = `Bonjour ${userName.split(' ')[0]}`;
  const now = Date.now();
  const todayKey = isoFormat.format(now);
  const courses = data.courses?.filter((c) => c.end > now) ?? null;
  const todays = data.courses?.filter((c) => isoFormat.format(c.start) === todayKey) ?? [];
  const summary = daySummary(data, courses, todays, now);

  return [
    h('div', { class: 'stack' }, h('p', { class: 'muted' }, day(now)), summary && h('p', { class: 'day-summary' }, summary)),
    // Deux colonnes dès 1100 px, une seule en dessous : l'ordre du document est celui de l'écran.
    h('div', { class: 'dash' },
      h('div', { class: 'dash-col' }, homeHero(courses, todays, now), todaySection(todays, now)),
      h('div', { class: 'dash-col' }, statTiles(data, courses), dueSection(data, courses, now), nextDaysSection(data.courses, data.deadlines, now)),
      homeBlock('Événements', data.events, eventRow, 'Aucun événement à venir.', h('a', { href: '#evenements', class: 'small' }, 'Tous les événements')),
      newsStrip(data.news)),
  ];
}

let agendaWeek = '';
let agendaStart = 0;

// Midi le lundi : ajouter 7 jours reste dans la bonne semaine au changement d'heure.
const weekAt = (days) => isoFormat.format(agendaStart + days * DAY + DAY / 2);

function goToWeek(week) {
  agendaWeek = week;
  delete scrolls[currentPage];
  render();
}

const stepWeek = (days) => goToWeek(weekAt(days));

let agendaMode = 'semaine';
let agendaMonth = '';

function shiftMonth(month, delta) {
  const [year, index] = month.split('-').map(Number);
  const date = new Date(Date.UTC(year, index - 1 + delta, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

function goToMonth(month) {
  agendaMonth = month;
  delete scrolls[currentPage];
  render();
}

function stepAgenda(direction) {
  if (agendaMode === 'mois') goToMonth(shiftMonth(agendaMonth, direction));
  else stepWeek(7 * direction);
}

/** Calculs en UTC : un mois de calendrier ne dépend ni du fuseau ni du changement d'heure. */
const monthTitle = new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', month: 'long', year: 'numeric' });
const dayTitle = new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });
const WEEKDAYS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];

async function monthView() {
  const month = agendaMonth || isoFormat.format(Date.now()).slice(0, 7);
  agendaMonth = month;
  const data = await load(`/api/agenda?month=${month}`);
  const [year, index] = month.split('-').map(Number);
  const first = new Date(Date.UTC(year, index - 1, 1));
  const total = new Date(Date.UTC(year, index, 0)).getUTCDate();
  const offset = (first.getUTCDay() + 6) % 7;
  const today = isoFormat.format(Date.now());
  const count = Object.values(data.days).reduce((sum, day) => sum + day.count, 0);

  const cell = (number) => {
    const key = `${month}-${String(number).padStart(2, '0')}`;
    const info = data.days[key];
    const label = `${dayTitle.format(new Date(Date.UTC(year, index - 1, number)))}, ${info ? `${info.count} cours${info.exam ? ', avec examen' : ''}` : 'aucun cours'}`;
    return h('td', {}, h('button', {
      type: 'button',
      class: `day${info ? ' has-courses' : ''}${key === today ? ' today' : ''}`,
      'aria-label': label,
      onclick: () => {
        agendaMode = 'semaine';
        goToWeek(key);
      },
    },
    h('span', { class: 'day-number' }, String(number)),
    info && h('span', { class: 'day-count' }, `${info.count} cours`),
    info?.exam && h('span', { class: 'day-exam' }, 'Exam.')));
  };

  const cells = [...Array.from({ length: offset }, () => h('td', {})), ...Array.from({ length: total }, (_, i) => cell(i + 1))];
  while (cells.length % 7) cells.push(h('td', {}));
  const rows = [];
  for (let i = 0; i < cells.length; i += 7) rows.push(h('tr', {}, cells.slice(i, i + 7)));

  return [
    section(capitalize(monthTitle.format(first)),
      h('div', { class: 'toolbar' },
        h('button', { type: 'button', onclick: () => goToMonth(shiftMonth(month, -1)) }, 'Précédent'),
        h('button', { type: 'button', onclick: () => goToMonth(isoFormat.format(Date.now()).slice(0, 7)) }, 'Ce mois-ci'),
        h('button', { type: 'button', onclick: () => goToMonth(shiftMonth(month, 1)) }, 'Suivant'))),
    h('p', { class: 'muted' }, count ? `${count} cours ce mois-ci. Choisis un jour pour voir sa semaine.` : 'Aucun cours ce mois-ci.'),
    !count && data.next && h('div', { class: 'toolbar' }, h('button', { type: 'button', onclick: () => goToMonth(isoFormat.format(data.next).slice(0, 7)) }, `Prochain cours : ${shortFormat.format(data.next)}`)),
    h('table', { class: 'month' },
      h('thead', {}, h('tr', {}, WEEKDAYS.map((name) => h('th', { scope: 'col' }, name)))),
      h('tbody', {}, rows)),
  ];
}

/** Export vers le calendrier du téléphone ou de Google Agenda. */
function agendaExport() {
  const zone = h('section', { class: 'stack screen-only' });
  const button = h('button', { type: 'button', onclick: () => downloadFile('/api/agenda.ics', 'emploi-du-temps.ics', button, zone) }, 'Télécharger le fichier .ics');
  zone.append(
    h('h2', {}, 'Dans ton calendrier'),
    h('p', { class: 'muted small body-text' }, 'Les 12 prochaines semaines, à importer dans Google Agenda ou le calendrier de ton téléphone. C\'est une copie : réimporte-la si ton agenda change.'),
    h('p', { class: 'muted small body-text' }, 'Pour un calendrier qui se met à jour tout seul, avec tes rendus en plus : la commande /panel sur Discord, bouton « Mon lien d\'abonnement ».'),
    h('div', { class: 'toolbar' }, button));
  return zone;
}

async function agendaView() {
  const switcher = filterChips('Affichage de l\'agenda', [['semaine', 'Semaine'], ['mois', 'Mois']], agendaMode, (id) => {
    agendaMode = id;
    // Le mois suit la semaine affichée : on ne perd pas sa place en changeant de vue.
    if (id === 'mois' && agendaStart) agendaMonth = isoFormat.format(agendaStart + DAY / 2).slice(0, 7);
    delete scrolls[currentPage];
    render();
  });
  const content = agendaMode === 'mois' ? await monthView() : await weekView();
  return [switcher, ...content, ...printTools(agendaMode === 'mois' ? 'Imprimer le mois' : 'Imprimer la semaine'), agendaExport()];
}

async function weekView() {
  const data = await load(`/api/agenda${agendaWeek ? `?week=${agendaWeek}` : ''}`);
  agendaStart = data.start;
  load(`/api/agenda?week=${weekAt(7)}`).catch(() => {}); // la semaine suivante sera immédiate
  const days = new Map();
  for (const c of data.courses) {
    const key = isoFormat.format(c.start);
    days.set(key, [...(days.get(key) ?? []), c]);
  }
  const content = [
    !days.size && h('div', { class: 'toolbar' },
      h('p', { class: 'muted' }, 'Aucun cours cette semaine.'),
      data.next && h('button', { type: 'button', onclick: () => goToWeek(isoFormat.format(data.next)) }, `Prochain cours : ${shortFormat.format(data.next)}`)),
    campusLegend(data.courses),
    weekGrid(data, days),
  ];
  return [
    section(`Semaine du ${shortFormat.format(data.start + DAY / 2)} au ${shortFormat.format(data.start + 6 * DAY + DAY / 2)}`,
      h('div', { class: 'toolbar' },
        h('button', { type: 'button', onclick: () => stepWeek(-7) }, 'Précédente'),
        h('button', { type: 'button', onclick: () => goToWeek('') }, 'Cette semaine'),
        h('button', { type: 'button', onclick: () => stepWeek(7) }, 'Suivante'))),
    ...content,
  ];
}

const clockFormat = new Intl.DateTimeFormat('fr-FR', { ...paris, hour: 'numeric', minute: 'numeric', hourCycle: 'h23' });
const weekdayFormat = new Intl.DateTimeFormat('fr-FR', { ...paris, weekday: 'short', day: 'numeric' });

/** Minutes écoulées depuis minuit, heure de Paris. */
function minutes(t) {
  const parts = Object.fromEntries(clockFormat.formatToParts(t).map((p) => [p.type, p.value]));
  return Number(parts.hour) * 60 + Number(parts.minute);
}

const withVars = (el, vars) => {
  for (const [name, value] of Object.entries(vars)) el.style.setProperty(name, String(value));
  return el;
};

/** Répartit les cours simultanés côte à côte, chacun sur une « voie » de la colonne. */
function laneLayout(courses) {
  const placed = [];
  let group = [];
  let groupEnd = 0;
  const flush = () => {
    const lanes = Math.max(...group.map((item) => item.lane)) + 1;
    placed.push(...group.map((item) => ({ ...item, lanes })));
    group = [];
    groupEnd = 0;
  };
  for (const course of [...courses].sort((a, b) => a.start - b.start || b.end - a.end)) {
    if (group.length && course.start >= groupEnd) flush();
    const taken = new Set(group.filter((item) => item.course.end > course.start).map((item) => item.lane));
    let lane = 0;
    while (taken.has(lane)) lane++;
    group.push({ course, lane });
    groupEnd = Math.max(groupEnd, course.end);
  }
  if (group.length) flush();
  return placed;
}

// Échelle en pixels par minute : assez haute pour que le cours le plus court reste
// lisible, sans étirer inutilement une semaine de longs cours.
const DEFAULT_FIRST_HOUR = 8;
const DEFAULT_LAST_HOUR = 18;
const MIN_SCALE = 0.8;
const MAX_SCALE = 1.5;
const READABLE_HEIGHT = 90; // deux lignes de nom, l'horaire et la salle

/** Campus de la semaine, dans l'ordre où ils apparaissent : nom, et adresse vers le plan. */
function campusLegend(courses) {
  const seen = new Map();
  for (const c of courses) if (c.campus && !seen.has(c.campus.key + c.campus.name)) seen.set(c.campus.key + c.campus.name, c.campus);
  if (!seen.size) return null;
  return h('ul', { class: 'campus-legend', 'aria-label': 'Campus de la semaine' }, [...seen.values()].map((campus) => h('li', {},
    swatch(campus),
    h('span', {},
      h('span', { class: 'campus-name' }, campus.name),
      campus.address
        ? h('a', { class: 'campus-address', href: mapsSearch(campus.address), target: '_blank', rel: 'noopener' }, campus.address)
        : campus.key === 'distanciel' && h('span', { class: 'campus-address muted' }, 'En ligne')))));
}

/** Grille de la semaine, à toutes les largeurs : une colonne par jour, cours placés selon l'heure. */
function weekGrid(data, days) {
  const noon = (i) => data.start + i * DAY + DAY / 2;
  const keys = Array.from({ length: 7 }, (_, i) => isoFormat.format(noon(i)));
  const shown = keys.map((key, i) => ({ key, i })).filter(({ key, i }) => i < 5 || days.has(key));
  // La grille s'arrête aux heures de cours réelles : la hauteur sert au texte, pas au vide.
  const hasCourses = data.courses.length > 0;
  const first = hasCourses ? Math.min(...data.courses.map((c) => Math.floor(minutes(c.start) / 60))) : DEFAULT_FIRST_HOUR;
  const last = hasCourses ? Math.max(...data.courses.map((c) => Math.ceil(minutes(c.end) / 60))) : DEFAULT_LAST_HOUR;
  const shortest = Math.min(...data.courses.map((c) => (c.end - c.start) / 60_000));
  const scale = hasCourses ? Math.min(MAX_SCALE, Math.max(MIN_SCALE, READABLE_HEIGHT / shortest)) : MIN_SCALE;
  const now = Date.now();
  const today = isoFormat.format(now);
  const nowMinutes = minutes(now);
  const hours = Array.from({ length: last - first }, (_, i) => first + i);

  const block = ({ course: c, lane, lanes }) => withVars(
    h('button', {
      type: 'button',
      class: `event${c.campus ? ` c-${c.campus.key}` : ''}${c.exam ? ' exam' : ''}${c.place === 'Distanciel' ? ' remote' : ''}`,
      title: [c.name, c.place, c.teacher].filter(Boolean).join(', '),
      onclick: () => showCourse(c),
    },
    c.exam && h('span', { class: 'exam-tag' }, 'Examen'),
    h('span', { class: 'name' }, c.name),
    h('span', { class: 'meta hours' }, `${time(c.start)} à ${time(c.end)}`),
    whereLine(c)),
    { '--start': minutes(c.start) - first * 60, '--length': (c.end - c.start) / 60_000, '--lane': lane, '--lanes': lanes },
  );

  const column = ({ key }) => h('div', { class: 'week-day', 'data-today': key === today ? 'true' : null },
    laneLayout(days.get(key) ?? []).map(block),
    key === today && nowMinutes >= first * 60 && nowMinutes <= last * 60
      && withVars(h('div', { class: 'now', 'aria-hidden': 'true' }), { '--start': nowMinutes - first * 60 }));

  return withVars(h('div', { class: 'week' },
    h('div'),
    shown.map(({ key, i }) => h('div', { class: 'week-head', 'aria-current': key === today ? 'date' : null }, capitalize(weekdayFormat.format(noon(i))))),
    h('div', { class: 'week-hours' }, hours.map((hour) => h('div', { class: 'small muted num' }, `${hour} h`))),
    shown.map(column)),
  { '--days': shown.length, '--hours': hours.length, '--scale': scale });
}

/** Où a lieu un cours : le campus, en couleur, puis la salle (masquée quand la place manque). */
function whereLine(c) {
  const rooms = (c.rooms ?? []).map((r) => r.name).filter(Boolean).join(', ');
  if (!c.campus) return c.place && h('span', { class: 'meta where' }, c.place);
  return h('span', { class: 'meta where' },
    h('span', { class: 'campus-name' }, c.campus.name),
    rooms && c.campus.key !== 'distanciel' ? h('span', { class: 'room' }, ` · ${rooms}`) : null);
}

const gradeText = (v) => String(v).replace('.', ',');

/** Moyenne affichée : la définitive, sinon celle du contrôle continu. */
const subjectValue = (subject) => subject.average ?? subject.ccAverage;

/** Barre sur 20, avec un repère à 10. La note est toujours écrite à côté : la couleur n'est qu'un appui. */
function gradeBar(value, provisional) {
  const state = `${provisional ? ' provisional' : ''}${value < 10 ? ' low' : ''}`;
  return withVars(h('span', { class: `bar${state}`, 'aria-hidden': 'true' }, h('span', { class: 'bar-fill' })), { '--value': Math.min(value, 20) / 20 });
}

const NOTE_SORTS = {
  basse: { label: 'Moyennes les plus basses', compare: (a, b) => (subjectValue(a) ?? 21) - (subjectValue(b) ?? 21) },
  matiere: { label: 'Matière, de A à Z', compare: (a, b) => a.name.localeCompare(b.name, 'fr') },
  haute: { label: 'Meilleures moyennes', compare: (a, b) => (subjectValue(b) ?? -1) - (subjectValue(a) ?? -1) },
  ects: { label: 'Plus de crédits ECTS', compare: (a, b) => (b.ects ?? 0) - (a.ects ?? 0) },
};

let noteSort = 'basse';

// Sans matière déjà notée pour l'estimer, moitié contrôle continu, moitié examen.
const DEFAULT_EXAM_SHARE = 50;

/**
 * Part de l'examen dans la moyenne, en %, déduite des matières entièrement notées :
 * moyenne = contrôle continu × (1 - part) + examen × part. Null si aucune n'est exploitable.
 */
function examShare(semesters) {
  const shares = semesters.flatMap((semester) => semester.subjects)
    // Deux notes trop proches ne disent rien du partage : l'arrondi de MyGES y pèse trop.
    .filter((s) => s.average !== null && s.ccAverage !== null && s.exam && Math.abs(s.exam - s.ccAverage) >= 1)
    .map((s) => 100 * (s.average - s.ccAverage) / (s.exam - s.ccAverage))
    .filter((share) => share > 0 && share < 102)
    .sort((a, b) => a - b);
  if (!shares.length) return null;
  const median = shares[Math.floor(shares.length / 2)];
  return { percent: Math.min(100, Math.max(5, Math.round(median / 5) * 5)), count: shares.length };
}

/** Estimation sur l'année en cours ou, si rien n'y est encore entièrement noté, sur la précédente. */
async function estimateExamShare() {
  const found = examShare(await load('/api/notes'));
  if (found) return found;
  const { current, years } = await load('/api/annees');
  const previous = String(Number(current) - 1);
  return years.includes(previous) ? examShare(await load(`/api/notes?year=${previous}`)) : null;
}

/** Ce qu'il faut à l'examen pour atteindre `goal`, en une phrase. `percent` : part de l'examen. */
function examAdvice(ccAverage, goal, percent) {
  if (!(goal >= 0 && goal <= 20 && percent > 0 && percent <= 100)) return 'Indique une moyenne entre 0 et 20, et une part entre 1 et 100 %.';
  const share = percent / 100;
  const withExam = (mark) => ccAverage * (1 - share) + mark * share;
  if (withExam(0) >= goal) return `C'est déjà acquis : même avec 0 à l'examen, ta moyenne serait de ${grade(withExam(0))}.`;
  if (withExam(20) < goal) return `Hors d'atteinte : même avec 20 à l'examen, ta moyenne serait de ${grade(withExam(20))}.`;
  // Arrondi au-dessus : la note annoncée doit suffire.
  const needed = Math.ceil((goal - withExam(0)) / share * 100 - 1e-6) / 100;
  return `Il te faut au moins ${grade(needed)} / 20 à l'examen.`;
}

/** Contrôle continu connu, examen à venir. */
const awaitsExam = (subject) => subject.average === null && !subject.exam && subject.ccAverage !== null;

/** Champ « Part de l'examen » et sa note : une hypothèse, que l'estimation remplace si l'étudiant n'y a pas touché. */
function examShareField(update) {
  const input = h('input', { id: 'part-examen', type: 'number', min: 5, max: 100, step: 5 });
  input.value = String(DEFAULT_EXAM_SHARE);
  const hint = h('p', { class: 'muted small' }, 'La part de l\'examen est une hypothèse, à vérifier : elle dépend de la matière.');
  let edited = false;
  input.addEventListener('input', () => { edited = true; update(); });
  estimateExamShare().then((found) => {
    if (!found || edited) return;
    input.value = String(found.percent);
    hint.textContent = `Part de l'examen estimée d'après ${found.count > 1 ? `${found.count} matières déjà notées` : 'une matière déjà notée'}. Elle peut changer d'une matière à l'autre.`;
    update();
  }).catch(() => {}); // sans estimation, l'hypothèse de départ reste affichée comme telle
  return { input, hint, field: h('div', {}, h('label', { for: 'part-examen' }, 'Part de l\'examen (%)'), input) };
}

/** « Quelle note me faut-il ? » : la moyenne visée et la part de l'examen se règlent, le résultat suit. */
function examGoal(subject) {
  const goal = h('input', { id: 'moyenne-visee', type: 'number', min: 0, max: 20, step: 0.5 });
  goal.value = '10';
  const result = h('p', { class: 'name', role: 'status' });
  const update = () => {
    // Un champ vidé vaut NaN, pas 0 : la phrase demande alors une valeur.
    result.textContent = examAdvice(subject.ccAverage, parseFloat(goal.value), parseFloat(share.input.value));
  };
  const share = examShareField(update);
  goal.addEventListener('input', update);
  update();
  return section('Quelle note me faut-il ?',
    h('div', { class: 'goal-fields' }, h('div', {}, h('label', { for: 'moyenne-visee' }, 'Moyenne visée'), goal), share.field),
    result, share.hint);
}

// --- Examens ---

/** Ce qui manque à un examen pour 10 de moyenne, et les supports pour le préparer. */
function examFoot(exam, subject, hasSupports, percent) {
  const advice = subject && awaitsExam(subject) && `Objectif 10 de moyenne. ${examAdvice(subject.ccAverage, 10, percent)}`;
  if (!advice && !hasSupports) return null;
  return h('div', { class: 'due-foot' },
    advice && h('p', { class: 'small' }, advice),
    hasSupports && h('button', { type: 'button', 'aria-label': `Voir les supports de ${exam.name}`, onclick: () => openSupports(exam.rcId) }, 'Voir les supports'));
}

async function examsView() {
  // Seules les dates sont indispensables : notes et supports manquent en silence s'ils sont en panne.
  const optional = (promise, fallback) => promise.catch((e) => {
    if (e.status === 401) throw e;
    return fallback;
  });
  const [exams, semesters, sources] = await Promise.all([load('/api/examens'), optional(load('/api/notes'), []), optional(load('/api/documents'), [])]);
  if (!exams.length) return empty('Aucun examen annoncé dans les 12 prochaines semaines.');

  const subjects = semesters.flatMap((semester) => semester.subjects);
  const rows = exams.map((exam) => ({ exam, subject: (exam.rcId && subjects.find((subject) => subject.rcId === exam.rcId)) || null }));
  const advised = rows.some(({ subject }) => subject && awaitsExam(subject));
  const share = advised ? await optional(estimateExamShare(), null) : null;
  const percent = share?.percent ?? DEFAULT_EXAM_SHARE;
  return [
    h('p', { class: 'muted' }, `${plural(exams.length, 'examen')} d'ici 12 semaines, le prochain ${relative(exams[0].start)}.`),
    h('ul', { class: 'rows dues' }, rows.map(({ exam, subject }) => dueRow({
      date: exam.start,
      title: exam.name,
      meta: [shortFormat.format(exam.start), `${time(exam.start)} à ${time(exam.end)}`, exam.place ? room(exam) : 'salle à venir'].filter(Boolean),
      campus: exam.campus,
      open: () => showCourse(exam, subject),
      foot: examFoot(exam, subject, sources.some((source) => source.id === exam.rcId), percent),
    }))),
    advised && h('p', { class: 'muted small body-text' }, `Les notes à viser supposent que l'examen compte pour ${percent} % de la moyenne, ${share ? `d'après ${share.count > 1 ? `${share.count} matières déjà notées` : 'une matière déjà notée'}` : 'une hypothèse à vérifier'}. Ouvre un examen pour changer cette part ou ton objectif.`),
  ];
}

/** Moyenne pondérée par les ECTS, ou simple s'ils manquent : le même calcul que generalAverage, côté serveur. */
function weightedAverage(items) {
  const rated = items.filter((item) => item.value !== null);
  if (!rated.length) return null;
  const weighted = rated.some((item) => item.ects > 0);
  const weight = (item) => (weighted ? item.ects ?? 0 : 1);
  return rated.reduce((sum, item) => sum + item.value * weight(item), 0) / rated.reduce((sum, item) => sum + weight(item), 0);
}

/**
 * Simulateur : des notes imaginées dans les matières sans moyenne définitive, et la moyenne
 * générale qu'elles donneraient. Une matière au contrôle continu connu attend sa note
 * d'examen ; les autres, leur moyenne. Un champ vide laisse la matière comme aujourd'hui.
 */
function showSimulator(semester) {
  const open = semester.subjects.filter((subject) => subject.average === null);
  const inputs = open.map((_, i) => h('input', { id: `simulation-${i}`, type: 'number', min: 0, max: 20, step: 0.5, inputmode: 'decimal', oninput: () => update() }));
  const total = h('p', { class: 'sim-total num' });
  const detail = h('p', { class: 'muted small' });
  const update = () => {
    const marks = inputs.map((input) => (input.value ? parseFloat(input.value) : null));
    const percent = share ? parseFloat(share.input.value) : DEFAULT_EXAM_SHARE;
    if (marks.some((mark) => mark !== null && !(mark >= 0 && mark <= 20)) || !(percent > 0 && percent <= 100)) {
      total.textContent = '…';
      detail.textContent = 'Indique des notes entre 0 et 20, et une part entre 1 et 100 %.';
      return;
    }
    const simulated = weightedAverage(semester.subjects.map((subject) => {
      const mark = marks[open.indexOf(subject)] ?? null;
      if (mark === null) return { ects: subject.ects, value: subjectValue(subject) };
      return { ects: subject.ects, value: awaitsExam(subject) ? subject.ccAverage + (mark - subject.ccAverage) * percent / 100 : mark };
    }));
    const now = semester.provisional;
    const gap = simulated === null || now === null ? 0 : simulated - now;
    total.textContent = simulated === null ? 'Pas de note' : `${grade(simulated)} / 20`;
    detail.textContent = marks.every((mark) => mark === null)
      ? 'Ta moyenne actuelle, contrôle continu compris. Entre une note pour la voir changer.'
      : now === null
        ? 'Moyenne simulée.'
        : `Moyenne simulée, contre ${grade(now)} aujourd'hui, contrôle continu compris (${gap < 0 ? '−' : '+'}${grade(Math.abs(gap))}).`;
  };
  const share = open.some(awaitsExam) ? examShareField(update) : null;
  update();
  showDialog('Simuler ma moyenne',
    h('div', { class: 'sim-result', role: 'status' }, total, detail),
    share && h('div', { class: 'stack' }, h('div', { class: 'goal-fields' }, share.field), share.hint),
    h('ul', { class: 'rows' }, open.map((subject, i) => h('li', { class: 'sim-row' },
      h('label', { for: `simulation-${i}` },
        h('span', { class: 'line name' }, subject.name),
        h('span', { class: 'line muted small' }, `${awaitsExam(subject) ? 'Note à l\'examen' : 'Moyenne de la matière'}${subject.ccAverage === null ? '' : `, contrôle continu : ${grade(subject.ccAverage)}`}`)),
      inputs[i]))),
    h('p', { class: 'muted small' }, `Pondérée par les ECTS.${open.length < semester.subjects.length ? ' Les moyennes déjà définitives comptent telles quelles.' : ''} Rien n'est enregistré.`));
}

function showSubject(subject) {
  const { dialog, body } = showDialog(subject.name, facts([
    ['Moyenne', subject.average !== null && `${grade(subject.average)} / 20`],
    ['Contrôle continu', subject.ccAverage !== null && `${grade(subject.ccAverage)} / 20`],
    ['Examen', subject.exam && `${gradeText(subject.exam)} / 20`],
    ['Notes', subject.notes.length ? subject.notes.map(gradeText).join(' ; ') : 'Aucune pour le moment'],
    // Sans note, MyGes renvoie la même lettre partout : une valeur par défaut, pas un résultat.
    ['Mention', subjectValue(subject) !== null && subject.letter],
    ['ECTS', subject.ects !== null && String(subject.ects)],
    ['Coefficient', subject.coef !== null && String(subject.coef)],
    ['Absences', subject.absences > 0 && String(subject.absences)],
    ['Retards', subject.lates > 0 && String(subject.lates)],
    ['Intervenant', subject.teacher],
  ]));
  // C'est là que la question se pose.
  if (!schoolYear && awaitsExam(subject)) body.append(examGoal(subject));
  if (subject.rcId) addCourseExtras(subject.rcId, dialog, body, schoolYear);
}

/** Une matière : ses notes en pastilles (l'examen à part), sa moyenne et sa barre sur 20. */
function subjectRow(subject) {
  const value = subjectValue(subject);
  const provisional = subject.average === null;
  return h('li', {}, h('button', { type: 'button', class: 'subject', onclick: () => showSubject(subject) },
    h('span', { class: 'subject-name' },
      h('span', { class: 'name' }, subject.name),
      subject.teacher && h('span', { class: 'muted small' }, subject.teacher)),
    h('span', { class: 'subject-marks' },
      subject.notes.map((note) => h('span', { class: 'pill' }, gradeText(note))),
      subject.exam && h('span', { class: 'pill exam' }, `Exam. ${gradeText(subject.exam)}`),
      !subject.notes.length && !subject.exam && h('span', { class: 'muted small' }, 'Pas encore de note')),
    h('span', { class: 'subject-average' },
      h('span', { class: `name num${value !== null && value < 10 ? ' danger' : ''}` }, value === null ? 'Pas de note' : grade(value)),
      value !== null && gradeBar(value, provisional),
      value !== null && provisional && h('span', { class: 'muted small' }, 'provisoire')),
    h('span', { class: 'subject-ects num' }, subject.ects === null ? '' : String(subject.ects))));
}

const subjectList = (subjects) => h('ul', { class: 'subjects' },
  h('li', { class: 'subjects-head', 'aria-hidden': 'true' }, h('span', {}, 'Matière'), h('span', {}, 'Notes'), h('span', { class: 'num' }, 'Moyenne'), h('span', { class: 'num' }, 'ECTS')),
  subjects.map(subjectRow));

/**
 * Toutes les moyennes sur une frise de 0 à 20, repère à 10 : on voit d'un coup d'œil
 * où l'on se situe. Les valeurs sont écrites dans la liste dessous : la frise n'est
 * qu'un résumé visuel, masqué aux lecteurs d'écran.
 */
function averageStrip(rated, general) {
  // Moyennes proches : sur des rangées voisines, au lieu de se recouvrir.
  const rows = [0, -1, 1, -2, 2];
  const lastOnRow = new Map();
  const dots = [...rated].sort((a, b) => a.value - b.value).map(({ subject, value }) => {
    const row = rows.find((r) => !lastOnRow.has(r) || value - lastOnRow.get(r) >= 0.6) ?? 0;
    lastOnRow.set(row, value);
    const state = `${value < 10 ? ' low' : ''}${subject.average === null ? ' provisional' : ''}`;
    return withVars(h('span', { class: `dot${state}`, title: `${subject.name}, ${grade(value)}` }), { '--value': Math.min(value, 20) / 20, '--row': row });
  });
  return h('figure', { class: 'strip' },
    h('figcaption', { class: 'muted small' }, rated.length > 1 ? `Tes ${rated.length} moyennes, sur 20` : 'Ta moyenne, sur 20'),
    h('div', { class: 'strip-track', 'aria-hidden': 'true' },
      h('span', { class: 'strip-ten' }),
      withVars(h('span', { class: 'strip-general' }), { '--value': Math.min(general, 20) / 20 }),
      dots),
    h('div', { class: 'strip-scale', 'aria-hidden': 'true' }, h('span', {}, '0'), h('span', { class: 'ten' }, '10'), h('span', {}, '20')),
    h('p', { class: 'strip-legend muted small', 'aria-hidden': 'true' },
      h('span', {}, h('span', { class: 'dot' }), 'définitive'),
      h('span', {}, h('span', { class: 'dot provisional' }), 'provisoire'),
      h('span', {}, h('span', { class: 'dot low' }), 'sous 10'),
      h('span', {}, h('span', { class: 'strip-general-key' }), 'ta moyenne')));
}

/** Résumé de la période : la moyenne, les matières sous 10, l'avancement, puis la frise. */
function semesterSummary(semester) {
  const final = semester.average !== null;
  const value = final ? semester.average : semester.provisional;
  if (value === null) return h('p', { class: 'muted' }, 'Pas encore de note sur cette période.');
  const rated = semester.subjects.map((subject) => ({ subject, value: subjectValue(subject) })).filter((item) => item.value !== null);
  const low = rated.filter((item) => item.value < 10).length;
  const done = semester.subjects.filter((subject) => subject.average !== null).length;
  return h('section', { class: 'summary', 'aria-label': 'Résumé de la période' },
    h('dl', { class: 'metrics' },
      h('div', { class: 'main-metric' }, h('dd', {}, grade(value)), h('dt', {}, final ? 'Moyenne générale' : 'Moyenne provisoire, contrôle continu compris')),
      h('div', {}, h('dd', { class: low ? 'danger' : '' }, String(low)), h('dt', {}, low > 1 ? 'matières sous 10' : 'matière sous 10')),
      h('div', {}, h('dd', {}, `${done} sur ${semester.subjects.length}`), h('dt', {}, done > 1 ? 'moyennes définitives' : 'moyenne définitive'))),
    averageStrip(rated, value));
}

// Année consultée dans Notes, Absences, Documents et Projets ; vide pour l'année en cours.
// Gardée dans l'onglet : recharger la page ne la perd pas. Oubliée à la déconnexion.
const YEAR_KEY = 'annee';
let schoolYear = (() => {
  try {
    const stored = sessionStorage.getItem(YEAR_KEY) ?? '';
    return /^\d{4}$/.test(stored) ? stored : '';
  } catch {
    return ''; // stockage refusé (navigation privée…) : l'année reste en mémoire
  }
})();

function setSchoolYear(year) {
  schoolYear = year;
  try {
    if (year) sessionStorage.setItem(YEAR_KEY, year);
    else sessionStorage.removeItem(YEAR_KEY);
  } catch {
    /* stockage refusé : sans conséquence */
  }
}
const yearLabel = (year) => `${year}-${Number(year) + 1}`;
const withYear = (path) => (schoolYear ? `${path}${path.includes('?') ? '&' : '?'}year=${schoolYear}` : path);

/** Choix de l'année ; absent quand MyGES n'en connaît qu'une. */
async function yearField() {
  const { current, years } = await load('/api/annees').catch((e) => (e.status === 401 ? Promise.reject(e) : { current: '', years: [] }));
  // Une liste connue qui ne contient plus l'année choisie : retour à l'année en cours.
  // Une liste indisponible ne doit pas, elle, changer en silence l'année affichée.
  if (schoolYear && years.length && !years.includes(schoolYear)) setSchoolYear('');
  if (years.length < 2) return schoolYear ? h('p', { class: 'muted small' }, `Année ${yearLabel(schoolYear)}`) : null;
  const select = h('select', {
    id: 'annee',
    onchange: (e) => {
      setSchoolYear(e.target.value === current ? '' : e.target.value);
      render();
    },
  }, years.map((year) => h('option', { value: year, selected: year === (schoolYear || current) }, year === current ? `${yearLabel(year)} (en cours)` : yearLabel(year))));
  return h('div', {}, h('label', { for: 'annee' }, 'Année'), select);
}

// Hauteur du dessin, et marge qui laisse la place des valeurs au-dessus et au-dessous.
const CURVE_HEIGHT = 150;
const CURVE_MARGIN = 24;
/** « Semestre 1 » devient « S1 » sous la courbe ; le nom entier est écrit dans la liste. */
const shortPeriod = (name) => name.replace(/^\s*(\p{L})\D*(\d+).*$/u, '$1$2').slice(0, 4);

/**
 * Courbe des moyennes générales, une période après l'autre. Toutes les valeurs sont écrites
 * dans la liste dessous : le dessin est masqué aux lecteurs d'écran.
 */
function averageCurve(points) {
  const values = points.map((p) => p.value);
  // Cadrée sur les moyennes, repère à 10 compris : de 0 à 20, les écarts se verraient à peine.
  const bottom = Math.floor(Math.min(10, ...values));
  const top = Math.max(bottom + 2, Math.ceil(Math.max(10, ...values)));
  const x = (i) => `${100 * (i + 0.5) / points.length}%`;
  const y = (value) => (CURVE_MARGIN + (top - value) / (top - bottom) * (CURVE_HEIGHT - 2 * CURVE_MARGIN)).toFixed(1);
  const last = points.length - 1;
  const lowest = values.indexOf(Math.min(...values));
  const highest = values.indexOf(Math.max(...values));
  // Seules la dernière valeur et les deux extrêmes sont écrites, du côté où la courbe ne passe pas.
  const labels = [...new Set([highest, lowest, last])].map((i) => {
    const below = i !== highest && (i === lowest || values[i] < values[i - 1]);
    return svg('text', { class: 'curve-value', x: x(i), y: Number(y(values[i])) + (below ? 21 : -11), 'text-anchor': 'middle' }, grade(values[i]));
  });
  const byYear = new Map();
  for (const p of points) byYear.set(p.year, [...(byYear.get(p.year) ?? []), p]);
  const years = [...byYear];
  return h('div', { class: 'stack' },
    h('figure', { class: 'curve' },
      h('figcaption', { class: 'muted small' }, 'Ta moyenne générale à chaque période, sur 20'),
      h('div', { class: 'curve-plot', 'aria-hidden': 'true' },
        withVars(h('span', { class: 'curve-ten' }, '10'), { '--top': `${y(10)}px` }),
        svg('svg', { height: CURVE_HEIGHT },
          svg('line', { class: 'curve-limit', x1: '0', x2: '100%', y1: y(10), y2: y(10) }),
          ...points.slice(1).map((p, i) => svg('line', { class: 'curve-line', x1: x(i), y1: y(values[i]), x2: x(i + 1), y2: y(p.value) })),
          ...points.map((p, i) => svg('g', {},
            svg('title', {}, `${yearLabel(p.year)}, ${p.name} : ${grade(p.value)}`),
            svg('circle', { class: 'curve-hit', cx: x(i), cy: y(p.value), r: 14 }),
            svg('circle', { class: `curve-dot${p.value < 10 ? ' low' : ''}${p.provisional ? ' provisional' : ''}`, cx: x(i), cy: y(p.value), r: 6 }))),
          ...labels),
        h('div', { class: 'curve-axis' }, years.map(([year, periods]) => withVars(h('div', {},
          h('div', { class: 'curve-periods' }, periods.map((p) => h('span', {}, shortPeriod(p.name)))),
          h('div', { class: 'curve-year' }, h('span', {}, `${year.slice(2)}-${String(Number(year) + 1).slice(2)}`))), { '--periods': periods.length })))),
      points.some((p) => p.provisional) && h('p', { class: 'strip-legend muted small', 'aria-hidden': 'true' },
        h('span', {}, h('span', { class: 'dot provisional' }), 'provisoire, il manque encore des moyennes'))),
    h('ul', { class: 'curve-list' }, years.map(([year, periods]) => h('li', {},
      h('span', { class: 'name' }, yearLabel(year)),
      h('span', { class: 'num' }, periods.map((p) => h('span', {}, `${p.name} : ${grade(p.value)}${p.provisional ? ' (provisoire)' : ''}`)))))));
}

/**
 * « Évolution de tes moyennes », ou null si MyGES ne connaît qu'une année. Les autres années
 * ne sont lues qu'à l'ouverture, une par une : peu d'étudiants la regardent à chaque visite.
 */
async function averageHistory() {
  const { current, years } = await load('/api/annees').catch(() => ({ years: [] }));
  if (years.length < 2) return null;
  const zone = h('div', { class: 'stack' });
  let state = '';
  const fill = async () => {
    state = 'lecture';
    zone.replaceChildren(h('p', { class: 'muted', role: 'status' }, 'Chargement de tes années…'));
    const points = [];
    const missing = [];
    for (const year of [...years].sort()) {
      try {
        for (const semester of await load(year === current ? '/api/notes' : `/api/notes?year=${year}`)) {
          const value = semester.average ?? semester.provisional;
          // Une année passée ne bouge plus, même si une matière y est restée sans moyenne.
          const provisional = year === current && semester.subjects.some((subject) => subject.average === null);
          if (value !== null) points.push({ year, name: semester.name, value, provisional });
        }
      } catch (e) {
        if (e.status === 401) return; // l'écran de connexion a pris la place
        missing.push(yearLabel(year));
      }
    }
    state = missing.length ? '' : 'prêt';
    zone.replaceChildren(...[
      missing.length > 0 && h('p', { class: 'muted small', role: 'alert' }, `Lecture impossible pour ${missing.join(', ')}. Referme puis rouvre ce bloc pour réessayer.`),
      points.length > 1 ? averageCurve(points) : h('p', { class: 'muted' }, 'Il faut au moins deux périodes notées pour tracer une courbe.'),
    ].filter(Boolean));
  };
  return h('details', { class: 'done', ontoggle: (e) => { if (e.currentTarget.open && !state) fill(); } }, h('summary', {}, 'Évolution de tes moyennes'), zone);
}

async function notesView() {
  const picker = await yearField();
  const semesters = await load(withYear('/api/notes'));
  const evolution = await averageHistory();
  if (!semesters.length) return [picker && h('div', { class: 'filters' }, picker), evolution, empty(schoolYear ? `Aucune note en ${yearLabel(schoolYear)}.` : 'Aucune note pour le moment.')];

  let selected = semesters.at(-1);
  const holder = h('div', { class: 'column' });
  const show = () => {
    const subjects = [...selected.subjects].sort(NOTE_SORTS[noteSort].compare);
    // Sous 10 : en tête, dans leur propre bloc, quel que soit le tri choisi.
    const low = subjects.filter((subject) => subjectValue(subject) !== null && subjectValue(subject) < 10);
    const others = subjects.filter((subject) => !low.includes(subject));
    holder.replaceChildren(...[
      semesterSummary(selected),
      // Une année passée, ou une période entièrement notée, n'a plus rien à simuler.
      !schoolYear && subjects.some((subject) => subject.average === null) && h('div', { class: 'toolbar' },
        h('button', { type: 'button', onclick: () => showSimulator(selected) }, 'Simuler ma moyenne')),
      evolution,
      low.length > 0 && h('section', { class: 'stack' }, h('h2', { class: 'danger' }, `À surveiller (${low.length})`), subjectList(low)),
      others.length > 0 && section(low.length ? `Les autres matières (${others.length})` : `Matières (${others.length})`, subjectList(others)),
    ].filter(Boolean));
  };
  const field = (id, label, control) => h('div', {}, h('label', { for: id }, label), control);
  const period = h('select', {
    id: 'semestre',
    onchange: (e) => {
      selected = semesters[Number(e.target.value)];
      show();
    },
  }, semesters.map((s, i) => h('option', { value: String(i), selected: s === selected }, s.name)));
  const sort = h('select', {
    id: 'tri',
    onchange: (e) => {
      noteSort = e.target.value;
      show();
    },
  }, Object.entries(NOTE_SORTS).map(([id, option]) => h('option', { value: id, selected: id === noteSort }, option.label)));
  show();
  return [h('div', { class: 'filters' }, picker, semesters.length > 1 && field('semestre', 'Période', period), field('tri', 'Trier par', sort)), holder, ...printTools('Imprimer mes notes')];
}

const monthFormat = new Intl.DateTimeFormat('fr-FR', { ...paris, month: 'long', year: 'numeric' });
let absenceTab = 'toutes';

/** Boutons de filtre : largeur de leur texte, jamais étirés. */
function filterChips(label, options, selected, onChange) {
  const buttons = new Map();
  const mark = (value) => {
    for (const [id, button] of buttons) button.setAttribute('aria-pressed', String(id === value));
  };
  for (const [id, text] of options) {
    buttons.set(id, h('button', { type: 'button', class: 'tab', onclick: () => { mark(id); onChange(id); } }, text));
  }
  mark(selected);
  return h('div', { class: 'chips', role: 'group', 'aria-label': label }, [...buttons.values()]);
}

function absenceHistory(items, total, unjustified) {
  if (!total) return empty(schoolYear ? `Aucune absence enregistrée en ${yearLabel(schoolYear)}.` : 'Aucune absence enregistrée cette année.');
  const list = h('div', { class: 'stack' });
  const show = () => {
    const shown = absenceTab === 'toutes' ? items : items.filter((a) => !a.justified);
    const months = new Map();
    for (const a of shown) {
      const key = capitalize(monthFormat.format(a.date));
      months.set(key, [...(months.get(key) ?? []), a]);
    }
    list.replaceChildren(...(shown.length
      ? [...months].map(([month, entries]) => h('section', { class: 'stack' },
        h('h3', { class: 'day-title' }, `${month} (${entries.length})`),
        h('ul', { class: 'rows' }, entries.map((a) => h('li', {},
          h('div', { class: 'grow' }, h('div', { class: 'name' }, a.course), h('div', { class: 'muted small' }, dateFormat.format(a.date))),
          h('span', { class: `status small ${a.justified ? 'ok' : 'danger'}` }, a.justified ? 'Justifiée' : 'Non justifiée'))))))
      : [empty('Toutes tes absences sont justifiées.')]));
  };
  show();
  return h('div', { class: 'stack' },
    filterChips('Filtrer les absences', [['toutes', `Toutes (${total})`], ['injustifiees', `Non justifiées (${unjustified})`]], absenceTab, (id) => { absenceTab = id; show(); }),
    list);
}

async function absencesView() {
  const picker = await yearField();
  const { total, unjustified, lates, items, subjects } = await load(withYear('/api/absences'));
  const stat = (value, label, danger) => h('div', {}, h('dd', { class: danger ? 'danger' : '' }, String(value)), h('dt', {}, label));
  return [
    picker && h('div', { class: 'filters' }, picker),
    h('dl', { class: 'metrics stats' },
      stat(unjustified, 'Non justifiées', unjustified > 0),
      stat(total - unjustified, 'Justifiées'),
      stat(lates, 'Retards')),
    h('div', { class: 'home' },
      section('Historique', absenceHistory(items, total, unjustified)),
      subjects.length > 0 && section('Par matière', h('div', { class: 'table-frame' }, h('table', {},
        h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Matière'), h('th', { scope: 'col', class: 'end' }, 'Absences'), h('th', { scope: 'col', class: 'end' }, 'Retards'))),
        h('tbody', {}, subjects.map((subject) => h('tr', {},
          h('th', { scope: 'row' }, subject.name),
          h('td', { class: 'num end' }, String(subject.absences)),
          h('td', { class: 'num end' }, String(subject.lates))))))))),
  ];
}

const WEEK = 7 * DAY;
const HORIZON = 30 * DAY;

const PROJECT_FILTERS = {
  tous: { label: 'Tous', match: () => true },
  projets: { label: 'Projets', match: (p) => !p.practical },
  tp: { label: 'TP', match: (p) => p.practical },
  sansgroupe: { label: 'Sans groupe', match: (p) => p.group === null },
};
let projectFilter = 'tous';

/** Projets en cours sans groupe : rappelés en tête, avec le chemin vers les équipes. */
function noGroupNotice(projects) {
  if (!projects.length) return null;
  const single = projects.length === 1;
  return h('div', { class: 'notice-danger', role: 'status' },
    h('p', {}, h('strong', {}, 'Tu n\'es dans aucun groupe'), single ? ` pour ${projects[0].name}.` : ` pour ${projects.length} projets :`),
    single
      ? h('a', { class: 'button danger-link', href: `#projet/${projects[0].id}/equipes` }, 'Choisir une équipe')
      : h('ul', { class: 'chips' }, projects.map((p) => h('li', {}, h('a', { class: 'button', href: `#projet/${p.id}/equipes` }, p.name)))));
}

/** Échéances des 30 prochains jours sur une frise : on voit les rendus qui se tassent. */
function deadlineStrip(projects) {
  const now = Date.now();
  const soon = projects.filter((p) => p.date !== null && p.date - now <= HORIZON).sort((a, b) => a.date - b.date);
  if (!soon.length) return null;
  return section('Les 30 prochains jours',
    h('ol', { class: 'deadline-strip' }, soon.map((p) => withVars(
      h('li', { class: p.date - now <= 3 * DAY ? 'soon' : null },
        h('a', { href: `#projet/${p.id}` },
          h('span', { class: 'when' }, capitalize(deadline(p.date))),
          h('span', { class: 'what' }, `${p.type} · ${p.name}`))),
      { '--value': Math.max(0, (p.date - now) / HORIZON) }))));
}

async function projectsView() {
  const picker = await yearField();
  const items = await load(withYear('/api/projets'));
  if (!items.length) return [picker && h('div', { class: 'filters' }, picker), empty(schoolYear ? `Aucun projet ni TP en ${yearLabel(schoolYear)}.` : 'Aucun projet ni TP pour le moment.')];

  const running = items.filter((p) => p.date !== null);
  const finished = items.filter((p) => p.date === null);
  const holder = h('div', { class: 'column' });
  let query = '';
  const show = () => {
    const needle = plain(query.trim());
    const match = (p) => PROJECT_FILTERS[projectFilter].match(p) && plain(`${p.name} ${p.course}`).includes(needle);
    const active = running.filter(match);
    const done = finished.filter(match);
    const now = Date.now();
    const thisWeek = active.filter((p) => p.date - now < WEEK);
    const later = active.filter((p) => p.date - now >= WEEK);
    const grid = (list) => h('ul', { class: 'project-grid' }, list.map(projectCard));
    holder.replaceChildren(...[
      thisWeek.length > 0 && section(`Cette semaine (${thisWeek.length})`, grid(thisWeek)),
      later.length > 0 && section(`Plus tard (${later.length})`, grid(later)),
      !active.length && empty(needle || projectFilter !== 'tous' ? 'Aucun projet en cours ne correspond.' : 'Aucun projet en cours.'),
      done.length > 0 && h('details', { class: 'done' }, h('summary', {}, `Terminés (${done.length})`), h('ul', { class: 'rows' }, done.map(deadlineRow))),
    ].filter(Boolean));
  };
  show();
  const counts = (id) => items.filter((p) => PROJECT_FILTERS[id].match(p)).length;
  const filters = Object.keys(PROJECT_FILTERS).filter((id) => id === 'tous' || counts(id) > 0);
  const search = h('input', { id: 'recherche-projet', type: 'search', oninput: (e) => { query = e.target.value; show(); } });
  // Une année passée se consulte seulement : ni rappel de groupe, ni échéances.
  const current = !schoolYear;
  return [
    h('div', { class: 'team-tools' },
      picker,
      items.length > 5 && h('div', { class: 'narrow-field' }, h('label', { for: 'recherche-projet' }, 'Rechercher un projet'), search),
      filters.length > 2 && filterChips('Filtrer les projets', filters.map((id) => [id, `${PROJECT_FILTERS[id].label} (${counts(id)})`]), projectFilter, (id) => { projectFilter = id; show(); })),
    current && noGroupNotice(running.filter((p) => p.group === null)),
    current && deadlineStrip(running),
    holder,
  ];
}

const icsStamp = (t) => new Date(t).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const icsText = (text) => text.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\r?\n/g, '\\n');
// Lignes de plus de 75 caractères repliées, comme le veut le format.
const icsFold = (line) => line.match(/.{1,70}/gu).join('\r\n ');

/** Étape d'un projet en .ics : un événement à l'heure limite (ou sur la journée), rappel la veille. */
function stepIcs(p, step) {
  const summary = `${step.type} · ${p.name}`;
  const day = isoFormat.format(step.date).replace(/-/g, '');
  const nextDay = new Date(Date.parse(isoFormat.format(step.date)) + DAY).toISOString().slice(0, 10).replace(/-/g, '');
  const when = hasTime(step.date)
    ? [`DTSTART:${icsStamp(step.date)}`, `DTEND:${icsStamp(step.date)}`]
    : [`DTSTART;VALUE=DATE:${day}`, `DTEND;VALUE=DATE:${nextDay}`];
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Panel etudiant//FR', 'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT', `UID:projet-${p.id}-${step.date}@panel-etudiant`, `DTSTAMP:${icsStamp(Date.now())}`, ...when,
    `SUMMARY:${icsText(summary)}`, p.course && `DESCRIPTION:${icsText(p.course)}`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:-P1D', `DESCRIPTION:${icsText(summary)}`, 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR',
  ].filter(Boolean).map(icsFold).join('\r\n') + '\r\n';
}

const saveIcs = (p, step) => saveBlob(new Blob([stepIcs(p, step)], { type: 'text/calendar' }), 'echeance.ics');

/** Bandeau de la prochaine étape d'un projet, à ajouter à son agenda d'un clic. */
function nextStepBanner(p, step) {
  return h('section', { class: 'next-step', 'aria-label': 'Prochaine étape' },
    h('p', { class: 'eyebrow' }, `Prochaine étape, ${relative(step.date)}`),
    h('p', { class: 'next-step-name' }, step.type),
    h('p', {}, capitalize(deadline(step.date, dayFormat))),
    h('div', { class: 'toolbar' }, h('button', { type: 'button', class: 'primary-inline', onclick: () => saveIcs(p, step) }, 'Ajouter à mon agenda')));
}

function stepState(step, nextDate) {
  if (step.date === null) return { name: 'future', label: 'Date non fixée' };
  if (step.date === nextDate) return { name: 'next', label: 'Prochaine étape' };
  return step.date < Date.now() ? { name: 'past', label: 'Terminée' } : { name: 'future', label: 'À venir' };
}

/** Demande confirmation avant une vraie action sur MyGES. */
function confirmAction(title, text, label, run) {
  const { dialog, body } = showDialog(title, h('p', { class: 'body-text' }, text));
  const error = h('p', { class: 'field-error', role: 'alert', hidden: true });
  const accept = h('button', {
    type: 'button',
    class: 'primary',
    onclick: async () => {
      accept.disabled = true;
      try {
        await run();
        dialog.close();
      } catch (e) {
        if (e.status === 401) return;
        error.textContent = e.message;
        error.hidden = false;
        accept.disabled = false;
      }
    },
  }, label);
  body.append(error, accept);
}

let teamFilter = 'toutes';

/** Page « Équipes » d'un projet : qui est où, et où il reste de la place. */
function teamsPage(p) {
  const change = async (team, action) => {
    await post(`/api/projets/${p.id}/equipes/${team.id}/${action}`);
    clearCache(); // projets, accueil : tout ce qui citait l'ancienne équipe
    render();
  };
  const card = (team) => {
    const size = p.groupSize.max ? `${team.members.length} / ${p.groupSize.max}` : String(team.members.length);
    const action = team.mine
      ? p.canLeave && h('button', {
        type: 'button',
        'aria-label': `Quitter ${team.name}`,
        onclick: () => confirmAction(`Quitter ${team.name} ?`, 'Tu quitteras vraiment cette équipe sur MyGES, et l\'action apparaîtra dans son journal.', 'Quitter l\'équipe', () => change(team, 'quitter')),
      }, 'Quitter')
      : p.canJoin && !team.full && h('button', {
        type: 'button',
        'aria-label': `Rejoindre ${team.name}`,
        onclick: () => confirmAction(`Rejoindre ${team.name} ?`, 'Tu rejoindras vraiment cette équipe sur MyGES, et l\'action apparaîtra dans son journal.', 'Rejoindre l\'équipe', () => change(team, 'rejoindre')),
      }, 'Rejoindre');
    return h('li', { class: `team-card${team.mine ? ' mine' : ''}` },
      h('div', { class: 'card-top' },
        h('span', { class: 'name' }, team.name),
        h('span', { class: 'small muted num' }, team.full ? `Complet, ${size}` : size)),
      team.mine && h('span', { class: 'small' }, 'Mon équipe'),
      team.members.length ? peopleList(team.members) : h('p', { class: 'muted small' }, 'Aucun membre'),
      action && h('div', { class: 'team-action' }, action));
  };

  const list = h('div', { class: 'stack' });
  let query = '';
  const filterable = p.teams.some((team) => !team.full) && Boolean(p.groupSize.max);
  const show = () => {
    const needle = plain(query.trim());
    const found = p.teams.filter((team) => (teamFilter === 'toutes' || !filterable || !team.full)
      && plain(`${team.name} ${team.members.map((m) => m.name).join(' ')}`).includes(needle));
    list.replaceChildren(found.length ? h('ul', { class: 'team-grid' }, found.map(card)) : empty('Aucune équipe ne correspond.'));
  };
  show();
  return h('div', { class: 'stack' },
    p.canJoin && h('p', { class: 'muted small' }, 'Tu n\'as pas encore d\'équipe : choisis-en une qui a de la place.'),
    h('div', { class: 'team-tools' },
      p.teams.length > 5 && h('div', { class: 'narrow-field' }, h('label', { for: 'recherche-equipe' }, 'Chercher une équipe ou un étudiant'),
        h('input', { id: 'recherche-equipe', type: 'search', oninput: (e) => { query = e.target.value; show(); } })),
      filterable && filterChips('Filtrer les équipes', [['toutes', 'Toutes'], ['libres', 'Avec de la place']], teamFilter, (id) => { teamFilter = id; show(); })),
    list);
}

/** Page « Informations » d'un projet. */
function projectInfoPage(p) {
  const zone = h('div', { class: 'column' });
  const fileRow = (kind, file) => {
    const button = h('button', {
      type: 'button',
      'aria-label': `Télécharger ${file.title}`,
      onclick: () => downloadFile(withYear(`/api/projets/${p.id}/${kind}/${file.id}`), file.fileName, button, zone),
    }, 'Télécharger');
    return h('li', {},
      h('div', { class: 'grow' }, h('div', { class: 'name' }, file.title), file.date && h('div', { class: 'muted small' }, dateFormat.format(file.date))),
      button);
  };

  const nextDate = p.steps.find((step) => step.date >= Date.now())?.date;
  const timeline = h('ol', { class: 'timeline' }, p.steps.map((step) => {
    const state = stepState(step, nextDate);
    return h('li', { class: state.name },
      h('h3', {}, step.type),
      h('p', { class: 'small' }, step.date === null ? state.label : `${deadline(step.date, dateFormat)}, ${state.label.toLowerCase()}${state.name === 'past' ? '' : ` (${relative(step.date)})`}`),
      step.desc && h('p', { class: 'body-text small' }, step.desc),
      step.files.length
        ? h('ul', { class: 'rows' }, step.files.map((file) => fileRow('depots', file)))
        : p.group && h('p', { class: 'muted small' }, 'Aucun dépôt de ton groupe.'));
  }));

  const size = p.groupSize.min && p.groupSize.max
    ? (p.groupSize.min === p.groupSize.max ? plural(p.groupSize.min, 'personne') : `${p.groupSize.min} à ${p.groupSize.max} personnes`)
    : '';
  const teamsLink = h('a', { href: `#projet/${p.id}/equipes`, class: 'small' }, 'Voir toutes les équipes');
  const group = p.group
    ? section('Mon groupe',
      peopleList(p.group.members),
      facts([
        ['Nom', p.group.name],
        ['Sujet', p.group.subjectValidated ? 'Validé' : 'Pas encore validé'],
        ['Soutenance', p.group.presentation && dateFormat.format(p.group.presentation)],
      ]),
      p.group.teacherComment && section('Commentaire de l\'enseignant', h('p', { class: 'body-text' }, p.group.teacherComment)),
      teamsLink)
    : section('Mon groupe', h('p', { class: 'danger' }, 'Tu n\'es dans aucun groupe pour ce projet.'), teamsLink);

  zone.append(...[
    p.goal && section('Objectif', h('p', { class: 'body-text' }, p.goal)),
    p.plan && section('Programme', h('p', { class: 'body-text' }, p.plan)),
    section('Étapes', p.steps.length ? timeline : empty('Aucune étape annoncée.')),
    p.files.length > 0 && section('Fichiers du projet', h('ul', { class: 'rows' }, p.files.map((file) => fileRow('consignes', file)))),
  ].filter(Boolean));

  // Supports de la matière du projet, si elle en a cette année-là.
  const courseLink = h('div');
  if (p.rcId) {
    load(withYear('/api/documents')).then((sources) => {
      if (!sources.some((source) => source.id === p.rcId)) return;
      courseLink.append(h('button', { type: 'button', onclick: () => { openFolder = p.rcId; location.hash = '#documents'; } }, 'Voir les supports de cours'));
    }).catch(() => {});
  }

  // Une année passée se consulte seulement : pas d'étape à ajouter à son agenda.
  const nextStep = !p.archived && p.steps.find((step) => step.date !== null && step.date === nextDate);
  return h('div', { class: 'column' }, nextStep && nextStepBanner(p, nextStep), h('div', { class: 'project-page' },
    zone,
    h('div', { class: 'column' },
      section('Informations', facts([
        ['Matière', p.course],
        ['Nature', p.practical ? 'Travail pratique' : 'Projet'],
        ['Enseignant', p.teacher],
        ['Sujet', p.subjectType],
        ['Groupes', p.groupType],
        ['Taille', size],
        ['Outils', p.tools],
        ['Bibliographie', p.books],
      ]), courseLink),
      group,
      p.activity.length > 0 && h('details', {}, h('summary', {}, `Activité du groupe (${p.activity.length})`),
        h('ul', { class: 'activity' }, p.activity.map((event) => h('li', {},
          h('span', { class: 'small' }, [event.author, event.text].filter(Boolean).join(' ')),
          event.date && h('span', { class: 'muted small line' }, dateFormat.format(event.date)))))))));
}

async function projectView(title, id, tab) {
  const p = await load(withYear(`/api/projets/${encodeURIComponent(id ?? '')}`));
  title.textContent = p.name;
  const onTeams = tab === 'equipes';
  const link = (label, suffix, current) => h('a', { href: `#projet/${p.id}${suffix}`, class: 'tab', 'aria-current': current ? 'page' : null }, label);
  return [
    h('a', { href: '#projets', class: 'small' }, 'Tous les projets'),
    p.archived && h('p', { class: 'muted small' }, `Projet de ${yearLabel(schoolYear)} : consultation seulement.`),
    h('div', { class: 'chips', role: 'navigation', 'aria-label': 'Pages du projet' },
      link('Informations', '', !onTeams),
      link(`Équipes (${p.teams.length})`, '/equipes', onTeams)),
    onTeams ? teamsPage(p) : projectInfoPage(p),
  ];
}

let directoryTab = 'classe';

async function directoryView() {
  const { classmates, teachers } = await load('/api/annuaire');
  if (!classmates.length && !teachers.length) return empty('Annuaire indisponible pour le moment.');

  // Ma classe (cette année) d'un côté, les autres promotions de l'autre.
  const pools = {
    classe: classmates.filter((person) => person.current),
    promotions: classmates.filter((person) => !person.current),
    intervenants: teachers,
  };
  const tabs = [
    ['classe', `Ma classe (${pools.classe.length})`],
    pools.promotions.length && ['promotions', `Promotions (${pools.promotions.length})`],
    ['intervenants', `Intervenants (${pools.intervenants.length})`],
  ].filter(Boolean);
  // L'onglet retenu d'une visite à l'autre peut être devenu vide (autre compte, année sans promo).
  if (!pools[directoryTab]?.length) directoryTab = tabs.find(([id]) => pools[id].length)?.[0] ?? 'classe';

  let query = '';
  const list = h('ul', { class: 'directory' });
  const card = (person) => h('li', {},
    avatar(person),
    h('span', { class: 'directory-text' },
      h('span', { class: 'line name' }, person.name),
      person.group && h('span', { class: 'line muted small' }, person.group),
      /^[^\s@]+@[^\s@]+$/.test(person.email ?? '') && h('a', { class: 'small', href: `mailto:${encodeURI(person.email)}` }, person.email)));
  const show = () => {
    const needle = plain(query.trim());
    const found = (pools[directoryTab] ?? []).filter((person) => plain(`${person.name} ${person.group ?? ''}`).includes(needle));
    list.replaceChildren(...(found.length ? found.map(card) : [h('li', { class: 'muted' }, 'Personne ne correspond.')]));
  };
  show();
  const search = h('input', { id: 'recherche-annuaire', type: 'search', oninput: (e) => { query = e.target.value; show(); } });
  return [
    h('div', { class: 'team-tools' },
      filterChips('Choisir une liste', tabs, directoryTab, (id) => { directoryTab = id; show(); }),
      h('div', { class: 'narrow-field' }, h('label', { for: 'recherche-annuaire' }, 'Chercher une personne ou une promotion'), search)),
    list,
  ];
}

/** Installer le panel sur son téléphone. Rien n'est gardé hors ligne : il faut être connecté. */
function installSection() {
  if (window.matchMedia?.('(display-mode: standalone)').matches) return null;
  const zone = h('section', { class: 'stack' }, h('h2', {}, 'Sur ton téléphone'));
  if (installPrompt) {
    const button = h('button', {
      type: 'button',
      onclick: async () => {
        const prompt = installPrompt;
        installPrompt = null;
        await prompt.prompt();
        button.remove();
      },
    }, 'Installer l\'application');
    zone.append(h('p', { class: 'muted small body-text' }, 'Le panel s\'ouvre alors comme une application, depuis ton écran d\'accueil.'), h('div', { class: 'toolbar' }, button));
  } else {
    zone.append(h('p', { class: 'muted small body-text' }, 'Ajoute le panel à ton écran d\'accueil : sur iPhone, bouton Partager puis « Sur l\'écran d\'accueil » ; sur Android, menu du navigateur puis « Installer l\'application ».'));
  }
  return zone;
}

async function profileView(title) {
  const p = await load('/api/profil');
  title.textContent = p.name;
  const unique = (key) => [...new Set(p.classes.map((c) => c[key]).filter(Boolean))].join(', ');
  return [
    h('div', { class: 'profile' },
      avatar({ id: 'moi', name: p.name }),
      facts([
        ['E-mail', p.email],
        ['Classe', unique('name')],
        ['Promotion', unique('promotion')],
        ['École', unique('school')],
      ])),
    devicesSection(),
    installSection(),
  ];
}

/** Fermer d'ici les sessions ouvertes ailleurs : un téléphone perdu, un ordinateur prêté. */
function devicesSection() {
  const done = h('p', { class: 'muted small', role: 'status' });
  const button = h('button', {
    type: 'button',
    onclick: () => confirmAction(
      'Déconnecter tes autres appareils ?',
      'Tes sessions ouvertes sur d\'autres navigateurs ou téléphones seront fermées, y compris celles où tu as coché « Rester connecté ». Cet appareil reste connecté.',
      'Déconnecter les autres',
      async () => {
        await post('/api/deconnexion-autres');
        done.textContent = 'Tes autres appareils sont déconnectés.';
      },
    ),
  }, 'Déconnecter mes autres appareils');
  return section('Appareils', h('p', { class: 'muted small' }, 'Un téléphone perdu, un ordinateur prêté : ferme d\'ici les sessions ouvertes ailleurs.'), h('div', { class: 'toolbar' }, button, h('button', { type: 'button', onclick: showRetention }, 'Ce qu\'on retient, ou pas')), done);
}

async function newsView() {
  const items = await load('/api/news');
  if (!items.length) return empty('Aucune actualité.');
  return h('ul', { class: 'rows' }, items.map((n) => h('li', {}, h('article', { class: 'grow' },
    h('h2', {}, n.title),
    n.date && h('p', { class: 'muted small' }, dateFormat.format(n.date)),
    n.body && h('p', { class: `body-text${n.body.length > 220 ? ' clamp' : ''}` }, n.body),
    n.body.length > 220 && h('button', { type: 'button', class: 'link', onclick: () => showDialog(n.title, n.date && h('p', { class: 'muted small' }, dateFormat.format(n.date)), h('p', { class: 'body-text' }, n.body)) }, 'Lire la suite')))));
}

let openFolder = '';

const NEW_FOR = 7 * DAY;
const isNew = (file) => file.date !== null && Date.now() - file.date < NEW_FOR;
const extensionOf = (file) => file.fileName.match(/\.([a-z0-9]{1,5})$/i)?.[1].toLowerCase() ?? '';
const fileExtension = (file) => extensionOf(file).toUpperCase() || 'Fichier';

// Le type s'écrit (PDF, DOCX…) sans couleur : l'extension suffit à le reconnaître.
const typeBadge = (file) => h('span', { class: 'tag file-type' }, fileExtension(file));

const IMAGE_TYPES = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp']);
const TEXT_TYPES = new Set(['txt', 'md', 'csv', 'tsv', 'log', 'sql', 'java', 'py', 'js', 'ts', 'c', 'h', 'cpp', 'hpp', 'cs', 'kt', 'php', 'rb', 'go', 'rs', 'sh', 'json', 'xml', 'html', 'css', 'yml', 'yaml']);
const TEXT_PREVIEW_BYTES = 512 * 1024;

/** Ce que l'aperçu sait montrer d'un fichier : pdf, image, text, zip, ou none. */
function previewKind(file) {
  const ext = extensionOf(file);
  if (ext === 'pdf') return 'pdf';
  if (IMAGE_TYPES.has(ext)) return 'image';
  if (TEXT_TYPES.has(ext)) return 'text';
  return ext === 'zip' ? 'zip' : 'none';
}

/** Texte UTF-8, ou null si ces octets n'en sont pas. `stream` tolère une coupure en plein caractère. */
function utf8(bytes, stream = false) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream });
  } catch {
    return null;
  }
}

/** Contenu d'un fichier texte : UTF-16 s'il s'annonce, sinon UTF-8, sinon l'encodage de Windows. */
function decodeText(bytes, cut) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  return utf8(bytes, cut) ?? new TextDecoder('windows-1252').decode(bytes);
}

// Noms de fichiers des archives créées par Windows (page de code 850, absente de TextDecoder).
const CP850 = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´\u00ad±‗¾¶§÷¸°¨·¹³²■\u00a0';
const cp850 = (bytes) => Array.from(bytes, (b) => (b < 128 ? String.fromCharCode(b) : CP850[b - 128])).join('');

/** Noms des fichiers d'une archive ZIP, lus dans son répertoire central, sans rien décompresser. */
function zipEntries(buffer) {
  const view = new DataView(buffer);
  // Fin du répertoire central : cherchée depuis la fin, derrière un commentaire de 64 Ko au plus.
  let end = -1;
  for (let i = buffer.byteLength - 22; i >= Math.max(0, buffer.byteLength - 22 - 65_535); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error('Archive illisible.');
  const count = view.getUint16(end + 10, true);
  let offset = view.getUint32(end + 16, true);
  const names = [];
  for (let n = 0; n < count && offset + 46 <= buffer.byteLength && view.getUint32(offset, true) === 0x02014b50; n++) {
    const nameLength = view.getUint16(offset + 28, true);
    const name = new Uint8Array(buffer, offset + 46, Math.min(nameLength, buffer.byteLength - offset - 46));
    names.push(utf8(name) ?? cp850(name));
    offset += 46 + nameLength + view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true);
  }
  return names.filter((name) => !name.endsWith('/')); // les dossiers ne sont pas des fichiers
}

async function textPreview(blob) {
  const cut = blob.size > TEXT_PREVIEW_BYTES;
  const text = decodeText(new Uint8Array(await blob.slice(0, TEXT_PREVIEW_BYTES).arrayBuffer()), cut);
  return h('div', { class: 'viewer-text' },
    cut && h('p', { class: 'muted small' }, 'Aperçu des 500 premiers Ko : télécharge le fichier pour le lire en entier.'),
    h('pre', {}, text));
}

function zipPreview(buffer) {
  let names;
  try {
    names = zipEntries(buffer);
  } catch {
    return h('p', { class: 'viewer-empty' }, 'Archive illisible : télécharge-la pour l\'ouvrir.');
  }
  const shown = names.slice(0, 200);
  return h('div', { class: 'viewer-text' },
    h('p', { class: 'name' }, `${plural(names.length, 'fichier')} dans l'archive`),
    h('ul', { class: 'zip-list' }, shown.map((name) => h('li', {}, name))),
    names.length > shown.length && h('p', { class: 'muted small' }, `et ${names.length - shown.length} autres`),
    h('p', { class: 'muted small' }, 'Pour les ouvrir, télécharge l\'archive.'));
}

const noPreview = (file) => h('div', { class: 'viewer-empty' },
  typeBadge(file),
  h('p', { class: 'name' }, 'Pas d\'aperçu pour ce fichier'),
  h('p', { class: 'muted' }, 'Ton navigateur ne sait pas afficher ce type de fichier : télécharge-le pour l\'ouvrir.'));

/**
 * Visionneuse : PDF et images servis par le panel en aperçu, texte et archives lus ici,
 * le reste proposé au téléchargement. ← → ou un balayage passent au fichier voisin de la
 * liste, Échap ferme. Un fichier lu pour l'aperçu n'est pas redemandé pour l'enregistrer.
 */
function openViewer(items, index, opener) {
  let current = index;
  let cached = null;
  let reading = null; // lecture en cours, annulée dès qu'on passe à un autre fichier
  const title = h('h2', { id: 'viewer-title' });
  const sub = h('p', { class: 'viewer-sub' });
  const body = h('div', { class: 'viewer-body' });
  const go = (step) => {
    if (current + step < 0 || current + step >= items.length) return;
    current += step;
    show();
  };
  const prev = h('button', { type: 'button', class: 'icon', 'aria-label': 'Fichier précédent', onclick: () => go(-1) }, '‹');
  const next = h('button', { type: 'button', class: 'icon', 'aria-label': 'Fichier suivant', onclick: () => go(1) }, '›');
  const download = h('button', {
    type: 'button',
    class: 'primary-inline',
    onclick: () => {
      const { folder, file } = items[current];
      if (cached?.file === file) return saveBlob(cached.blob, file.fileName);
      return downloadFile(`/api/documents/${folder.id}/${file.id}`, file.fileName, download, body);
    },
  }, 'Télécharger');
  const dialog = h('dialog', {
    class: 'viewer',
    'aria-labelledby': 'viewer-title',
    onclose: () => {
      reading?.abort();
      dialog.remove();
      opener?.focus();
    },
    onkeydown: (e) => {
      if (e.key === 'ArrowLeft') go(-1);
      if (e.key === 'ArrowRight') go(1);
    },
    ...onSwipe(go),
  },
  h('div', { class: 'viewer-head' },
    h('button', { type: 'button', onclick: () => dialog.close() }, 'Fermer'),
    h('div', { class: 'viewer-titles' }, title, sub),
    items.length > 1 && prev,
    items.length > 1 && next,
    download),
  body,
  h('p', { class: 'viewer-hint' }, items.length > 1 ? '← → fichier précédent ou suivant · Échap pour fermer' : 'Échap pour fermer'));

  const show = async () => {
    reading?.abort();
    const { folder, file } = items[current];
    title.textContent = file.title;
    sub.textContent = [folder.name, fileExtension(file), items.length > 1 && `fichier ${current + 1} sur ${items.length}`].filter(Boolean).join(' · ');
    prev.disabled = current === 0;
    next.disabled = current === items.length - 1;
    dialog.querySelector('[role="alert"]')?.remove();
    const named = `/api/documents/${folder.id}/${file.id}?name=${encodeURIComponent(file.fileName)}`;
    const kind = previewKind(file);
    if (kind === 'pdf') {
      return body.replaceChildren(
        h('iframe', { class: 'viewer-frame', src: `${named}&apercu=1`, title: `Aperçu de ${file.title}` }),
        h('a', { class: 'small viewer-tab', href: `${named}&apercu=1`, target: '_blank', rel: 'noopener' }, 'Ouvrir dans un onglet'));
    }
    if (kind === 'image') {
      const unavailable = () => body.replaceChildren(h('p', { class: 'viewer-empty' }, 'Aperçu indisponible pour le moment : télécharge le fichier.'));
      return body.replaceChildren(h('img', { class: 'viewer-image', src: `${named}&apercu=1`, alt: file.title, onerror: unavailable }));
    }
    if (kind === 'none') return body.replaceChildren(noPreview(file));
    body.replaceChildren(h('p', { class: 'viewer-empty muted' }, 'Chargement…'));
    const mine = reading = new AbortController();
    try {
      const blob = await (await api(named, { signal: mine.signal })).blob();
      const content = kind === 'text' ? await textPreview(blob) : zipPreview(await blob.arrayBuffer());
      if (mine.signal.aborted) return; // un autre fichier entre-temps
      cached = { file, blob };
      body.replaceChildren(content);
    } catch (e) {
      if (e.status !== 401 && !mine.signal.aborted) body.replaceChildren(h('p', { class: 'field-error', role: 'alert' }, e.message));
    }
  };
  root.append(dialog);
  dialog.showModal();
  show();
  return dialog;
}

// --- Un dossier entier en ZIP ---
// Assemblé dans le navigateur : le serveur ne garde rien, et n'envoie qu'un fichier à la fois.

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let bit = 0; bit < 8; bit++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1;
  return n;
});

function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** Nom accepté partout, sans chemin ; un doublon devient « cours (2).pdf ». `used` retient ceux déjà pris. */
function safeName(fileName, used = new Set()) {
  const clean = fileName.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/[. ]+$/, '') || 'fichier';
  const dot = clean.lastIndexOf('.');
  const [stem, extension] = dot > 0 ? [clean.slice(0, dot), clean.slice(dot)] : [clean, ''];
  let name = clean;
  // Windows et macOS ne distinguent pas les majuscules.
  for (let n = 2; used.has(name.toLowerCase()); n++) name = `${stem} (${n})${extension}`;
  used.add(name.toLowerCase());
  return name;
}

/** Champs [taille en octets, valeur] mis bout à bout, comme les en-têtes d'un ZIP. */
function record(fields) {
  const view = new DataView(new ArrayBuffer(fields.reduce((sum, [size]) => sum + size, 0)));
  let at = 0;
  for (const [size, value] of fields) {
    if (size === 2) view.setUint16(at, value, true);
    else view.setUint32(at, value, true);
    at += size;
  }
  return view.buffer;
}

/** ZIP sans compression : PDF, images et présentations sont déjà compressés. */
function zipBlob(entries) {
  const parts = [];
  const directory = [];
  let offset = 0;
  let directorySize = 0;
  for (const { name, blob, crc, date } of entries) {
    const bytes = new TextEncoder().encode(name);
    const at = new Date(date || Date.now());
    const common = [
      [2, 20], [2, 0x0800], [2, 0], // version requise, noms en UTF-8, aucune compression
      [2, (at.getHours() << 11) | (at.getMinutes() << 5) | (at.getSeconds() >> 1)],
      [2, (Math.max(0, at.getFullYear() - 1980) << 9) | ((at.getMonth() + 1) << 5) | at.getDate()],
      [4, crc], [4, blob.size], [4, blob.size], [2, bytes.length], [2, 0],
    ];
    parts.push(record([[4, 0x04034b50], ...common]), bytes, blob);
    // Créée « sous Unix » (3) : sinon, unzip lit les noms dans l'encodage de MS-DOS et abîme les accents.
    directory.push(record([[4, 0x02014b50], [2, (3 << 8) | 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0o100644 * 65_536], [4, offset]]), bytes);
    offset += 30 + bytes.length + blob.size;
    directorySize += 46 + bytes.length;
  }
  const end = record([[4, 0x06054b50], [2, 0], [2, 0], [2, entries.length], [2, entries.length], [4, directorySize], [4, offset], [2, 0]]);
  return new Blob([...parts, ...directory, end], { type: 'application/zip' });
}

const ZIP_MAX_BYTES = 500 * 1024 * 1024; // au-delà, un téléphone manquerait de mémoire
const ZIP_MAX_FAILURES = 3; // d'affilée : MyGES est en panne, inutile d'insister
const BUSY_WAIT_MS = 5_000;
const BUSY_RETRIES = 13; // une minute : la fenêtre de la limite du serveur

/** Dossier en cours de téléchargement, un seul à la fois : { key, name, node, stop }. */
let bundle = null;

const pause = (ms, signal) => new Promise((resolve) => {
  setTimeout(resolve, ms);
  signal.addEventListener('abort', resolve, { once: true });
});

/** Un fichier du dossier et sa somme de contrôle, ou null s'il n'a pas pu être lu. */
async function readFile(path, signal) {
  for (let attempt = 0; !signal.aborted; attempt++) {
    try {
      const blob = await (await api(path, { signal })).blob();
      return { blob, crc: crc32(new Uint8Array(await blob.arrayBuffer())) };
    } catch (e) {
      // 429 : un autre téléchargement est en cours, ou trop de demandes en une minute.
      if (e.status !== 429 || attempt === BUSY_RETRIES) return null;
      await pause(BUSY_WAIT_MS, signal);
    }
  }
  return null;
}

/** Lit les fichiers un par un, puis enregistre l'archive. Rend la phrase à afficher. */
async function downloadFolder(folder, signal, progress) {
  const entries = [];
  const missing = [];
  const used = new Set();
  let size = 0;
  let failures = 0;
  for (const [i, file] of folder.files.entries()) {
    progress(i + 1);
    const read = size < ZIP_MAX_BYTES && failures < ZIP_MAX_FAILURES
      ? await readFile(`/api/documents/${folder.id}/${file.id}?name=${encodeURIComponent(file.fileName)}`, signal)
      : null;
    if (signal.aborted) return 'Téléchargement annulé.';
    failures = read ? 0 : failures + 1;
    if (!read) {
      missing.push(file.title);
      continue;
    }
    size += read.blob.size;
    entries.push({ name: safeName(file.fileName, used), date: file.date, ...read });
  }
  if (!entries.length) return 'Aucun fichier n\'a pu être lu. Réessaie dans un instant.';
  saveBlob(zipBlob(entries), `${safeName(folder.name)}.zip`);
  if (!missing.length) return `${plural(entries.length, 'fichier')} dans l'archive.`;
  const others = missing.length - 5;
  return `${plural(entries.length, 'fichier')} dans l'archive. À télécharger à part : ${missing.slice(0, 5).join(', ')}${others > 0 ? ` et ${plural(others, 'autre')}` : ''}.`;
}

/**
 * Bouton « Tout télécharger » d'un dossier. Il devient « Annuler » pendant l'opération, qui
 * continue si on change d'écran : revenir au dossier retrouve le même bouton, avec son avancée.
 */
function bundleTools(folder) {
  const key = withYear(`/api/documents/${folder.id}`); // les documents annuels changent avec l'année
  if (bundle?.key === key) return bundle.node;
  const label = 'Tout télécharger';
  const status = h('p', { class: 'muted small', role: 'status' });
  const button = h('button', {
    type: 'button',
    onclick: async () => {
      if (bundle?.node === node) return bundle.stop.abort();
      if (bundle) {
        status.textContent = `Un dossier à la fois : « ${bundle.name} » est en cours.`;
        return;
      }
      const stop = new AbortController();
      bundle = { key, name: folder.name, node, stop };
      status.textContent = '';
      try {
        status.textContent = await downloadFolder(folder, stop.signal, (n) => { button.textContent = `Annuler (${n} sur ${folder.files.length})`; });
      } catch {
        status.textContent = 'Archive impossible à créer : télécharge les fichiers un par un.';
      }
      bundle = null;
      button.textContent = label;
    },
  }, label);
  const node = h('div', { class: 'bundle' }, button, status);
  return node;
}

const SEMESTERLESS = 'Autres matières';
const ALL_YEAR = 'Toute l\'année';

/** Tous les dossiers à la fois, avec leurs fichiers (null si un dossier ne répond pas). */
async function loadFolders() {
  const sources = await load(withYear('/api/documents'));
  return Promise.all(sources.map(async (source) => ({ ...source, files: await load(withYear(`/api/documents/${source.id}`)).catch((e) => (e.status === 401 ? Promise.reject(e) : null)) })));
}

async function documentsView() {
  const picker = await yearField();
  // Tous les dossiers à la fois : leurs effectifs, les nouveautés et la recherche en ont besoin.
  const folders = await loadFolders();
  const explorer = h('div', { class: 'explorer' });
  const pane = h('div', { class: 'files stack' });
  const buttons = {};
  let category = '';
  let paneTitle = null;

  const flat = () => folders.flatMap((folder) => (folder.files ?? []).map((file) => ({ folder, file })));
  const newest = (a, b) => b.file.date - a.file.date;

  /** Ligne d'un fichier ; `list` est la liste que la visionneuse parcourt depuis lui. */
  const fileRow = (list, index, showFolder) => {
    const { folder, file } = list[index];
    const preview = h('button', { type: 'button', class: 'pv', 'aria-label': `Aperçu de ${file.title}`, onclick: () => openViewer(list, index, preview) }, 'Aperçu');
    const download = h('button', {
      type: 'button',
      'aria-label': `Télécharger ${file.title}`,
      onclick: () => downloadFile(`/api/documents/${folder.id}/${file.id}`, file.fileName, download, pane),
    }, 'Télécharger');
    return h('li', { class: 'file' },
      typeBadge(file),
      h('span', { class: 'file-info' },
        h('span', { class: 'line name' }, file.title, isNew(file) && h('span', { class: 'new' }, 'Nouveau')),
        h('span', { class: 'line muted small' }, [showFolder && folder.name, file.date && dateFormat.format(file.date)].filter(Boolean).join(', '))),
      h('span', { class: 'file-actions' }, preview, download));
  };
  const fileList = (list, showFolder) => h('ul', { class: 'rows' }, list.map((_, i) => fileRow(list, i, showFolder)));
  const markOpen = (id) => {
    for (const [key, button] of Object.entries(buttons)) {
      if (key === id) button.setAttribute('aria-current', 'true');
      else button.removeAttribute('aria-current');
    }
  };

  const showNone = () => {
    openFolder = '';
    markOpen('');
    explorer.removeAttribute('data-open');
    pane.replaceChildren(empty('Choisis un dossier pour voir ses fichiers.'));
  };

  const showFolder = (folder) => {
    openFolder = folder.id;
    markOpen(folder.id);
    explorer.setAttribute('data-open', 'true');
    const back = h('button', {
      type: 'button',
      class: 'only-narrow',
      onclick: () => {
        showNone();
        buttons[folder.id].focus();
      },
    }, 'Tous les dossiers');
    const heading = h('h2', { tabindex: '-1' }, folder.name);
    paneTitle = heading;
    if (!folder.files) return pane.replaceChildren(back, heading, h('p', { class: 'field-error', role: 'alert' }, 'Ce dossier est indisponible pour le moment.'));

    const categories = [...new Set(folder.files.map((file) => file.category).filter(Boolean))];
    const list = h('div', { class: 'stack' });
    const showCategory = () => {
      const shown = folder.files.filter((file) => !category || file.category === category);
      const groups = new Map();
      for (const file of shown) groups.set(file.category, [...(groups.get(file.category) ?? []), { folder, file }]);
      list.replaceChildren(...(shown.length
        ? [...groups].map(([name, items]) => h('section', { class: 'stack' }, name && h('h3', { class: 'day-title' }, `${name} (${items.length})`), fileList(items, false)))
        : [empty('Aucun document ici.')]));
    };
    category = '';
    showCategory();
    const filters = categories.length > 1 && filterChips('Filtrer par catégorie', [['', `Tout (${folder.files.length})`], ...categories.map((name) => [name, `${name} (${folder.files.filter((f) => f.category === name).length})`])], '', (id) => { category = id; showCategory(); });
    const latest = folder.files.reduce((max, file) => Math.max(max, file.date ?? 0), 0);
    pane.replaceChildren(...[back,
      h('div', { class: 'pane-head' }, heading, h('span', { class: 'muted small' }, [plural(folder.files.length, 'fichier'), latest && `mis à jour le ${shortFormat.format(latest)}`].filter(Boolean).join(' · '))),
      folder.files.length > 1 && bundleTools(folder),
      filters, list].filter(Boolean));
  };

  const showResults = (query) => {
    const needle = plain(query.trim());
    if (!needle) return openFolder ? showFolder(folders.find((f) => f.id === openFolder)) : showNone();
    const found = flat().filter(({ file }) => plain(file.title).includes(needle)).slice(0, 40);
    explorer.setAttribute('data-open', 'true');
    pane.replaceChildren(h('h2', {}, plural(found.length, 'résultat')), found.length ? fileList(found, true) : empty('Aucun fichier ne correspond.'));
  };

  // Dossiers rangés par semestre ; les documents annuels à part, en dernier.
  const groups = new Map();
  for (const folder of folders) {
    const group = folder.id === 'annual' ? ALL_YEAR : folder.semester || SEMESTERLESS;
    groups.set(group, [...(groups.get(group) ?? []), folder]);
  }
  const rank = (name) => (name === ALL_YEAR ? 2 : name === SEMESTERLESS ? 1 : 0);
  const ordered = [...groups].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b, 'fr', { numeric: true }));
  const folderButton = (folder) => {
    const fresh = folder.files?.filter(isNew).length ?? 0;
    buttons[folder.id] = h('button', {
      type: 'button',
      onclick: () => {
        showFolder(folder);
        paneTitle.focus();
      },
    },
    h('span', { class: 'folder-name' },
      h('span', { class: 'name' }, folder.name),
      h('span', { class: 'muted small' }, folder.files ? plural(folder.files.length, 'fichier') : 'Indisponible')),
    fresh > 0 && h('span', { class: 'new' }, fresh > 1 ? `${fresh} nouveaux` : '1 nouveau'));
    return h('li', { class: 'flush' }, buttons[folder.id]);
  };
  // Nouveautés de la semaine en tête ; sans nouveauté, les derniers ajouts.
  const dated = flat().filter(({ file }) => file.date).sort(newest);
  const fresh = dated.filter(({ file }) => isNew(file)).slice(0, 8);
  const recent = fresh.length ? fresh : dated.slice(0, 4);
  const recentCard = (item, i) => {
    const card = h('button', { type: 'button', class: 'recent', 'aria-label': `Aperçu de ${item.file.title}`, onclick: () => openViewer(recent, i, card) },
      h('span', { class: 'recent-top' }, typeBadge(item.file), h('span', { class: 'muted small' }, relativePast(item.file.date))),
      h('span', { class: 'name' }, item.file.title),
      h('span', { class: 'muted small' }, item.folder.name));
    return h('li', {}, card);
  };

  explorer.append(
    ...(recent.length ? [h('div', { class: 'recents' }, section(fresh.length ? `Nouveautés de la semaine (${fresh.length})` : 'Derniers ajouts', h('ul', { class: 'recent-grid' }, recent.map(recentCard))))] : []),
    h('ul', { class: 'folders rows', 'aria-label': 'Dossiers' }, ordered.flatMap(([name, list]) => [
      ordered.length > 1 && h('li', { class: 'folder-group' }, name),
      ...list.map(folderButton),
    ])),
    pane);

  const previous = folders.find((folder) => folder.id === openFolder);
  if (previous) showFolder(previous);
  else showNone();
  const search = h('input', { id: 'recherche', type: 'search', oninput: (e) => showResults(e.target.value) });
  return [
    h('div', { class: 'team-tools' }, picker, h('div', { class: 'wide-field' }, h('label', { for: 'recherche' }, 'Rechercher dans tous les dossiers'), search)),
    explorer,
  ];
}

/** « aujourd'hui », « hier », « il y a 3 jours », puis la date. */
function relativePast(date) {
  const days = calendarDay(Date.now()) - calendarDay(date);
  if (days <= 0) return 'aujourd\'hui';
  if (days === 1) return 'hier';
  return days < 30 ? `il y a ${days} jours` : shortFormat.format(date);
}

// --- Aller à… (Ctrl K) ---

const PALETTE_PAGES = ['accueil', 'agenda', 'notes', 'projets', 'examens', 'absences', 'documents', 'actualites', 'evenements', 'annuaire', 'profil'];
// Combien de résultats par famille : un même cours revient chaque semaine.
const PALETTE_LIMITS = { Pages: PALETTE_PAGES.length, Cours: 5, Rendus: 3, Notes: 4, Documents: 5, Événements: 3, Actualités: 3 };
const PALETTE_ORDER = Object.keys(PALETTE_LIMITS);
const goTo = (hash) => () => { location.hash = hash; };

/** Ce que l'accueil a chargé, rendu cherchable. */
function paletteItems(data) {
  const now = Date.now();
  return [
    ...(data.courses ?? []).filter((c) => c.end > now).map((c) => ({ group: 'Cours', icon: 'calendar', label: c.name, hint: [`${day(c.start)}, ${time(c.start)}`, c.place].filter(Boolean).join(' · '), go: () => showCourse(c) })),
    ...(data.deadlines ?? []).map((p) => ({ group: 'Rendus', icon: 'flag', label: p.name, hint: `${capitalize(relative(p.date))}, ${deadline(p.date)}`, go: goTo(`#projet/${p.id}`) })),
    ...(data.events ?? []).map((e) => ({ group: 'Événements', icon: 'star', label: e.title, hint: `${shortFormat.format(e.date)}, ${time(e.date)}`, go: () => showEvent(e) })),
    ...(data.news ?? []).map((n) => ({ group: 'Actualités', icon: 'news', label: n.title, hint: n.date ? dateFormat.format(n.date) : '', go: goTo('#actualites') })),
  ];
}

/** Les matières de l'année affichée : la moyenne et le semestre servent de repères. */
function noteItems(semesters) {
  const year = schoolYear ? ` · ${yearLabel(schoolYear)}` : '';
  return semesters.flatMap((semester) => semester.subjects.map((subject) => {
    const value = subjectValue(subject);
    const hint = [semester.name, value === null ? 'Pas de note' : `${grade(value)} / 20`, subject.teacher].filter(Boolean).join(' · ');
    return { group: 'Notes', icon: 'notes', label: subject.name, hint: hint + year, go: () => showSubject(subject) };
  }));
}

/** Les fichiers de tous les dossiers ; un appui ouvre la visionneuse sur ce seul fichier. */
const documentItems = (folders) => folders.flatMap((folder) => (folder.files ?? []).map((file) => ({
  group: 'Documents',
  icon: 'docs',
  label: file.title,
  hint: [folder.name, file.date && dateFormat.format(file.date)].filter(Boolean).join(', '),
  go: () => openViewer([{ folder, file }], 0, null),
})));

function openPalette() {
  setMenu(false);
  const pages = PALETTE_PAGES.map((id) => ({ group: 'Pages', icon: VIEWS[id].icon, label: VIEWS[id].label, hint: '', go: goTo(`#${id}`) }));
  let items = pages;
  const loaded = { home: [], notes: [], documents: [] };
  let shown = [];
  let active = 0;

  const input = h('input', {
    type: 'text',
    role: 'combobox',
    'aria-label': 'Aller à',
    'aria-expanded': 'true',
    'aria-controls': 'palette-list',
    'aria-autocomplete': 'list',
    placeholder: 'Une page, un cours, un rendu…',
    autocomplete: 'off',
    spellcheck: 'false',
    enterkeyhint: 'go',
  });
  const list = h('div', { id: 'palette-list', role: 'listbox', 'aria-label': 'Résultats' });
  const none = h('p', { class: 'palette-empty muted', 'aria-hidden': 'true' });
  // Lue par les lecteurs d'écran à chaque saisie : le nombre de résultats, ou leur absence.
  const status = h('p', { class: 'sr-only', role: 'status' });
  // Les documents demandent une requête par dossier : dits à l'écran pendant qu'ils arrivent.
  const wait = h('p', { class: 'palette-hint small muted' });
  const dialog = h('dialog', {
    class: 'sheet palette',
    'aria-label': 'Aller à',
    onclose: () => dialog.remove(),
    onclick: (e) => {
      if (e.target === dialog) dialog.close();
    },
  },
  h('div', { class: 'palette-field' }, icon('search'), input, h('button', { type: 'button', onclick: () => dialog.close() }, 'Fermer')),
  list,
  none,
  status,
  wait,
  h('p', { class: 'palette-hint small muted' }, 'Pages, puis cours des 6 prochaines semaines, rendus, notes, documents, événements et actualités.'));

  const open = (item) => {
    dialog.close();
    item.go();
  };
  const draw = () => {
    const words = plain(input.value).split(/\s+/).filter(Boolean);
    const counts = {};
    shown = (words.length ? items : pages).filter((item) => {
      if (words.some((word) => !plain(`${item.label} ${item.hint}`).includes(word))) return false;
      counts[item.group] = (counts[item.group] ?? 0) + 1;
      return counts[item.group] <= PALETTE_LIMITS[item.group];
    });
    active = Math.min(active, Math.max(shown.length - 1, 0));
    const groups = [];
    const options = shown.map((item, i) => {
      if (item.group !== groups.at(-1)?.name) groups.push({ name: item.group, options: [] });
      const option = h('div', { id: `palette-option-${i}`, role: 'option', class: 'palette-option', 'aria-selected': String(i === active), onclick: () => open(item) },
        h('span', { class: 'palette-icon' }, icon(item.icon)),
        h('span', { class: 'grow' }, h('span', { class: 'line name' }, item.label), item.hint && h('span', { class: 'line small muted' }, item.hint)));
      groups.at(-1).options.push(option);
      return option;
    });
    // Un groupe nommé par son titre : lu au passage d'un résultat à l'autre.
    list.replaceChildren(...groups.map(({ name, options: members }) => h('div', { role: 'group', 'aria-label': name },
      h('p', { class: 'palette-group', 'aria-hidden': 'true' }, name), members)));
    none.textContent = shown.length ? '' : 'Rien ne correspond.';
    input.setAttribute('aria-expanded', String(shown.length > 0));
    if (shown.length) input.setAttribute('aria-activedescendant', `palette-option-${active}`);
    else input.removeAttribute('aria-activedescendant');
    options[active]?.scrollIntoView({ block: 'nearest' });
  };
  const announce = () => { status.textContent = shown.length ? `${shown.length} résultat${shown.length > 1 ? 's' : ''}` : 'Aucun résultat'; };

  // Les familles gardent l'ordre de PALETTE_ORDER ; le tri est stable, l'ordre d'origine reste dans chacune.
  const refresh = () => {
    items = [...pages, ...loaded.home, ...loaded.notes, ...loaded.documents].sort((a, b) => PALETTE_ORDER.indexOf(a.group) - PALETTE_ORDER.indexOf(b.group));
    if (!dialog.isConnected) return;
    draw();
    if (input.value) announce();
  };
  let documentsAsked = false;
  const askDocuments = () => {
    if (documentsAsked) return;
    documentsAsked = true;
    wait.textContent = 'Recherche aussi dans les documents…';
    loadFolders().then((folders) => { loaded.documents = documentItems(folders); }, () => {}).finally(() => {
      wait.textContent = '';
      refresh();
    });
  };
  input.addEventListener('input', () => {
    if (input.value.trim()) askDocuments();
    active = 0;
    draw();
    announce();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % (shown.length || 1);
      draw();
    }
    if (e.key === 'Enter' && shown[active]) {
      e.preventDefault();
      open(shown[active]);
    }
  });

  draw();
  root.append(dialog);
  dialog.showModal();
  input.focus();
  // L'accueil et les notes sont chargés à l'ouverture (un appel chacun, déjà en mémoire s'ils datent de moins
  // d'une minute) ; les pages restent utilisables en attendant leur réponse.
  load('/api/home').then((data) => { loaded.home = paletteItems(data); refresh(); }, () => {});
  load(withYear('/api/notes')).then((semesters) => { loaded.notes = noteItems(semesters); refresh(); }, () => {});
}

// --- Démarrage ---

window.addEventListener('hashchange', () => {
  if (main?.isConnected) render();
});

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
});

// Un onglet laissé ouvert garde l'heure et les données de son dernier dessin : au retour, on le
// redessine s'il est trop vieux. Si la session s'est éteinte entre-temps, cette lecture le dira.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !main?.isConnected || root.querySelector('dialog')) return;
  if (Date.now() - shownAt > (currentView === 'accueil' ? CACHE_MS : STALE_MS)) render({ quiet: true });
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && plus?.getAttribute('aria-expanded') === 'true') {
    // Le focus était dans le menu qui disparaît : le rendre au bouton Plus plutôt que de le perdre.
    const inside = more?.contains(e.target);
    setMenu(false);
    if (inside) plus.focus();
  }
  const typing = ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target?.tagName);
  // Ctrl K (ou Cmd K), ou « / » hors d'un champ. Jamais une deuxième fenêtre par-dessus une autre,
  // mais le raccourci reste à nous : sinon le navigateur ouvrirait sa propre recherche.
  const modified = e.ctrlKey || e.metaKey || e.altKey;
  const shortcut = ((e.ctrlKey || e.metaKey) && e.key?.toLowerCase() === 'k') || (e.key === '/' && !typing && !modified);
  if (shortcut && main?.isConnected) {
    e.preventDefault();
    if (!root.querySelector('dialog')) openPalette();
    return;
  }
  // Alt ← est le « Précédent » du navigateur, et une fenêtre ouverte garde ses flèches pour elle.
  if (!main?.isConnected || currentView !== 'agenda' || typing || modified || root.querySelector('dialog')) return;
  if (e.key === 'ArrowLeft') stepAgenda(-1);
  if (e.key === 'ArrowRight') stepAgenda(1);
});

// Lien « Ouvrir le panel » de /panel sur Discord : un ticket à usage unique, dans le
// fragment de l'adresse (jamais envoyé au serveur). Il est retiré de l'adresse avant
// tout, pour ne rester ni dans l'historique ni dans un favori. S'il a expiré, une
// session déjà ouverte sur cet appareil sert quand même.
const ticket = /^#connexion=([A-Za-z0-9_-]{43})$/.exec(location.hash)?.[1];
if (ticket) history.replaceState(null, '', location.pathname);
const opening = ticket
  ? post('/api/connexion', { ticket }).catch((e) => api('/api/session').catch(() => { throw e; }))
  : api('/api/session');
opening.then(({ name }) => showShell(name), (e) => {
  // 400 : lien de Discord déjà servi ou périmé. Le reste est une panne ou un refus.
  if (e.status !== 401) showLogin(e.message, e.status !== 400);
});
