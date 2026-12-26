// Interface du panel : le vrai app.js, sur un DOM minimal, contre le vrai serveur.
// Vérifie le parcours et chaque écran ; le rendu CSS, lui, demande un navigateur.
process.env.TZ = 'Europe/Paris';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const vm = require('node:vm');
const zlib = require('node:zlib');
const { dist, json, redirect } = require('./helpers');
const { tempDir } = require('./tmp');

const { createPanel } = dist('panel/app.js');
const source = fs.readFileSync(path.join(__dirname, '..', 'assets', 'panel', 'app.js'), 'utf-8');

class El {
    constructor(tag) {
        Object.assign(this, { tag, attrs: {}, kids: [], parent: null, listeners: {}, className: '', value: '', disabled: false, hidden: false, style: { vars: {}, setProperty(k, v) { this.vars[k] = v; } } });
    }
    setAttribute(k, v) {
        this.attrs[k] = String(v);
        if (k === 'selected') this.selected = true;
    }
    removeAttribute(k) { delete this.attrs[k]; }
    getAttribute(k) { return this.attrs[k] ?? null; }
    addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
    adopt(items) { return items.map((c) => (typeof c === 'string' ? c : Object.assign(c, { parent: this }))); }
    append(...items) { this.kids.push(...this.adopt(items)); }
    prepend(...items) { this.kids.unshift(...this.adopt(items)); }
    replaceChildren(...items) { this.kids = this.adopt(items); }
    remove() { this.parent?.kids.splice(this.parent.kids.indexOf(this), 1); }
    focus() { this.focused = true; }
    scrollIntoView() { this.scrolled = true; }
    showModal() {}
    close() { return this.fire('close'); }
    click() { return this.fire('click'); }
    fire(type, event = {}) { return Promise.all((this.listeners[type] ?? []).map((fn) => fn({ target: this, preventDefault() {}, ...event }))); }
    get textContent() { return this.kids.map((c) => (typeof c === 'string' ? c : c.textContent)).join(' '); }
    set textContent(text) { this.kids = [String(text)]; }
    all(match, found = []) {
        for (const c of this.kids) {
            if (typeof c === 'string') continue;
            if (match(c)) found.push(c);
            c.all(match, found);
        }
        return found;
    }
    get parentNode() { return this.parent; }
    /** Encore dans la page ? Un élément remplacé garde son `parent`, mais n'est plus parmi ses enfants. */
    get isConnected() { return this.isRoot || (!!this.parent?.kids.includes(this) && this.parent.isConnected); }
    contains(other) {
        for (let node = other; node; node = node.parent) if (node === this) return true;
        return false;
    }
    // Deux formes suffisent : [role="alert"], et une balise suivie ou non d'une classe.
    querySelector(selector) {
        const [tag, className] = selector.split('.');
        return this.all((e) => (selector === '[role="alert"]' ? e.attrs.role === 'alert' : e.tag === tag && (!className || e.className.split(' ').includes(className))))[0] ?? null;
    }
}

let port;
let server;
test.before(() => new Promise((resolve) => {
    const sessionsFile = path.join(tempDir('panel-ui-'), 'panel_sessions.json');
    server = createPanel({ trustProxy: false, sessionsFile, ticketsDir: process.env.PANEL_TICKETS_DIR });
    server.listen(0, '127.0.0.1', () => {
        port = server.address().port;
        resolve();
    });
}));
test.after(() => server.close());

/** Navigateur minimal : cookie gardé d'une requête à l'autre, comme le ferait le vrai. */
function browser({ storage, cookie: startCookie = '', hash = '', clock = 0 } = {}) {
    let cookie = startCookie;
    let rawCookie = '';
    const blobs = [];
    const requests = [];
    const aborted = [];
    const intervals = [];
    let pending = 0;
    let failure = null;
    const send = (url, { method = 'GET', headers = {}, body, signal } = {}) => new Promise((resolve, reject) => {
        requests.push(url);
        if (failure && (failure.url ?? url) === url) {
            const { status, html } = failure;
            failure = null;
            resolve(new Response(html, { status, headers: { 'content-type': 'text/html' } }));
            return;
        }
        const all = { ...headers, ...(cookie ? { Cookie: cookie } : {}), ...(method === 'POST' ? { Origin: `http://127.0.0.1:${port}` } : {}) };
        let done = false;
        const req = http.request({ host: '127.0.0.1', port, method, path: url, headers: all }, (res) => {
            const chunks = [];
            res.on('data', (c) => chunks.push(c));
            res.on('end', () => {
                done = true;
                const set = res.headers['set-cookie']?.[0];
                if (set) {
                    rawCookie = set;
                    cookie = /Max-Age=0/.test(set) ? '' : set.split(';')[0];
                }
                const h = new Headers();
                for (const [k, v] of Object.entries(res.headers)) if (typeof v === 'string') h.set(k, v);
                resolve(new Response(Buffer.concat(chunks), { status: res.statusCode, headers: h }));
            });
        });
        req.on('error', reject);
        signal?.addEventListener('abort', () => {
            if (done) return; // déjà reçue en entier : rien à annuler
            aborted.push(url);
            req.destroy(signal.reason);
        });
        req.end(body);
    });

    const root = Object.assign(new El('div'), { isRoot: true });
    const copied = [];
    const windowListeners = {};
    const documentListeners = {};
    const fakeDocument = { getElementById: () => root, createElement: (tag) => new El(tag), createElementNS: (_, tag) => new El(tag), title: '', visibilityState: 'visible', addEventListener: (type, fn) => { documentListeners[type] = fn; } };
    const location = { hash, pathname: '/' };
    const fakeWindow = { addEventListener: (type, fn) => { windowListeners[type] = fn; }, scrollTo(x, y) { this.lastScroll = y; }, scrollY: 0 };
    const context = vm.createContext({
        document: fakeDocument,
        window: fakeWindow,
        location,
        history: { replaceState() { location.hash = ''; } },
        fetch: (...args) => {
            pending++;
            return send(...args).finally(() => { pending--; });
        },
        ...(storage ? { sessionStorage: storage } : {}),
        URL: { createObjectURL: (blob) => { blobs.push(blob); return 'blob:x'; }, revokeObjectURL() {} },
        setTimeout: () => 0,
        clearTimeout() {},
        setInterval: (fn) => intervals.push(fn),
        encodeURIComponent,
        navigator: { clipboard: { writeText: async (text) => { copied.push(text); } } },
        Blob,
        TextDecoder,
        TextEncoder,
        AbortController,
    });
    if (clock) vm.runInContext(`Date.now = () => ${clock}`, context); // l'heure vue par le panel
    vm.runInContext(source, context);

    // Attend la fin des demandes, puis 60 ms de calme : un délai fixe seul échouait sur une machine
    // chargée. Une réponse que le test retient exprès ne fait pas attendre plus de deux secondes.
    const settle = async () => {
        const limit = performance.now() + 2_000;
        for (let calm = 0; calm < 12; calm++) {
            await new Promise((resolve) => setTimeout(resolve, 5));
            if (pending && performance.now() < limit) calm = 0;
        }
    };
    return {
        root,
        context,
        window: fakeWindow,
        blobs,
        copied,
        requests,
        aborted,
        windowListeners,
        documentListeners,
        setClock: (time) => vm.runInContext(`Date.now = () => ${time}`, context),
        /** Une minute passe : les tâches périodiques de la page se lancent. */
        async tick() {
            for (const fn of intervals) fn();
            await settle();
        },
        /** La prochaine demande échoue, ou la prochaine à `url`. */
        failNext: (status, html, url) => { failure = { status, html, url }; },
        lastCookie: () => rawCookie,
        cookieValue: () => cookie,
        settle,
        text: () => root.textContent,
        byId: (id) => root.all((e) => e.attrs.id === id)[0],
        folder: (label) => root.all((e) => e.tag === 'ul' && e.className === 'folders rows')[0]?.all((e) => e.tag === 'button' && e.textContent.includes(label))[0],
        button: (label) => root.all((e) => e.tag === 'button' && e.textContent.includes(label))[0],
        alerts: () => root.all((e) => e.attrs.role === 'alert' && !e.hidden).map((e) => e.textContent).filter(Boolean),
        async go(hash) {
            location.hash = `#${hash}`;
            windowListeners.hashchange();
            await settle();
        },
        async signIn(username, password) {
            this.byId('username').value = username;
            this.byId('password').value = password;
            await root.all((e) => e.tag === 'form')[0].fire('submit');
            await settle();
        },
    };
}

const now = Date.now();
const H = 3_600_000;
const course = (id, startIn, name) => ({
    reservation_id: id, name, start_date: now + startIn * H, end_date: now + (startIn + 2) * H, teacher: 'M. Bernard', type: 'Cours', modality: 'Présentiel',
    rooms: [{ name: 'Salle 12', floor: '2ème étage', campus: 'NATION1' }],
    discipline: { rc_id: 42, trimester: 'Semestre 1', student_group_name: 'Groupe A', nb_students: 24 },
});

function mygesMock(overrides = []) {
    const routes = [
        ...overrides,
        ['oauth', (_, init) => (Buffer.from(init.headers.Authorization.slice(6), 'base64').toString().endsWith(':bon')
            ? redirect('x:/#access_token=t&token_type=bearer&expires_in=3600')
            : json(401, {}))],
        ['/me/profile', () => json(200, { result: { firstname: 'Inès', name: 'Morel' } })],
        ['/grades', () => json(200, { result: [
            { course: 'T1 - Réseaux', trimester_name: 'Semestre 1', average: 13.25, ects: '4.0', grades: [12, 14.5], exam: 13, teacher_last_name: 'Bernard', absences: 1 },
            { course: 'T1 - Anglais', trimester_name: 'Semestre 1', ccaverage: 11, grades: [11] },
        ] })],
        ['/absences', () => json(200, { result: [{ course_name: 'Réseaux', date: now - 48 * H, justified: false }, { course_name: 'Anglais', date: now - 96 * H, justified: true }] })],
        ['/projects', () => json(200, { result: [{ project_id: 1, name: 'Projet Web', course_name: 'Web', steps: [{ psp_id: 1, psp_limit_date: now + 30 * H, psp_type: 'Rendu' }] }] })],
        ['/practicals', () => json(200, { result: [{ project_id: 2, name: 'TP Linux', steps: [{ psp_id: 2, psp_limit_date: now + 240 * H, psp_type: 'Compte rendu' }] }] })],
        ['/agenda', () => json(200, { result: [course(1, 3, 'T1 - Réseaux'), course(2, 26, 'T1 - Anglais')] })],
        ['/news', () => json(200, { result: { content: [{ ne_id: 1, title: 'Fermeture du campus', summary: 'Le campus ferme le 11.', date: now - H }] } })],
        ['/courses', () => json(200, { result: [{ rc_id: 42, name: 'T1 - Réseaux', has_documents: true, trimester: 'Semestre 1' }] })],
        ['/me/42/syllabus', () => json(200, { result: [{ ects: 4, coef: 2, control_types: [{ evaluation_label: 'Projet' }], prerequisite: 'Bases <b>réseau</b>', detail_plan: 'Routage', seance_details: [{ number: 1, content: 'Introduction' }] }] })],
        ['/me/42/files/7', () => new Response('%PDF', { headers: { 'content-type': 'application/pdf' } })],
        ['/me/42/files', () => json(200, { result: [{ oc_id: 7, label: 'Cours 1', extension: '.pdf', update_date: now }] })],
    ];
    globalThis.fetch = async (url, init = {}) => {
        for (const [pattern, respond] of routes) {
            if (String(url).includes(pattern)) return respond(String(url), init);
        }
        if (String(url).endsWith('/me')) return json(200, { result: { normalized_role: 'student', uid: 7 } });
        return json(200, { result: [] });
    };
}

test('lien « Ouvrir le panel » de Discord : connecté sans mot de passe, ticket retiré de l\'adresse ; déjà servi, le formulaire le dit', async (t) => {
    t.mock.method(console, 'log', () => {});
    t.mock.method(console, 'error', () => {});
    mygesMock();
    const { createTicket } = dist('utils/panelTicket.js');
    const secret = createTicket(process.env.PANEL_TICKETS_DIR, 'ui-ticket', { token_type: 'bearer', access_token: 't', expires_at: now + H }, 'i.morel');

    const page = browser({ hash: `#connexion=${secret}` });
    assert.strictEqual(page.context.location.hash, '', 'retiré de l\'adresse avant toute requête');
    await page.settle();
    assert.match(page.text(), /Bonjour Inès/);
    assert.strictEqual(page.byId('password'), undefined);
    assert.ok(!page.requests.some((url) => url.includes(secret)), 'jamais dans une adresse demandée au serveur');

    const reused = browser({ hash: `#connexion=${secret}` });
    await reused.settle();
    assert.ok(reused.byId('password'), 'formulaire de connexion');
    assert.match(reused.alerts().join(), /déjà servi/);
});

test('parcours complet : connexion, chaque écran, téléchargement, déconnexion', async (t) => {
    t.mock.method(console, 'log', () => {});
    t.mock.method(console, 'error', () => {});
    mygesMock();
    const page = browser();
    await page.settle();
    assert.match(page.text(), /Service non officiel/);

    await page.signIn('i.morel', 'mauvais');
    assert.match(page.alerts().join(), /incorrect/);
    assert.strictEqual(page.byId('password').value, '', 'mot de passe effacé après un échec');

    await page.signIn('i.morel', 'bon');
    assert.match(page.text(), /Bonjour Inès/);
    assert.match(page.text(), /Prochain cours/);
    assert.match(page.text(), /Réseaux/);
    assert.match(page.text(), /13,25/);
    assert.match(page.text(), /Absences non justifiées/);
    assert.match(page.text(), /Projet Web/);
    assert.deepStrictEqual(page.alerts(), []);

    await page.go('agenda');
    assert.match(page.text(), /Semaine du/);
    await page.button('Suivante').click();
    await page.settle();
    assert.match(page.text(), /Semaine du/);
    await page.button('Cette semaine').click();
    await page.settle();

    await page.go('notes');
    assert.match(page.text(), /Moyenne générale/);
    assert.match(page.text(), /Réseaux Bernard 12 14,5 Exam\. 13 13,25/);
    assert.match(page.text(), /11,00 +provisoire/);

    await page.go('absences');
    assert.match(page.text(), /Non justifiée/);
    assert.match(page.text(), /Justifiée/);

    await page.go('projets');
    assert.match(page.text(), /TP Linux/);
    assert.match(page.text(), /Projet Web/);
    assert.match(page.text(), /demain|dans 2 jours/i);

    await page.go('actualites');
    assert.match(page.text(), /Fermeture du campus/);
    assert.match(page.text(), /Le campus ferme le 11/);

    await page.go('documents');
    assert.match(page.text(), /Nouveautés de la semaine \(1\)/);
    await page.folder('Réseaux').click();
    await page.settle();
    assert.match(page.text(), /Cours 1/);
    assert.match(page.text(), /PDF/);
    await page.button('Télécharger').click();
    await page.settle();
    assert.strictEqual(page.blobs.length, 1);
    assert.strictEqual(await page.blobs[0].text(), '%PDF');
    assert.deepStrictEqual(page.alerts(), []);

    await page.button('Déconnexion').click();
    await page.settle();
    assert.match(page.text(), /Se connecter/);
});

test('alternance : le prochain cours est trouvé même dans plusieurs semaines', async (t) => {
    t.mock.method(console, 'log', () => {});
    mygesMock([['/agenda', () => json(200, { result: [course(9, 24 * 20, 'T1 - Cours lointain')] })]]);
    const page = browser();
    await page.settle();
    await page.signIn('alternant', 'bon');
    assert.match(page.text(), /Prochain cours/);
    assert.match(page.text(), /Cours lointain/);
});

test('navigation : revenir sur un écran ne recharge rien, et rien ne survit à la déconnexion', async (t) => {
    t.mock.method(console, 'log', () => {});
    mygesMock();
    const page = browser();
    await page.settle();
    await page.signIn('fluide', 'bon');
    const notes = () => page.requests.filter((u) => u === '/api/notes').length;
    await page.go('notes');
    await page.go('accueil');
    await page.go('notes');
    assert.strictEqual(notes(), 1);

    await page.button('Déconnexion').click();
    await page.settle();
    await page.signIn('fluide', 'bon');
    await page.go('notes');
    assert.strictEqual(notes(), 2);
});

test('navigation : menu Plus, flèches du clavier et semaine suivante préchargée', async (t) => {
    t.mock.method(console, 'log', () => {});
    mygesMock();
    const page = browser();
    await page.settle();
    await page.signIn('clavier', 'bon');

    const plus = page.button('Plus');
    await plus.click();
    assert.strictEqual(plus.getAttribute('aria-expanded'), 'true');
    await page.go('absences');
    assert.strictEqual(plus.getAttribute('aria-expanded'), 'false');
    assert.strictEqual(plus.getAttribute('data-current'), 'true');

    await page.go('agenda');
    assert.ok(page.requests.some((u) => u.startsWith('/api/agenda?week=')), 'semaine suivante préchargée');
    const before = page.text().match(/Semaine du .+? au \S+ \S+/)[0];
    page.windowListeners.keydown({ key: 'ArrowRight', target: {} });
    await page.settle();
    assert.notStrictEqual(page.text().match(/Semaine du .+? au \S+ \S+/)[0], before);
});

test('agenda : seuls une flèche seule et un balayage à un doigt changent de semaine', async (t) => {
    t.mock.method(console, 'log', () => {});
    const today = new Date();
    today.setHours(10, 30, 0, 0); // toujours dans la semaine affichée, même un dimanche soir
    mygesMock([['/agenda', () => json(200, { result: [{ ...course(1, 0, 'T1 - Réseaux'), start_date: today.getTime(), end_date: today.getTime() + 2 * H }] })]]);
    const page = browser();
    await page.settle();
    await page.signIn('gestes', 'bon');
    await page.go('agenda');
    const week = () => page.text().match(/Semaine du .+? au \S+ \S+/)[0];
    const start = week();
    const key = async (extra) => { page.windowListeners.keydown({ key: 'ArrowRight', target: {}, ...extra }); await page.settle(); };
    const main = () => page.byId('contenu');
    const point = (clientX) => ({ clientX, clientY: 300 });
    const lift = async (clientX) => { await main().fire('touchend', { changedTouches: [point(clientX)] }); await page.settle(); };

    await key({ altKey: true }); // « Suivant » du navigateur
    assert.strictEqual(week(), start, 'Alt + flèche');

    await page.root.all((e) => e.className.startsWith('event'))[0].click();
    assert.ok(page.root.querySelector('dialog'), 'détail du cours ouvert');
    await key();
    assert.strictEqual(week(), start, 'flèche dans une fenêtre ouverte');
    await page.root.querySelector('dialog').close();

    // Zoom : deux doigts posés, le second levé loin du premier.
    await main().fire('touchstart', { touches: [point(300)] });
    await main().fire('touchstart', { touches: [point(300), point(120)] });
    await lift(60);
    await lift(340);
    assert.strictEqual(week(), start, 'zoom à deux doigts');

    // Page zoomée : un doigt la déplace.
    page.window.visualViewport = { scale: 2 };
    await main().fire('touchstart', { touches: [point(300)] });
    await lift(100);
    assert.strictEqual(week(), start, 'déplacement dans une page zoomée');

    page.window.visualViewport = { scale: 1 };
    await main().fire('touchstart', { touches: [point(300)] });
    await lift(100);
    const next = week();
    assert.notStrictEqual(next, start, 'balayage à un doigt');
    await main().fire('touchstart', { touches: [point(100)] });
    await lift(300);
    assert.strictEqual(week(), start, 'balayage inverse');
});

test('projets : le texte d\'une échéance .ics est échappé comme celui de l\'agenda', () => {
    const { escapeText } = dist('utils/ics.js');
    const { context } = browser();
    context.sample = 'TP C:\\src ; notes, plan\nsuite';
    assert.strictEqual(vm.runInContext('icsText(sample)', context), escapeText(context.sample));
});

test('agenda : grille placée selon l\'heure de Paris, examen signalé par écrit, plus de liste à part', async (t) => {
    t.mock.method(console, 'log', () => {});
    const start = new Date();
    start.setHours(10, 30, 0, 0);
    mygesMock([['/agenda', () => json(200, { result: [{ reservation_id: 5, name: 'T1 - Examen final', type: 'Examen', start_date: start.getTime(), end_date: start.getTime() + 2 * H, rooms: [] }] })]]);
    const page = browser();
    await page.settle();
    await page.signIn('grille', 'bon');
    await page.go('agenda');
    const block = page.root.all((e) => e.className.startsWith('event'))[0];
    assert.strictEqual(block.className, 'event exam'); // sans salle : ni campus, ni couleur
    assert.match(block.textContent, /^Examen /);
    assert.strictEqual(block.style.vars['--start'], '30'); // 10 h 30, grille à partir de 10 h
    assert.strictEqual(block.style.vars['--length'], '120');
    assert.strictEqual(page.root.all((e) => /only-(narrow|wide)/.test(e.className)).length, 0, 'une seule grille, à toutes les largeurs');
    assert.strictEqual(page.root.all((e) => e.className === 'campus-legend').length, 0);
});

test('agenda : semaine vide, un bouton mène au prochain cours', async (t) => {
    t.mock.method(console, 'log', () => {});
    const later = Date.now() + 20 * 24 * H;
    mygesMock([['/agenda', (url) => json(200, { result: Number(new URL(url).searchParams.get('start')) > Date.now() ? [{ reservation_id: 8, name: 'Plus tard', start_date: later, end_date: later + H }] : [] })]]);
    const page = browser();
    await page.settle();
    await page.signIn('vide2', 'bon');
    await page.go('agenda');
    assert.match(page.text(), /Aucun cours cette semaine/);
    await page.button('Prochain cours').click();
    await page.settle();
    assert.match(page.text(), /Plus tard/);
});

test('documents : dossiers, catégories et recherche', async (t) => {
    t.mock.method(console, 'log', () => {});
    const docs = Array.from({ length: 7 }, (_, i) => ({ document_id: i + 1, name: i ? `Guide ${i}` : 'Calendrier', extension: '.pdf', category: i ? 'INFORMATIONS GENERALES' : 'CALENDRIERS' }));
    mygesMock([['/annualDocuments', () => json(200, { result: docs })]]);
    const page = browser();
    await page.settle();
    await page.signIn('dossiers', 'bon');
    await page.go('documents');
    await page.button('Documents annuels').click();
    await page.settle();
    assert.match(page.text(), /Calendriers/);
    assert.match(page.text(), /Informations generales/);

    await page.root.all((e) => e.className === 'tab' && e.textContent === 'Calendriers (1)')[0].click();
    assert.doesNotMatch(page.text(), /Guide 3/);
    await page.button('Tout (').click();
    assert.match(page.text(), /Guide 3/);

    const search = page.byId('recherche');
    await search.fire('input', { target: { value: 'calend' } });
    assert.match(page.text(), /Calendrier/);
    assert.doesNotMatch(page.text(), /Guide 3/);
    await search.fire('input', { target: { value: 'introuvable' } });
    assert.match(page.text(), /Aucun fichier ne correspond/);
    await search.fire('input', { target: { value: 'CALÉND' } }); // ni majuscules ni accents
    assert.match(page.text(), /1 résultat /);
});

/** Archive ZIP minimale : le répertoire central et sa fin, ce que lit l'aperçu. */
function zipOf(names) {
    const dir = Buffer.concat(names.map((name) => {
        const head = Buffer.alloc(46);
        head.writeUInt32LE(0x02014b50, 0);
        head.writeUInt16LE(Buffer.byteLength(name), 28);
        return Buffer.concat([head, Buffer.from(name)]);
    }));
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(names.length, 8);
    end.writeUInt16LE(names.length, 10);
    end.writeUInt32LE(dir.length, 12);
    return Buffer.concat([dir, end]);
}

test('documents : aperçu de chaque fichier, flèches pour passer au suivant, fichier lu une seule fois', async (t) => {
    t.mock.method(console, 'log', () => {});
    const file = (id, label, extension, daysAgo) => ({ oc_id: id, label, extension, update_date: now - daysAgo * 24 * H });
    mygesMock([
        ['/me/42/files/3', () => new Response('SELECT 1;', { headers: { 'content-type': 'application/octet-stream' } })],
        ['/me/42/files/4', () => new Response(zipOf(['src/', 'src/App.java', 'README.md']), { headers: { 'content-type': 'application/zip' } })],
        ['/me/42/files', () => json(200, { result: [file(1, 'Cours 1', '.pdf', 0), file(2, 'Schéma', '.png', 1), file(3, 'Requêtes', '.sql', 2), file(4, 'Squelette', '.zip', 3), file(5, 'Séance', '.pptx', 4), file(6, 'Ancien', '.pdf', 40)] })],
    ]);
    const page = browser();
    await page.settle();
    await page.signIn('apercu', 'bon');
    await page.go('documents');
    assert.match(page.text(), /Nouveautés de la semaine \(5\)/);
    assert.match(page.folder('Réseaux').textContent, /6 fichiers 5 nouveaux/);
    await page.folder('Réseaux').click();
    // Sur téléphone, le dossier ouvert remplace les nouveautés : elles sont dans l'explorateur, que la feuille de style replie.
    const explorer = page.root.all((e) => e.className === 'explorer')[0];
    assert.strictEqual(explorer.attrs['data-open'], 'true');
    assert.match(explorer.all((e) => e.className === 'recents')[0].textContent, /Nouveautés de la semaine/);

    const viewer = () => page.root.all((e) => e.tag === 'dialog' && e.className === 'viewer')[0];
    const opener = page.root.all((e) => e.className === 'pv' && e.attrs['aria-label'] === 'Aperçu de Cours 1')[0];
    await opener.click();
    await page.settle();
    let frame = viewer().all((e) => e.tag === 'iframe')[0];
    assert.strictEqual(frame.attrs.src, '/api/documents/42/1?name=Cours%201.pdf&apercu=1');
    assert.match(viewer().textContent, /Réseaux · PDF · fichier 1 sur 6/);
    assert.ok(viewer().all((e) => e.tag === 'a' && e.attrs.target === '_blank').length, 'ouverture dans un onglet, pour les téléphones');

    const press = async (key) => { await viewer().fire('keydown', { key }); await page.settle(); };
    await press('ArrowRight');
    const image = viewer().all((e) => e.tag === 'img')[0];
    assert.strictEqual(image.attrs.src, '/api/documents/42/2?name=Sch%C3%A9ma.png&apercu=1');
    assert.strictEqual(image.attrs.alt, 'Schéma');

    await press('ArrowRight');
    assert.strictEqual(viewer().all((e) => e.tag === 'pre')[0].textContent, 'SELECT 1;');
    const asked = page.requests.length;
    await viewer().all((e) => e.tag === 'button' && e.textContent === 'Télécharger')[0].click();
    assert.strictEqual(await page.blobs.at(-1).text(), 'SELECT 1;');
    assert.strictEqual(page.requests.length, asked, 'le fichier lu pour l\'aperçu n\'est pas redemandé');

    await press('ArrowRight');
    assert.match(viewer().textContent, /2 fichiers dans l'archive src\/App\.java README\.md/);

    await press('ArrowRight');
    assert.match(viewer().textContent, /Pas d'aperçu pour ce fichier/);

    await press('ArrowLeft');
    await press('ArrowLeft');
    await press('ArrowLeft');
    await press('ArrowLeft');
    await press('ArrowLeft'); // déjà au premier : on y reste
    frame = viewer().all((e) => e.tag === 'iframe')[0];
    assert.match(frame.attrs.src, /\/42\/1\?/);

    await viewer().close();
    assert.strictEqual(viewer(), undefined);
    assert.ok(opener.focused, 'le focus revient au bouton qui a ouvert l\'aperçu');
});

test('documents : l\'aperçu lit les accents de Windows, dans un texte comme dans une archive', async (t) => {
    t.mock.method(console, 'log', () => {});
    const files = {
        1: Buffer.from('-- Requête d\'un élève', 'latin1'),
        2: Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('élève;note', 'utf16le')]),
        // Coupé à 512 Ko au milieu d'un « é » : reste lu comme de l'UTF-8.
        3: Buffer.from(`a${'é'.repeat(300_000)}`),
        4: zipOf([Buffer.from([0x82, 0x6c, 0x8a, 0x76, 0x65, 0x2e, 0x74, 0x78, 0x74]), 'Énoncé.pdf']),
    };
    mygesMock([
        ...Object.entries(files).map(([id, data]) => [`/me/42/files/${id}`, () => new Response(data, { headers: { 'content-type': 'application/octet-stream' } })]),
        ['/me/42/files', () => json(200, { result: ['Requêtes.sql', 'Notes.csv', 'Long.txt', 'Sources.zip'].map((name, i) => ({ oc_id: i + 1, label: name.split('.')[0], extension: name.split('.')[1], update_date: now - i * 24 * H })) })],
    ]);
    const page = browser();
    await page.settle();
    await page.signIn('encodage', 'bon');
    await page.go('documents');
    await page.folder('Réseaux').click();
    await page.root.all((e) => e.className === 'pv')[0].click();
    await page.settle();
    const viewer = () => page.root.all((e) => e.tag === 'dialog' && e.className === 'viewer')[0];
    const pre = () => viewer().all((e) => e.tag === 'pre')[0].textContent;
    const next = async () => { await viewer().fire('keydown', { key: 'ArrowRight' }); await page.settle(); };
    assert.strictEqual(pre(), '-- Requête d\'un élève');
    await next();
    assert.strictEqual(pre(), 'élève;note');
    await next();
    assert.match(pre(), /^aé+$/);
    await next();
    assert.match(viewer().textContent, /élève\.txt Énoncé\.pdf/);
});

test('documents : changer de fichier ou fermer annule la lecture en cours', { timeout: 10_000 }, async (t) => {
    t.mock.method(console, 'log', () => {});
    mygesMock([
        ['/me/42/files/1', (_, init) => new Promise((resolve, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)))],
        ['/me/42/files/2', () => new Response('SELECT 2;', { headers: { 'content-type': 'application/octet-stream' } })],
        ['/me/42/files', () => json(200, { result: [1, 2].map((id) => ({ oc_id: id, label: `Script ${id}`, extension: 'sql', update_date: now - id * H })) })],
    ]);
    const page = browser();
    await page.settle();
    await page.signIn('annule', 'bon');
    await page.go('documents');
    await page.folder('Réseaux').click();
    await page.root.all((e) => e.className === 'pv')[0].click();
    await page.settle();
    const viewer = () => page.root.all((e) => e.tag === 'dialog' && e.className === 'viewer')[0];
    await viewer().fire('keydown', { key: 'ArrowRight' });
    assert.deepStrictEqual(page.aborted, ['/api/documents/42/1?name=Script%201.sql']);
    await viewer().fire('keydown', { key: 'ArrowLeft' }); // retour au premier : sa lecture annulée n'y laisse pas d'erreur
    await page.settle();
    assert.match(viewer().textContent, /Chargement…/);
    assert.deepStrictEqual(page.alerts(), []);
    await viewer().close();
    assert.strictEqual(page.aborted.length, 3);
});

test('clic sur un cours : détail, syllabus, et accès direct aux supports', async (t) => {
    t.mock.method(console, 'log', () => {});
    mygesMock();
    const page = browser();
    await page.settle();
    await page.signIn('detail', 'bon');
    await page.go('agenda');

    await page.root.all((e) => e.className.startsWith('event'))[0].click();
    await page.settle();
    const dialog = page.root.all((e) => e.tag === 'dialog')[0];
    const shown = dialog.textContent;
    for (const expected of [/Salle 12 \(Nation 1\)/, /2ème étage/, /M\. Bernard/, /Présentiel/, /Semestre 1/, /Groupe A/, /24 étudiants/, /2 h/, /Projet/, /Bases réseau/, /Routage/, /1 séance/]) {
        assert.match(shown, expected);
    }

    // Le campus du cours : son adresse, l'itinéraire et la copie de l'adresse.
    const card = dialog.all((e) => e.className === 'campus-card c-nation1')[0];
    assert.match(card.textContent, /Nation 1 242 Rue du Faubourg Saint-Antoine, 75012 Paris/);
    const route = card.all((e) => e.tag === 'a')[0];
    assert.strictEqual(route.textContent, 'Itinéraire');
    assert.strictEqual(route.attrs.href, 'https://www.google.com/maps/dir/?api=1&destination=242%20Rue%20du%20Faubourg%20Saint-Antoine%2C%2075012%20Paris');
    assert.strictEqual(route.attrs.target, '_blank');
    const copy = card.all((e) => e.tag === 'button' && e.textContent.includes('Copier'))[0];
    await copy.click();
    assert.deepStrictEqual(page.copied, ['242 Rue du Faubourg Saint-Antoine, 75012 Paris']);
    assert.strictEqual(copy.textContent, 'Adresse copiée');

    await dialog.all((e) => e.tag === 'button' && e.textContent.includes('Voir les supports'))[0].click();
    await page.settle();
    assert.strictEqual(page.root.all((e) => e.tag === 'dialog').length, 0);
});

test('agenda : deux cours simultanés sont côte à côte, l\'échelle s\'adapte au plus court', async (t) => {
    t.mock.method(console, 'log', () => {});
    const start = new Date();
    start.setHours(10, 0, 0, 0);
    const at = (id, offset, length) => ({ reservation_id: id, name: `Cours ${id}`, start_date: start.getTime() + offset * 60_000, end_date: start.getTime() + (offset + length) * 60_000, rooms: [] });
    mygesMock([['/agenda', () => json(200, { result: [at(1, 0, 120), at(2, 30, 30), at(3, 180, 60)] })]]);
    const page = browser();
    await page.settle();
    await page.signIn('voies', 'bon');
    await page.go('agenda');
    const blocks = Object.fromEntries(page.root.all((e) => e.className.startsWith('event')).map((e) => [e.textContent.match(/Cours \d/)[0], e.style.vars]));
    assert.deepStrictEqual([blocks['Cours 1']['--lane'], blocks['Cours 1']['--lanes']], ['0', '2']);
    assert.deepStrictEqual([blocks['Cours 2']['--lane'], blocks['Cours 2']['--lanes']], ['1', '2']);
    assert.deepStrictEqual([blocks['Cours 3']['--lane'], blocks['Cours 3']['--lanes']], ['0', '1']);
    assert.strictEqual(page.root.all((e) => e.className.includes('week') && e.style.vars['--scale'])[0].style.vars['--scale'], '1.5');
});

test('projets : onglets, page détaillée, seul son groupe y figure, consigne téléchargeable', async (t) => {
    t.mock.method(console, 'log', () => {});
    const long = 'Texte complet. '.repeat(30);
    const project = {
        project_id: 1, name: 'Projet Web', course_name: 'Web', author: 'Mme Durand', project_teaching_goals: 'Construire une API', project_type_group: 'Libre', project_min_student_group: 1, project_max_student_group: 4,
        steps: [
            { psp_id: 1, psp_limit_date: now - 48 * H, psp_type: 'Cahier des charges', files: [{ psf_id: 11, pgr_id: 5, psf_name: 'Rendu A', psf_file_type: '.pdf' }, { psf_id: 12, pgr_id: 6, psf_name: 'Rendu autre groupe' }] },
            { psp_id: 2, psp_limit_date: now + 30 * H, psp_type: 'Rendu', psp_desc: 'Dépôt du code', files: [] },
        ],
        project_files: [{ pf_id: 21, pf_title: 'Consignes', pf_file: 'consignes.pdf', pf_crea_date: now }],
        groups: [
            { project_group_id: 5, group_name: 'Groupe 5', subject_validated: true, teacher_comment: 'Bon début', teacher_intern_comment: 'NOTE INTERNE', project_group_students: [{ u_id: 7, firstname: 'Inès', name: 'Morel' }] },
            { project_group_id: 6, group_name: 'Groupe 6', project_group_students: [{ u_id: 8, firstname: 'Autre', name: 'Personne' }] },
        ],
        project_group_logs: [{ pgr_id: 5, pgl_author: 'Inès Morel', pgl_describe: 'a déposé un fichier', pgl_date: now - H }, { pgr_id: 6, pgl_author: 'Autre Personne', pgl_describe: 'action étrangère', pgl_date: now }],
    };
    mygesMock([
        ['/projects', () => json(200, { result: [project, { project_id: 2, name: 'Projet fini', steps: [{ psp_id: 3, psp_limit_date: now - H, psp_type: 'Rendu' }] }] })],
        ['/practicals', () => json(200, { result: [] })],
        ['/me/projectFiles/21', () => new Response('%PDF', { headers: { 'content-type': 'application/pdf' } })],
        ['/news', () => json(200, { result: { content: [{ title: 'Longue actu', html: `<p>${long}</p>`, date: now }] } })],
    ]);
    const page = browser();
    await page.settle();
    await page.signIn('lecture', 'bon');

    await page.go('projets');
    assert.match(page.text(), /Cette semaine \(1\)/);
    assert.match(page.text(), /Terminés \(1\)/);
    assert.match(page.text(), /1 étape passée sur 2/);
    assert.match(page.text(), /Projet fini/);
    assert.strictEqual(page.root.all((e) => e.className === 'project-card').length, 1);
    assert.doesNotMatch(page.text(), /aucun groupe/, 'son groupe est trouvé : pas de rappel');
    // Frise des 30 prochains jours : le rendu de demain, marqué comme proche.
    const strip = page.root.all((e) => e.className === 'deadline-strip')[0];
    assert.match(strip.textContent, /Rendu · Projet Web/);
    assert.match(strip.kids[0].className, /soon/);
    assert.ok(Number(strip.kids[0].style.vars['--value']) < 0.1);

    await page.go('projet/1');
    const text = page.text();
    for (const expected of [/Construire une API/, /prochaine étape/, /Dépôt du code/, /Rendu A/, /Consignes/, /Groupe 5/, /Inès Morel/, /Validé/, /Bon début/, /Mme Durand/, /1 à 4 personnes/, /a déposé un fichier/, /Équipes \(2\)/]) {
        assert.match(text, expected);
    }
    for (const hidden of [/NOTE INTERNE/, /Rendu autre groupe/, /action étrangère/, /Groupe 6/]) assert.doesNotMatch(text, hidden);

    // Prochaine étape en bandeau, à ajouter à son agenda : un .ics avec rappel la veille.
    const banner = page.root.all((e) => e.className === 'next-step')[0];
    assert.match(banner.textContent, /Prochaine étape, demain|Prochaine étape, aujourd'hui/);
    await page.button('Ajouter à mon agenda').click();
    const ics = await page.blobs.at(-1).text();
    for (const expected of [/^BEGIN:VCALENDAR\r\n/, /SUMMARY:Rendu · Projet Web\r\n/, /DESCRIPTION:Web\r\n/, /TRIGGER:-P1D/, /DTSTART:\d{8}T\d{6}Z/, /END:VCALENDAR\r\n$/]) assert.match(ics, expected);

    // Deuxième page du projet : les équipes, noms et membres seulement.
    await page.go('projet/1/equipes');
    const teams = page.text();
    assert.match(teams, /Groupe 6/);
    assert.match(teams, /Autre Personne/);
    assert.match(teams, /Mon équipe/);
    for (const hidden of [/NOTE INTERNE/, /Rendu autre groupe/, /action étrangère/, /Bon début/, /Construire une API/]) assert.doesNotMatch(teams, hidden);
    await page.go('projet/1');

    await page.root.all((e) => e.attrs['aria-label'] === 'Télécharger Consignes')[0].click();
    await page.settle();
    assert.strictEqual(await page.blobs.at(-1).text(), '%PDF');

    await page.go('actualites');
    await page.button('Lire la suite').click();
    assert.ok(page.root.all((e) => e.tag === 'dialog')[0].textContent.length > 300);
});

test('projets : sans groupe, l\'étudiant le voit tout de suite', async (t) => {
    t.mock.method(console, 'log', () => {});
    mygesMock([
        ['/projects', () => json(200, { result: [{ project_id: 1, name: 'Sans groupe', groups: [], steps: [{ psp_id: 1, psp_limit_date: now + 30 * H, psp_type: 'Rendu' }] }] })],
        ['/practicals', () => json(200, { result: [] })],
    ]);
    const page = browser();
    await page.settle();
    await page.signIn('seul', 'bon');
    await page.go('projets');
    assert.match(page.text(), /Pas encore de groupe/);
    const notice = page.root.all((e) => e.className === 'notice-danger')[0];
    assert.match(notice.textContent, /Tu n'es dans aucun groupe\s+pour Sans groupe\./);
    assert.strictEqual(notice.all((e) => e.tag === 'a')[0].attrs.href, '#projet/1/equipes');
    await page.go('projet/1');
    assert.match(page.text(), /aucun groupe pour ce projet/);
    await page.go('projet/999');
    assert.match(page.alerts().join(), /introuvable/);
});

test('équipes : rejoindre passe par une confirmation, puis la page se met à jour', async (t) => {
    t.mock.method(console, 'log', () => {});
    const writes = [];
    const members = [{ u_id: 8, firstname: 'Autre', name: 'Personne' }];
    const project = () => ({ project_id: 1, rc_id: 9, name: 'Projet libre', project_type_group: 'Libre', project_max_student_group: 2, steps: [{ psp_id: 1, psp_limit_date: now + 30 * H, psp_type: 'Rendu' }], groups: [{ project_group_id: 6, group_name: 'Groupe 6', project_group_students: [...members] }, { project_group_id: 7, group_name: 'Groupe 7', project_group_students: [{ u_id: 1 }, { u_id: 2 }] }] });
    mygesMock([
        ['/me/courses/9/projects/1/groups/6', (url, init) => {
            writes.push(init.method);
            members.push({ u_id: 7, firstname: 'Inès', name: 'Morel' });
            return json(200, { result: {} });
        }],
        ['/projects', () => json(200, { result: [project()] })],
        ['/practicals', () => json(200, { result: [] })],
    ]);
    const page = browser();
    await page.settle();
    await page.signIn('joint', 'bon');
    await page.go('projet/1/equipes');
    assert.match(page.text(), /Personne/);
    assert.match(page.text(), /Complet, 2 \/ 2/);
    assert.strictEqual(page.root.all((e) => e.attrs['aria-label'] === 'Rejoindre Groupe 7').length, 0);

    await page.root.all((e) => e.attrs['aria-label'] === 'Rejoindre Groupe 6')[0].click();
    assert.deepStrictEqual(writes, [], 'rien ne part avant la confirmation');
    await page.button('Rejoindre l\'équipe').click();
    await page.settle();
    assert.deepStrictEqual(writes, ['POST']);
    assert.match(page.text(), /Mon équipe/);
    assert.ok(page.root.all((e) => e.attrs['aria-label'] === 'Quitter Groupe 6').length);
});

test('absences : chiffres, filtre, mois et matières', async (t) => {
    t.mock.method(console, 'log', () => {});
    const at = (date, course, justified) => ({ course_name: course, date: Date.parse(date), justified });
    mygesMock([
        ['/absences', () => json(200, { result: [at('2026-10-05T10:00:00Z', 'Réseaux', false), at('2026-10-06T10:00:00Z', 'Réseaux', true), at('2026-09-07T10:00:00Z', 'Anglais', true)] })],
        ['/grades', () => json(200, { result: [{ course: 'T1 - Réseaux', trimester_name: 'Semestre 1', absences: 1, lates: 2 }, { course: 'T1 - Anglais', trimester_name: 'Semestre 1', absences: 0, lates: 0 }] })],
    ]);
    const page = browser();
    await page.settle();
    await page.signIn('abs', 'bon');
    await page.go('absences');
    for (const expected of [/Octobre 2026 \(2\)/, /Septembre 2026 \(1\)/, /Par matière/, /Retards/, /Toutes \(3\)/]) assert.match(page.text(), expected);
    assert.match(page.root.all((e) => e.tag === 'tbody')[0].textContent, /Réseaux 1 2/);
    await page.button('Non justifiées').click();
    assert.doesNotMatch(page.text(), /Septembre 2026/);
});

test('absences : sans absence, l\'écran garde ses chiffres et le détail par matière', async (t) => {
    t.mock.method(console, 'log', () => {});
    mygesMock([
        ['/absences', () => new Response(null, { status: 204 })],
        ['/grades', () => json(200, { result: [{ course: 'T1 - Web', trimester_name: 'Semestre 1', absences: 0, lates: 1 }] })],
    ]);
    const page = browser();
    await page.settle();
    await page.signIn('assidu', 'bon');
    await page.go('absences');
    for (const expected of [/Non justifiées/, /Justifiées/, /Retards/, /Aucune absence enregistrée/, /Par matière/]) assert.match(page.text(), expected);
    assert.match(page.root.all((e) => e.tag === 'tbody')[0].textContent, /Web 0 1/);
    assert.strictEqual(page.root.all((e) => e.className === 'tab').length, 0);
});

test('absences : une panne des notes n\'empêche pas de voir les absences', async (t) => {
    t.mock.method(console, 'log', () => {});
    t.mock.method(console, 'error', () => {});
    mygesMock([
        ['/absences', () => json(200, { result: [{ course_name: 'Web', date: now - H, justified: false }] })],
        ['/grades', () => json(404, {})],
    ]);
    const page = browser();
    await page.settle();
    await page.signIn('sansnotes', 'bon');
    await page.go('absences');
    assert.match(page.text(), /Non justifiée/);
    assert.doesNotMatch(page.text(), /Par matière/);
});

test('panel qui redémarre : la réponse de nginx donne un message clair', async (t) => {
    t.mock.method(console, 'log', () => {});
    mygesMock();
    const page = browser();
    await page.settle();
    await page.signIn('redemarre', 'bon');
    // Actualités : sa première requête est la donnée elle-même (les écrans par année
    // demandent d'abord la liste des années, facultative, dont l'échec n'empêche rien).
    page.failNext(503, '<html>indisponible</html>');
    await page.go('actualites');
    assert.match(page.alerts().join(), /Le panel redémarre/);
});

test('annuaire et profil : listes, recherche, e-mail d\'intervenant, export de l\'agenda', async (t) => {
    t.mock.method(console, 'log', () => {});
    mygesMock([
        ['/me/classes/3/students', () => json(200, { result: [{ uid: 8, firstname: 'Léa', lastname: 'Martin' }, { uid: 9, firstname: 'Tom', lastname: 'Petit' }] })],
        ['/classes', () => json(200, { result: [{ puid: 3, name: '3A', promotion: 'Promo 2026', school: 'ESGI' }] })],
        ['/teachers', () => json(200, { result: [{ uid: 20, firstname: 'Marie', lastname: 'Curie', email: 'marie@ecole.test' }] })],
        ['/me/profile', () => json(200, { result: { firstname: 'Inès', name: 'Morel', email: 'ines@ecole.test' } })],
    ]);
    const page = browser();
    await page.settle();
    await page.signIn('annuaire', 'bon');

    await page.go('annuaire');
    assert.match(page.text(), /Ma classe \(2\)/);
    assert.match(page.text(), /Léa Martin/);
    assert.match(page.text(), /Promo 2026/); // la promotion de l'étudiant est affichée
    const search = page.byId('recherche-annuaire');
    await search.fire('input', { target: { value: 'petit' } });
    assert.doesNotMatch(page.text(), /Léa Martin/);
    await search.fire('input', { target: { value: 'lea' } }); // sans l'accent
    assert.match(page.text(), /Léa Martin/);
    await search.fire('input', { target: { value: '' } });

    await page.root.all((e) => e.className === 'tab' && e.textContent.includes('Intervenants'))[0].click();
    assert.match(page.text(), /Marie Curie/);
    assert.strictEqual(page.root.all((e) => e.attrs.href === 'mailto:marie@ecole.test').length, 1);

    await page.go('profil');
    for (const expected of [/Inès Morel/, /ines@ecole\.test/, /3A/, /Promo 2026/, /ESGI/]) assert.match(page.text(), expected);
    await page.button('Ce qu\'on retient, ou pas').click();
    assert.match(page.root.querySelector('dialog').textContent, /Jamais retenu/, 'la même fenêtre qu\'à la connexion');
    await page.root.querySelector('dialog').close();

    await page.go('agenda');
    await page.button('Télécharger le fichier .ics').click();
    await page.settle();
    assert.match(await page.blobs.at(-1).text(), /BEGIN:VCALENDAR/);
    assert.deepStrictEqual(page.alerts(), []);
});

test('agenda au mois : cours par jour, jour choisi ouvert en semaine, mois suivant', async (t) => {
    t.mock.method(console, 'log', () => {});
    // Un lundi à venir, ni le 1er ni en fin de mois : le test ne dépend pas de la date du jour.
    const parisDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris' });
    let monday = new Date(`${parisDay.format(Date.now() + 10 * 24 * H)}T08:00:00Z`);
    while (monday.getUTCDay() !== 1 || monday.getUTCDate() < 8 || monday.getUTCDate() > 28) monday = new Date(monday.getTime() + 24 * H);
    const first = monday.getTime();
    const dayName = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Paris' }).format(first);
    const dateOnly = dayName.replace(/^lundi /, '');
    mygesMock([['/agenda', (url) => {
        const start = Number(new URL(url).searchParams.get('start'));
        return json(200, { result: start <= first && Number(new URL(url).searchParams.get('end')) >= first ? [
            { reservation_id: 1, name: 'Réseaux', type: 'Cours', start_date: first, end_date: first + H, rooms: [] },
            { reservation_id: 2, name: 'Partiel', type: 'Examen', start_date: first + 2 * H, end_date: first + 3 * H, rooms: [] },
        ] : [] });
    }]]);
    const page = browser();
    await page.settle();
    await page.signIn('mois', 'bon');
    await page.go('agenda');
    await page.root.all((e) => e.className === 'tab' && e.textContent === 'Mois')[0].click();
    await page.settle();

    const day = () => page.root.all((e) => e.attrs['aria-label']?.startsWith(dayName))[0];
    let safety = 0;
    while (!day() && safety++ < 24) {
        await page.button('Suivant').click();
        await page.settle();
    }
    assert.ok(day(), `${dateOnly} est affiché`);
    assert.match(day().attrs['aria-label'], /2 cours/);
    assert.match(day().textContent, /2 cours/);
    assert.match(day().textContent, /Exam\./);
    assert.match(page.text(), /2 cours ce mois-ci/);
    assert.strictEqual(page.root.all((e) => e.tag === 'tbody').at(-1).all((e) => e.tag === 'tr').every((row) => row.kids.length === 7), true);

    await day().click();
    await page.settle();
    assert.ok(page.text().includes(`Semaine du ${dateOnly}`), 'la semaine du jour choisi s\'ouvre');
    assert.match(page.text(), /Réseaux/);
});

test('événements : à venir et passés, détail au clic', async (t) => {
    t.mock.method(console, 'log', () => {});
    mygesMock([['/me/events', () => json(200, { result: [
        { event_id: 1, event_title: 'Forum entreprises', event_date: now + 48 * H, location: 'Nation', description: 'Rencontres', end_subscription_date: now + 24 * H, is_participant_subscribed: true },
        { event_id: 2, event_title: 'Conférence passée', event_date: now - 48 * H },
    ] })]]);
    const page = browser();
    await page.settle();
    await page.signIn('events', 'bon');
    await page.go('evenements');
    assert.match(page.text(), /À venir \(1\)/);
    assert.match(page.text(), /Passés \(1\)/);
    assert.match(page.text(), /Forum entreprises/);
    assert.doesNotMatch(page.text(), /Conférence passée/);
    await page.root.all((e) => e.className === 'tab' && e.textContent.startsWith('Passés'))[0].click();
    assert.match(page.text(), /Conférence passée/);
    await page.root.all((e) => e.className === 'tab' && e.textContent.startsWith('À venir'))[0].click();
    await page.button('Forum entreprises').click();
    assert.match(page.root.all((e) => e.tag === 'dialog')[0].textContent, /Rencontres/);
    assert.match(page.root.all((e) => e.tag === 'dialog')[0].textContent, /Tu es inscrit/);
});

test('installation : le bouton n\'apparaît que si le navigateur le propose, sinon la marche à suivre', async (t) => {
    t.mock.method(console, 'log', () => {});
    mygesMock();
    const page = browser();
    await page.settle();
    await page.signIn('install', 'bon');
    await page.go('profil');
    assert.match(page.text(), /Sur ton téléphone/);
    assert.match(page.text(), /écran d'accueil/);
    assert.strictEqual(page.root.all((e) => e.tag === 'button' && e.textContent.includes('Installer l\'application')).length, 0);

    let prompted = 0;
    page.windowListeners.beforeinstallprompt({ preventDefault() {}, prompt: async () => { prompted++; } });
    await page.go('accueil');
    await page.go('profil');
    await page.button('Installer l\'application').click();
    await page.settle();
    assert.strictEqual(prompted, 1);
});

test('connexion : la case « Rester connecté » existe, décochée, et sa valeur est transmise', async (t) => {
    t.mock.method(console, 'log', () => {});
    mygesMock();
    const page = browser();
    await page.settle();
    const box = page.byId('remember');
    assert.ok(box);
    assert.ok(!box.checked);
    assert.match(page.text(), /ordinateur partagé/);
    box.checked = true;
    await page.signIn('coche', 'bon');
    assert.match(page.text(), /Bonjour Inès/);
    assert.match(page.lastCookie(), /Max-Age=\d+/);
});

test('connexion : première visite sans message, refus sous le champ, panne au-dessus du formulaire', async (t) => {
    t.mock.method(console, 'log', () => {});
    t.mock.method(console, 'error', () => {});
    mygesMock();
    const page = browser();
    await page.settle();
    assert.deepStrictEqual(page.alerts(), [], 'rien n\'a expiré : la personne arrive');

    const banner = () => page.root.all((e) => e.className === 'login-banner')[0].textContent;
    const fieldError = () => page.byId('password-error').textContent;
    await page.signIn('i.morel', 'mauvais');
    assert.match(fieldError(), /incorrect\. Ce sont ceux de MyGES, pas de Discord/);
    assert.strictEqual(banner(), '');
    assert.strictEqual(page.byId('password').getAttribute('aria-invalid'), 'true');

    page.failNext(502, '<html></html>');
    await page.signIn('i.morel', 'bon');
    assert.match(banner(), /redémarre/);
    assert.strictEqual(fieldError(), '');
    assert.strictEqual(page.byId('password').getAttribute('aria-invalid'), null);
    assert.strictEqual(page.byId('password').value, 'bon', 'rien ne dit qu\'il est faux : il reste');

    page.failNext(429, '<html></html>'); // nginx freine, sans passer par le panel
    await page.signIn('i.morel', 'bon');
    assert.match(banner(), /Trop de tentatives/);

    await page.signIn('i.morel', ''); // refusé par le panel, sans interroger MyGES : ne compte pas
    assert.doesNotMatch(fieldError(), /Discord|bloquer/);
    await page.signIn('i.morel', 'mauvais');
    assert.match(fieldError(), /incorrect\. Vérifie-les .* peuvent bloquer ton compte/, 'deuxième refus : insister a un risque');
});

test('connexion : Verr. Maj est signalé sous le mot de passe', async () => {
    const page = browser();
    await page.settle();
    const hint = () => page.root.all((e) => e.className === 'caps-lock small')[0].textContent;
    const field = page.byId('password');
    await field.fire('keyup', { getModifierState: (key) => key === 'CapsLock' });
    assert.match(hint(), /Verr\. Maj/);
    await field.fire('keyup', { getModifierState: () => false });
    assert.strictEqual(hint(), '');
    await field.fire('keydown'); // remplissage automatique : évènement sans getModifierState
    assert.strictEqual(hint(), '');
});

test('déconnexion : l\'onglet ne garde pas le nom du dernier écran', async (t) => {
    t.mock.method(console, 'log', () => {});
    mygesMock();
    const page = browser();
    await page.settle();
    await page.signIn('titre', 'bon');
    await page.go('notes');
    assert.match(page.context.document.title, /^Notes/);
    await page.button('Déconnexion').click();
    await page.settle();
    assert.strictEqual(page.context.document.title, 'Connexion | Panel étudiant');
});

test('connexion : le mot de passe s\'affiche à la demande, et se masque avant l\'envoi', async (t) => {
    t.mock.method(console, 'log', () => {});
    mygesMock();
    const page = browser();
    await page.settle();
    const type = () => page.byId('password').getAttribute('type');
    assert.strictEqual(type(), 'password');
    await page.button('Afficher').click();
    assert.strictEqual(type(), 'text');
    assert.strictEqual(page.button('Masquer').getAttribute('aria-label'), 'Masquer le mot de passe');
    await page.signIn('i.morel', 'mauvais');
    assert.strictEqual(type(), 'password');
});

test('connexion : « Ce qu\'on retient, ou pas » dit les durées que le code applique', async () => {
    const page = browser();
    await page.settle();
    await page.button('Ce qu\'on retient, ou pas').click();
    const shown = page.root.querySelector('dialog').textContent;

    // Une promesse faite aux étudiants : qui change l'une de ces durées corrige aussi le texte.
    const read = (...file) => fs.readFileSync(path.join(__dirname, '..', ...file), 'utf-8');
    const promises = [
        [/30 min d'inactivité/, read('src', 'panel', 'sessions.ts'), /IDLE_MS = 30 \* 60_000;/],
        [/12 h au plus/, read('src', 'panel', 'sessions.ts'), /MAX_AGE_MS = 12 \* 3_600_000;/],
        [/empreinte de ton compte est alors gardée 30 jours/, read('src', 'panel', 'sessions.ts'), /MAX_REMEMBERED_MS = 30 \* 86_400_000;/],
        [/15 min/, read('src', 'panel', 'app.ts'), /WINDOW_MS = 15 \* 60_000;/],
        [/1 h au plus/, read('src', 'core', 'mygesData.ts'), /archive: 60 \* 60_000,/],
        [/14 jours/, read('index.js'), /LOG_DAYS = 14;/],
        [/Ton pseudo et ton identifiant Discord, les commandes que tu lances/, read('src', 'index.ts'), /const who = `\$\{interaction\.user\.tag\} \(\$\{interaction\.user\.id\}\)`;/],
        [/sauf son journal, qui s'efface au bout de 14 jours/, read('src', 'commands', 'logout.ts'), /Mon journal garde ton pseudo et ton identifiant Discord 14 jours/],
        [/3 jours environ/, read('src', 'core', 'backups.ts'), /KEPT_COPIES = 3;/],
        [/12 prochaines semaines/, read('src', 'utils', 'ics.ts'), /ICS_WEEKS = 12;/],
        [/Valable 10 min/, read('src', 'utils', 'panelTicket.ts'), /TICKET_TTL_MS = 10 \* 60_000;/],
        [/L'écran revient ensuite à la connexion/, source, /^const IDLE_MS = 30 \* 60_000;$/m],
        [/ne note pas tes visites/, read('deploy', 'nginx', 'panel.conf'), /^ {4}access_log off;$/m],
    ];
    for (const [text, code, applied] of promises) {
        assert.match(shown, text);
        assert.match(code, applied);
    }
    assert.match(shown, /l'hébergeur a la clé/, 'le bot garde le mot de passe : la fenêtre ne le cache pas');
});

test('accueil : cours suivants, événements et actualités', async (t) => {
    t.mock.method(console, 'log', () => {});
    mygesMock([
        ['/me/events', () => json(200, { result: [{ event_id: 1, event_title: 'Forum entreprises', event_date: now + 48 * H, location: 'Nation', description: 'Rencontres' }, { event_id: 2, event_title: 'Passé', event_date: now - H }] })],
        ['/news', () => json(200, { result: { content: [{ title: 'Fermeture du campus', html: '<p>Texte</p>', date: now }] } })],
    ]);
    const page = browser();
    await page.settle();
    await page.signIn('accueil', 'bon');
    for (const expected of [/Ensuite/, /Forum entreprises/, /Fermeture du campus/, /Projets en cours/, /Cours à venir/]) assert.match(page.text(), expected);
    assert.doesNotMatch(page.text(), /Passé/);
    await page.button('Forum entreprises').click();
    assert.match(page.root.all((e) => e.tag === 'dialog')[0].textContent, /Rencontres/);
});

test('photos : initiales toujours présentes, photo retirée si elle ne charge pas', async (t) => {
    t.mock.method(console, 'log', () => {});
    mygesMock([
        ['/projects', () => json(200, { result: [{ project_id: 1, name: 'P', project_type_group: 'Libre', steps: [], groups: [{ project_group_id: 5, group_name: 'G', project_group_students: [{ u_id: 8, firstname: 'Léa', name: 'Roux' }, { firstname: 'Sans', name: 'Numéro' }] }] }] })],
        ['/practicals', () => json(200, { result: [] })],
    ]);
    const page = browser();
    await page.settle();
    await page.signIn('visages', 'bon');
    assert.ok(page.root.all((e) => e.tag === 'img' && e.attrs.src === '/api/photos/moi').length === 1, 'sa propre photo dans l\'en-tête');

    await page.go('projet/1/equipes');
    const img = page.root.all((e) => e.tag === 'img' && e.attrs.src === '/api/photos/8')[0];
    assert.strictEqual(img.attrs.loading, 'lazy');
    assert.strictEqual(img.attrs.alt, '');
    assert.match(img.parent.textContent, /LR/);
    await img.fire('error');
    assert.strictEqual(page.root.all((e) => e.tag === 'img' && e.attrs.src === '/api/photos/8').length, 0);
    assert.match(page.text(), /LR/);
    assert.strictEqual(page.root.all((e) => e.tag === 'img' && /undefined|null/.test(e.attrs.src)).length, 0, 'pas de requête sans identifiant');
});

test('agenda : une semaine vide garde sa grille', async (t) => {
    t.mock.method(console, 'log', () => {});
    mygesMock([['/agenda', () => json(200, { result: [] })]]);
    const page = browser();
    await page.settle();
    await page.signIn('grillevide', 'bon');
    await page.go('agenda');
    assert.match(page.text(), /Aucun cours cette semaine/);
    const week = page.root.all((e) => e.className.includes('week') && e.style.vars['--days'])[0];
    assert.strictEqual(week.style.vars['--days'], '5');
    assert.strictEqual(week.style.vars['--hours'], '10');
    assert.strictEqual(page.root.all((e) => e.className === 'week-day').length + page.root.all((e) => e.attrs['data-today']).length >= 5, true);
    assert.strictEqual(page.root.all((e) => e.className.startsWith('event')).length, 0);
});

test('notes : moyenne provisoire, tri, et détail d\'une matière au clic', async (t) => {
    t.mock.method(console, 'log', () => {});
    mygesMock([['/grades', () => json(200, { result: [
        { course: 'T1 - Anglais', trimester_name: 'Semestre 1', ccaverage: 9, grades: [9], ects: '2.0', coef: '2.0', lates: 1, rc_id: 42, teacher_last_name: 'Martin' },
        { course: 'T1 - Web', trimester_name: 'Semestre 1', ccaverage: 15, grades: [15], ects: '4.0' },
        { course: 'T1 - Droit', trimester_name: 'Semestre 1' },
    ] })]]);
    const page = browser();
    await page.settle();
    await page.signIn('notes', 'bon');
    assert.match(page.text(), /Moyenne provisoire/);

    await page.go('notes');
    assert.match(page.text(), /13,00/); // (9 × 2 + 15 × 4) / 6
    assert.match(page.text(), /Moyenne provisoire, contrôle continu compris/);
    assert.match(page.text(), /1 matière sous 10/);
    assert.match(page.text(), /0 sur 3 moyenne définitive/);
    const low = page.root.all((e) => e.className.includes('bar') && e.className.includes('low'));
    assert.ok(low.length > 0, 'note sous la moyenne repérée');

    // Frise : un point par moyenne connue, celle sous 10 marquée, les provisoires creuses.
    const dots = page.root.all((e) => e.className.startsWith('dot') && e.attrs.title);
    assert.deepStrictEqual(dots.map((d) => [d.attrs.title, d.className]), [['Anglais, 9,00', 'dot low provisional'], ['Web, 15,00', 'dot provisional']]);
    assert.strictEqual(dots[0].style.vars['--value'], String(9 / 20));

    // Sous 10 : dans son bloc, en tête, quel que soit le tri ; le tri range le reste.
    const heading = page.root.all((e) => e.tag === 'h2' && e.className === 'danger')[0];
    assert.strictEqual(heading.textContent, 'À surveiller (1)');
    const order = () => {
        const text = page.root.all((e) => e.tag === 'ul' && e.className === 'subjects').map((e) => e.textContent).join(' ');
        return ['Anglais', 'Droit', 'Web'].sort((a, b) => text.indexOf(a) - text.indexOf(b));
    };
    assert.deepStrictEqual(order(), ['Anglais', 'Web', 'Droit']);
    const sort = page.byId('tri');
    await sort.fire('change', { target: { value: 'matiere' } });
    assert.deepStrictEqual(order(), ['Anglais', 'Droit', 'Web']);
    await sort.fire('change', { target: { value: 'haute' } });
    assert.deepStrictEqual(order(), ['Anglais', 'Web', 'Droit']);
    assert.match(page.text(), /Les autres matières \(2\)/);

    await page.button('Anglais').click();
    await page.settle();
    const dialog = page.root.all((e) => e.tag === 'dialog')[0].textContent;
    for (const expected of [/Contrôle continu/, /9,00 \/ 20/, /Retards/, /Martin/, /Voir les supports/]) assert.match(dialog, expected);
});

test('notes : « Quelle note me faut-il ? », part de l\'examen estimée sur les matières déjà notées', async (t) => {
    t.mock.method(console, 'log', () => {});
    const { getCurrentYear } = dist('utils/schoolYear.js');
    const past = Number(getCurrentYear()) - 1;
    const row = (course, marks) => ({ course: `T1 - ${course}`, trimester_name: 'Semestre 1', ...marks });
    mygesMock([
        ['/me/years', () => json(200, { result: [past, past + 1] })],
        // 60 % d'examen l'an dernier : 10 × 0,4 + 15 × 0,6 = 13 ; notes trop proches ignorées.
        [`/${past}/grades`, () => json(200, { result: [row('Algo', { ccaverage: 10, exam: 15, average: 13 }), row('Droit', { ccaverage: 12, exam: 12.2, average: 12.2 })] })],
        ['/grades', () => json(200, { result: [row('Anglais', { ccaverage: 8, grades: [8] }), row('Web', { ccaverage: 11, grades: [11], exam: 14 }), row('Réseaux', {})] })],
    ]);
    const page = browser();
    await page.settle();
    await page.signIn('objectif', 'bon');
    await page.go('notes');
    await page.button('Anglais').click();
    const dialog = () => page.root.querySelector('dialog');
    assert.match(dialog().textContent, /hypothèse, à vérifier/); // avant l'estimation : 50 %, dit comme tel
    assert.match(dialog().textContent, /au moins 12,00 \/ 20/);
    await page.settle();
    assert.strictEqual(page.byId('part-examen').value, '60');
    assert.match(dialog().textContent, /estimée d'après une matière déjà notée/);
    assert.match(dialog().textContent, /au moins 11,34 \/ 20/); // 11,333… arrondi au-dessus : la note annoncée suffit

    const set = async (id, value) => { page.byId(id).value = value; await page.byId(id).fire('input'); };
    await set('moyenne-visee', '18');
    assert.match(dialog().textContent, /Hors d'atteinte : même avec 20 à l'examen, ta moyenne serait de 15,20/);
    await set('moyenne-visee', '3');
    assert.match(dialog().textContent, /déjà acquis : même avec 0 à l'examen, ta moyenne serait de 3,20/);
    await set('moyenne-visee', '');
    assert.match(dialog().textContent, /Indique une moyenne entre 0 et 20/);
    await dialog().close();

    // Examen déjà noté, ou aucune note : la question ne se pose pas.
    for (const name of ['Web', 'Réseaux']) {
        await page.button(name).click();
        assert.doesNotMatch(dialog().textContent, /Quelle note me faut-il/, name);
        await dialog().close();
    }
});

test('examens : dates, note à viser, supports ; une panne des notes ne cache pas les dates', async (t) => {
    t.mock.method(console, 'log', () => {});
    t.mock.method(console, 'error', () => {});
    const { getCurrentYear } = dist('utils/schoolYear.js');
    const year = Number(getCurrentYear());
    const exam = (id, startIn, name, rcId) => ({ ...course(id, startIn, name), type: 'Examen', discipline: { rc_id: rcId } });
    const row = (name, rcId, marks) => ({ course: `T1 - ${name}`, trimester_name: 'Semestre 1', rc_id: rcId, ...marks });
    let grades = () => json(200, { result: [
        row('Anglais', 41, { ccaverage: 8, grades: [8] }),
        row('Algo', 42, { ccaverage: 10, exam: 15, average: 13, grades: [10] }), // part de l'examen : 60 %
    ] });
    mygesMock([
        ['/me/years', () => json(200, { result: [year] })],
        ['/agenda', () => json(200, { result: [{ ...exam(3, 24 * 60, 'T1 - Droit', 43), rooms: [] }, course(1, 5, 'T1 - Web'), exam(2, 48, 'T1 - Anglais', 41)] })],
        ['/grades', () => grades()],
        ['/courses', () => json(200, { result: [{ rc_id: 41, name: 'T1 - Anglais', trimester: 'Semestre 1', has_documents: true }] })],
    ]);
    const page = browser();
    await page.settle();
    await page.signIn('examens', 'bon');
    await page.go('examens');
    const rows = () => page.root.all((e) => e.tag === 'ul' && e.className === 'rows dues')[0].kids;
    assert.match(page.text(), /2 examens d'ici 12 semaines, le prochain dans 2 jours\./);
    assert.strictEqual(rows().length, 2, 'les cours ordinaires n\'y sont pas');
    assert.match(rows()[0].textContent, /Anglais\s+\d{1,2} \S+ · \d{2}:\d{2} à \d{2}:\d{2} · Salle 12.*Objectif 10 de moyenne\. Il te faut au moins 11,34 \/ 20/s);
    assert.match(rows()[1].textContent, /Droit.*salle à venir/s);
    assert.doesNotMatch(rows()[1].textContent, /Objectif|supports/, 'ni note, ni support : rien à en dire');
    assert.match(page.text(), /compte pour 60 % de la moyenne, d'après une matière déjà notée/);

    // Le détail permet de changer l'objectif, comme depuis Notes.
    await rows()[0].all((e) => e.tag === 'button' && e.className === 'course')[0].click();
    assert.match(page.root.querySelector('dialog').textContent, /Quelle note me faut-il/);
    await page.root.querySelector('dialog').close();

    await page.button('Voir les supports').click();
    assert.strictEqual(page.context.location.hash, '#documents');
    await page.go('documents');
    assert.ok(page.folder('Anglais').getAttribute('aria-current'), 'le dossier de la matière est ouvert');

    grades = () => json(404, {});
    const other = browser();
    await other.settle();
    await other.signIn('examens-panne', 'bon');
    await other.go('examens');
    assert.match(other.text(), /2 examens/);
    assert.doesNotMatch(other.text(), /Objectif/);
});

test('examens : aucun annoncé, la page le dit', async (t) => {
    t.mock.method(console, 'log', () => {});
    mygesMock([['/agenda', () => json(200, { result: [course(1, 5, 'T1 - Web')] })]]);
    const page = browser();
    await page.settle();
    await page.signIn('sans-examen', 'bon');
    await page.go('examens');
    assert.match(page.text(), /Aucun examen annoncé dans les 12 prochaines semaines/);
});

test('notes : simulateur de la moyenne générale, au même calcul que le serveur', async (t) => {
    t.mock.method(console, 'log', () => {});
    const { getCurrentYear } = dist('utils/schoolYear.js');
    const past = Number(getCurrentYear()) - 1;
    const row = (course, ects, marks) => ({ course: `T1 - ${course}`, trimester_name: 'Semestre 1', ects, ...marks });
    mygesMock([
        ['/me/years', () => json(200, { result: [past, past + 1] })],
        ['/grades', () => json(200, { result: [
            row('Algo', '4', { ccaverage: 10, exam: 15, average: 13, grades: [10] }), // part de l'examen : 60 %
            row('Anglais', '2', { ccaverage: 8, grades: [8] }),
            row('Droit', '3', {}),
        ] })],
    ]);
    const page = browser();
    await page.settle();
    await page.signIn('simulateur', 'bon');
    await page.go('notes');
    await page.button('Simuler ma moyenne').click();
    await page.settle();
    const text = () => page.root.querySelector('dialog').textContent;
    const set = async (id, value) => { page.byId(id).value = value; await page.byId(id).fire('input'); };

    // Sans rien saisir : la moyenne du serveur, (13 × 4 + 8 × 2) / 6.
    assert.match(text(), /11,33 \/ 20 Ta moyenne actuelle/);
    assert.match(text(), /Anglais Note à l'examen, contrôle continu : 8,00/);
    assert.match(text(), /Droit Moyenne de la matière/);
    assert.doesNotMatch(text(), /Algo/, 'définitive : rien à saisir');
    assert.strictEqual(page.byId('part-examen').value, '60');

    await set('simulation-0', '13'); // Anglais : 8 × 0,4 + 13 × 0,6 = 11
    assert.match(text(), /12,33 \/ 20 Moyenne simulée, contre 11,33 aujourd'hui, contrôle continu compris \(\+1,00\)/);
    await set('simulation-1', '5'); // Droit entre dans le calcul : (52 + 22 + 15) / 9
    assert.match(text(), /9,89 \/ 20.*\(−1,44\)/);
    await set('part-examen', '100');
    assert.match(text(), /10,33 \/ 20/); // (52 + 26 + 15) / 9
    await set('simulation-1', '25');
    assert.match(text(), /Indique des notes entre 0 et 20/);
    await page.root.querySelector('dialog').close();

    // Une année passée ne se simule pas.
    await page.byId('annee').fire('change', { target: { value: String(past) } });
    await page.settle();
    assert.ok(!page.button('Simuler ma moyenne'));
});

test('notes : évolution des moyennes, une année lue à la fois et seulement à l\'ouverture', async (t) => {
    t.mock.method(console, 'log', () => {});
    t.mock.method(console, 'error', () => {});
    const { getCurrentYear } = dist('utils/schoolYear.js');
    const year = Number(getCurrentYear());
    const row = (semester, marks) => ({ course: 'T1 - Algo', trimester_name: `Semestre ${semester}`, ects: '4', ...marks });
    const grades = {
        [year - 2]: [row(1, { average: 9.5 }), row(2, { average: 12 })],
        [year - 1]: [row(1, { average: 14.25 }), row(2, {})], // second semestre jamais noté
        [year]: [row(1, { ccaverage: 11, grades: [11] })],
    };
    let broken = true;
    mygesMock([
        ['/me/years', () => json(200, { result: [year - 2, year - 1, year] })],
        ['/grades', (url) => {
            const asked = Number(url.match(/\/me\/(\d+)\/grades/)[1]);
            return asked === year - 2 && broken ? json(403, {}) : json(200, { result: grades[asked] });
        }],
    ]);
    const page = browser();
    await page.settle();
    await page.signIn('evolution', 'bon');
    await page.go('notes');
    const block = page.root.all((e) => e.tag === 'details')[0];
    assert.match(block.textContent, /Évolution de tes moyennes/);
    const reads = () => page.requests.filter((url) => url.startsWith('/api/notes'));
    assert.deepStrictEqual(reads(), ['/api/notes'], 'fermé : les autres années ne sont pas lues');

    const toggle = async (open) => { block.open = open; await block.fire('toggle', { currentTarget: block }); await page.settle(); };
    const label = (y) => `${y}-${y + 1}`;
    await toggle(true);
    assert.match(block.textContent, new RegExp(`Lecture impossible pour ${label(year - 2)}\\.`));
    assert.strictEqual(block.all((e) => e.tag === 'circle' && e.attrs.class.startsWith('curve-dot')).length, 2, 'les années lues sont tracées quand même');

    // Rouvert : l'année manquante est relue.
    broken = false;
    await toggle(false);
    await toggle(true);
    const dots = block.all((e) => e.tag === 'circle' && e.attrs.class.startsWith('curve-dot'));
    assert.deepStrictEqual(dots.map((e) => e.attrs.class), ['curve-dot low', 'curve-dot', 'curve-dot', 'curve-dot provisional']);
    const heights = dots.map((e) => Number(e.attrs.cy));
    assert.ok(heights[2] < heights[1] && heights[1] < heights[3] && heights[3] < heights[0], 'plus haut = meilleure moyenne');
    assert.ok(heights.every((y) => y >= 24 && y <= 126), 'dans le cadre');
    assert.deepStrictEqual(block.all((e) => e.tag === 'text').map((e) => e.textContent), ['14,25', '9,50', '11,00'], 'la plus haute, la plus basse et la dernière');
    const list = block.all((e) => e.className === 'curve-list')[0].textContent;
    assert.match(list, new RegExp(`${label(year - 2)}.*Semestre 1 : 9,50.*Semestre 2 : 12,00.*${label(year)}.*Semestre 1 : 11,00 \\(provisoire\\)`));

    // Complète : rouvrir ne relit plus rien.
    const count = reads().length;
    await toggle(false);
    await toggle(true);
    assert.strictEqual(reads().length, count);
});

test('impression : un bouton sur l\'agenda et les notes, et une mention réservée au papier', async (t) => {
    t.mock.method(console, 'log', () => {});
    mygesMock();
    const page = browser();
    let printed = 0;
    page.window.print = () => { printed++; };
    await page.settle();
    await page.signIn('papier', 'bon');
    for (const [view, label] of [['agenda', 'Imprimer la semaine'], ['notes', 'Imprimer mes notes']]) {
        await page.go(view);
        assert.strictEqual(page.byId('contenu').getAttribute('data-view'), view);
        await page.button(label).click();
        assert.match(page.root.all((e) => e.className.startsWith('print-only'))[0].textContent, /Inès Morel · Document non officiel/);
    }
    assert.strictEqual(printed, 2);
});

test('notes : une lettre sans note chiffrée n\'est pas présentée comme un résultat', async (t) => {
    t.mock.method(console, 'log', () => {});
    mygesMock([['/grades', () => json(200, { result: [
        { course: 'T1 - Anglais', trimester_name: 'Semestre 1', letter_mark: 'B' },
        { course: 'T1 - Web', trimester_name: 'Semestre 1', letter_mark: 'B', average: 14 },
    ] })]]);
    const page = browser();
    await page.settle();
    await page.signIn('lettre', 'bon');
    await page.go('notes');
    const name = (label) => page.root.all((e) => e.tag === 'button' && e.className === 'subject' && e.textContent.includes(label))[0];
    assert.match(name('Anglais').textContent, /Pas de note/);

    await name('Anglais').click();
    assert.doesNotMatch(page.root.all((e) => e.tag === 'dialog')[0].textContent, /Mention/);
    await page.root.all((e) => e.tag === 'dialog')[0].close();

    await name('Web').click();
    assert.match(page.root.all((e) => e.tag === 'dialog')[0].textContent, /Mention/);
});

test('session expirée en cours de route : retour à la connexion avec un message', async (t) => {
    t.mock.method(console, 'log', () => {});
    let expired = false;
    mygesMock([['/courses', () => (expired ? json(401, {}) : json(200, { result: [] }))]]);
    const page = browser();
    await page.settle();
    await page.signIn('expire', 'bon');
    expired = true;
    await page.go('documents');
    assert.match(page.text(), /Se connecter/);
    assert.match(page.alerts().join(), /session a expiré/);
});

test('MyGes en panne : message et bouton Réessayer, l\'écran n\'est pas blanc', async (t) => {
    t.mock.method(console, 'log', () => {});
    t.mock.method(console, 'error', () => {});
    let down = true;
    mygesMock([['/absences', () => (down ? json(404, {}) : json(200, { result: [] }))]]);
    const page = browser();
    await page.settle();
    await page.signIn('panne', 'bon');
    await page.go('absences');
    assert.match(page.alerts().join(), /ne répond pas/);

    down = false;
    await page.button('Réessayer').click();
    await page.settle();
    assert.match(page.text(), /Aucune absence/);
});

test('accueil sans cours ni données : états vides lisibles', async (t) => {
    t.mock.method(console, 'log', () => {});
    mygesMock([
        ['/agenda', () => new Response(null, { status: 204 })],
        ['/grades', () => new Response(null, { status: 204 })],
        ['/absences', () => new Response(null, { status: 204 })],
        ['/projects', () => new Response(null, { status: 204 })],
        ['/practicals', () => new Response(null, { status: 204 })],
    ]);
    const page = browser();
    await page.settle();
    await page.signIn('vide', 'bon');
    assert.match(page.text(), /Aucun cours dans les 6 prochaines semaines/);
    assert.match(page.text(), /Rien à rendre/);
});

test('échéances : en jours de calendrier, heure de Paris, changement d\'heure compris', () => {
    const page = browser();
    const at = (iso) => new Date(iso).getTime();
    const from = (iso) => vm.runInContext(`Date.now = () => ${at(iso)}`, page.context);
    const relative = (iso) => vm.runInContext(`relative(${at(iso)})`, page.context);

    from('2026-11-09T09:00:00Z'); // 10 h à Paris
    assert.strictEqual(relative('2026-11-09T13:00:00Z'), 'aujourd\'hui'); // 14 h, le même jour
    assert.strictEqual(relative('2026-11-09T22:59:00Z'), 'aujourd\'hui'); // 23 h 59
    assert.strictEqual(relative('2026-11-09T23:00:00Z'), 'demain'); // minuit
    assert.strictEqual(relative('2026-11-10T19:00:00Z'), 'demain'); // 33 h plus tard, toujours demain
    assert.strictEqual(relative('2026-11-11T08:00:00Z'), 'dans 2 jours');

    from('2027-03-27T22:00:00Z'); // 23 h à Paris, la veille du passage à l'heure d'été
    assert.strictEqual(relative('2027-03-28T21:59:00Z'), 'demain');
    assert.strictEqual(relative('2027-03-28T22:00:00Z'), 'dans 2 jours');
});

test('accueil : cours en cours avec son heure de fin, et prochain examen mis en avant', async (t) => {
    t.mock.method(console, 'log', () => {});
    const started = Date.now() - H;
    const running = { ...course(1, 0, 'T1 - Réseaux'), start_date: started, end_date: started + 2 * H };
    const exam = { ...course(2, 240, 'T1 - Anglais'), type: 'Examen' };
    mygesMock([['/agenda', () => json(200, { result: [running, exam] })]]);
    const page = browser();
    await page.settle();
    await page.signIn('examen', 'bon');
    assert.match(page.text(), /Cours en cours, jusqu'à \d{2}:\d{2}/);
    assert.match(page.text(), /Reste 1 h/);
    assert.match(page.text(), /Échéances/);
    assert.match(page.text(), /Anglais\s+Examen · \d{2}:\d{2}.*Dans \d+ jours/);
});

/** Aujourd'hui à h:mm, heure de Paris (TZ du test), ou un autre jour avec `days`. */
const todayAt = (hour, minute = 0, days = 0) => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    d.setHours(hour, minute, 0, 0);
    return d.getTime();
};

test('accueil : le cours à la une et la phrase du jour suivent l\'heure', async (t) => {
    t.mock.method(console, 'log', () => {});
    const slot = (id, name, from, to, extra = {}) => ({ ...course(id, 0, name), start_date: todayAt(...from), end_date: todayAt(...to), ...extra });
    mygesMock([
        ['/agenda', () => json(200, { result: [
            slot(1, 'T1 - Architecture', [9], [12, 15]),
            slot(2, 'T1 - Anglais', [13, 30], [15]),
            slot(3, 'T1 - Projet suivi', [15, 15], [17, 30]),
            slot(4, 'T1 - Droit', [9], [11], { type: 'Examen', start_date: todayAt(9, 0, 1), end_date: todayAt(11, 0, 1) }),
        ] })],
        ['/projects', () => json(200, { result: [{ project_id: 1, name: 'Projet Web', steps: [{ psp_id: 1, psp_limit_date: Date.now() + 48 * H, psp_type: 'Rendu' }] }] })],
    ]);
    const cases = [
        [[7, 45], /Prochain cours, dans 1 h 15 min/, /3 cours aujourd'hui, le premier à 09:00, examen demain, rendu dans 2 jours\./],
        [[10, 40], /Cours en cours, jusqu'à 12:15.*Reste 1 h 35 min.*Ensuite : Anglais à 13:30, après 1 h 15 min de pause/, /^.*3 cours aujourd'hui, examen demain/],
        [[12, 40], /Pause, prochain cours dans 50 min/, /Encore 2 cours aujourd'hui, examen demain/],
        [[18, 5], /Journée terminée\. Prochain cours, demain.*Examen/, /Journée terminée, examen demain, rendu dans 2 jours\./],
    ];
    for (const [i, [clock, hero, summary]] of cases.entries()) {
        const page = browser({ clock: todayAt(...clock) });
        await page.settle();
        await page.signIn(`heure${i}`, 'bon');
        assert.match(page.text(), hero, `à ${clock.join(':')}`);
        assert.match(page.text(), summary, `à ${clock.join(':')}`);
    }

    const live = browser({ clock: todayAt(10, 40) });
    await live.settle();
    await live.signIn('frise', 'bon');
    const flow = live.root.all((e) => e.className === 'flow')[0];
    assert.match(flow.textContent, /Pause, 1 h 15 min/);
    assert.match(flow.textContent, /Pause, 15 min/);
    assert.strictEqual(flow.all((e) => e.className.startsWith('flow-item live')).length, 1, 'un seul cours repéré en cours');
    const bar = live.root.all((e) => e.className === 'pbar')[0];
    assert.ok(Math.abs(bar.style.vars['--value'] - 100 / 195) < 0.001, 'avancement : 1 h 40 sur 3 h 15');
});

test('accueil : échéances, jours à venir et lien vers la bonne semaine de l\'agenda', async (t) => {
    t.mock.method(console, 'log', () => {});
    mygesMock([['/agenda', () => json(200, { result: [{ ...course(1, 0, 'T1 - Droit'), type: 'Examen', start_date: todayAt(9, 0, 1), end_date: todayAt(11, 0, 1) }] })]]);
    const page = browser({ clock: todayAt(10, 40) });
    await page.settle();
    await page.signIn('jours', 'bon');
    const due = page.root.all((e) => e.className === 'rows dues')[0];
    assert.match(due.textContent, /Droit\s+Examen · 09:00.*Demain/);
    assert.match(due.textContent, /Projet Web/, 'les rendus sont dans la même liste');
    assert.ok(page.root.all((e) => e.className === 'flag exam').length === 1, 'le jour de l\'examen est marqué');

    // Un appui sur un jour ouvre la semaine de ce jour : demain porte l'examen, il est donc toujours là.
    const tomorrow = new Date(todayAt(12, 0, 1)).toLocaleDateString('sv-SE');
    await page.root.all((e) => e.className === 'ahead-day')[0].click();
    await page.go('agenda');
    assert.ok(page.requests.includes(`/api/agenda?week=${tomorrow}`), 'agenda ouvert sur la semaine de demain');
});

test('aller à : Ctrl K, filtre sans accents, flèches, Entrée', async (t) => {
    t.mock.method(console, 'log', () => {});
    mygesMock();
    const page = browser();
    await page.settle();
    await page.signIn('palette', 'bon');
    const dialog = () => page.root.all((e) => e.tag === 'dialog')[0];
    const options = () => page.root.all((e) => e.attrs.role === 'option').map((e) => e.textContent.replace(/\s+/g, ' ').trim());

    let prevented = false;
    page.windowListeners.keydown({ key: 'k', ctrlKey: true, target: {}, preventDefault() { prevented = true; } });
    assert.ok(prevented && dialog(), 'Ctrl K ouvre la fenêtre');
    assert.strictEqual(options().length, 11, 'sans saisie : toutes les pages');
    const input = page.root.all((e) => e.attrs.role === 'combobox')[0];
    assert.ok(input.focused, 'le champ a le focus');

    input.value = 'ECOLE nation';
    await input.fire('input');
    assert.deepStrictEqual(options(), [], 'aucune page ne contient tous les mots');
    assert.match(dialog().textContent, /Rien ne correspond/);

    input.value = 'Evenement';
    await input.fire('input');
    assert.deepStrictEqual(options(), ['Événements']);

    input.value = 'pro';
    await input.fire('input');
    assert.deepStrictEqual(options().slice(0, 2), ['Projets', 'Mon profil']);
    await input.fire('keydown', { key: 'ArrowDown' });
    assert.strictEqual(input.getAttribute('aria-activedescendant'), 'palette-option-1');
    await input.fire('keydown', { key: 'Enter' });
    assert.strictEqual(page.context.location.hash, '#profil');
    assert.strictEqual(dialog(), undefined, 'fenêtre fermée');

    // Pas de deuxième fenêtre par-dessus une autre, ni dans un champ de saisie.
    page.windowListeners.keydown({ key: '/', target: { tagName: 'INPUT' }, preventDefault() { assert.fail('dans un champ'); } });
    page.windowListeners.keydown({ key: '/', target: {}, preventDefault() {} });
    assert.ok(dialog(), '« / » ouvre aussi la fenêtre');
});

test('aller à : une seule fenêtre, bouton Fermer, résultats annoncés, rendus de l\'accueil', async (t) => {
    t.mock.method(console, 'log', () => {});
    mygesMock([['/projects', () => json(200, { result: [{ project_id: 7, name: 'Projet Web', steps: [{ psp_id: 1, psp_limit_date: Date.now() + 48 * H, psp_type: 'Rendu' }] }] })]]);
    const page = browser();
    await page.settle();
    await page.signIn('palette2', 'bon');
    await page.settle();
    const dialogs = () => page.root.all((e) => e.tag === 'dialog');
    const status = () => page.root.all((e) => e.attrs.role === 'status')[0].textContent;
    const key = (extra = {}) => {
        let prevented = false;
        page.windowListeners.keydown({ key: 'k', ctrlKey: true, target: {}, preventDefault() { prevented = true; }, ...extra });
        return prevented;
    };

    assert.ok(key(), 'Ctrl K ouvre la fenêtre');
    assert.strictEqual(dialogs().length, 1);
    assert.ok(key(), 'déjà ouverte : le raccourci reste à nous, pas à la recherche du navigateur');
    assert.strictEqual(dialogs().length, 1, 'pas de deuxième fenêtre');
    assert.deepStrictEqual(page.root.all((e) => e.attrs.role === 'group').map((e) => e.attrs['aria-label']), ['Pages']);

    await page.settle(); // l'accueil est chargé : ses rendus deviennent cherchables
    const input = page.root.all((e) => e.attrs.role === 'combobox')[0];
    input.value = 'projet web';
    await input.fire('input');
    const found = page.root.all((e) => e.attrs.role === 'option').map((e) => e.textContent.replace(/\s+/g, ' ').trim());
    assert.ok(found.some((text) => /^Projet Web/.test(text)), 'le rendu de l\'accueil est trouvé');
    assert.deepStrictEqual(page.root.all((e) => e.attrs.role === 'group').map((e) => e.attrs['aria-label']), ['Rendus']);
    assert.match(status(), /^\d+ résultats?$/);

    input.value = 'zzz';
    await input.fire('input');
    assert.strictEqual(status(), 'Aucun résultat');
    assert.strictEqual(input.getAttribute('aria-expanded'), 'false');

    await page.button('Fermer').click();
    assert.strictEqual(dialogs().length, 0, 'le bouton Fermer ferme la fenêtre');
});

test('aller à : matières et fichiers, les documents ne sont demandés qu\'à la première saisie', async (t) => {
    t.mock.method(console, 'log', () => {});
    mygesMock([['/news', () => json(200, { result: { content: [{ ne_id: 1, title: 'Maintenance des réseaux', summary: 'Coupure', date: now - H }] } })]]);
    const page = browser();
    await page.settle();
    await page.signIn('palette3', 'bon');
    await page.settle();
    const seen = (prefix) => page.requests.filter((url) => url.startsWith(prefix)).length;
    const dialogs = (className) => page.root.all((e) => e.tag === 'dialog' && e.className.startsWith(className));
    const labelled = () => page.root.all((e) => e.attrs.role === 'group').map((group) => [group.attrs['aria-label'], group.all((e) => e.attrs.role === 'option').map((e) => e.all((c) => c.className === 'line name')[0].textContent)]);

    page.windowListeners.keydown({ key: 'k', ctrlKey: true, target: {}, preventDefault() {} });
    await page.settle();
    assert.strictEqual(seen('/api/notes'), 1, 'les notes sont chargées à l\'ouverture');
    assert.strictEqual(seen('/api/documents'), 0, 'les documents attendent la première saisie');

    const input = page.root.all((e) => e.attrs.role === 'combobox')[0];
    input.value = 'reseaux';
    await input.fire('input');
    await page.settle();
    assert.ok(seen('/api/documents') >= 2, 'liste des dossiers, puis le contenu de chacun');
    // Un cours et une actualité de l'accueil, la matière et le fichier : rangés par famille, pas par arrivée.
    assert.deepStrictEqual(labelled().map(([name]) => name), ['Cours', 'Notes', 'Documents', 'Actualités']);
    assert.match(page.text(), /Semestre 1 · 13,25 \/ 20/, 'semestre et moyenne servent de repères');

    input.value = 'cours 1';
    await input.fire('input');
    assert.deepStrictEqual(labelled().find(([name]) => name === 'Documents'), ['Documents', ['Cours 1']]);
    const before = seen('/api/documents');
    input.value = 'cours';
    await input.fire('input');
    assert.strictEqual(seen('/api/documents'), before, 'une deuxième saisie ne redemande rien');

    input.value = 'cours 1';
    await input.fire('input');
    await input.fire('keydown', { key: 'Enter' });
    const viewer = dialogs('viewer')[0];
    assert.ok(viewer, 'la visionneuse s\'ouvre sur le fichier');
    assert.match(viewer.textContent, /Cours 1/);
    assert.strictEqual(dialogs('sheet palette').length, 0, 'la fenêtre de recherche est fermée');

    // Une matière s'ouvre dans sa fiche.
    page.windowListeners.keydown({ key: 'k', ctrlKey: true, target: {}, preventDefault() {} });
    await dialogs('viewer')[0].close();
    page.windowListeners.keydown({ key: 'k', ctrlKey: true, target: {}, preventDefault() {} });
    await page.settle();
    const field = page.root.all((e) => e.attrs.role === 'combobox')[0];
    field.value = 'reseaux';
    await field.fire('input');
    const subject = page.root.all((e) => e.attrs.role === 'option' && e.textContent.includes('Semestre 1'))[0];
    await subject.click();
    assert.match(dialogs('sheet')[0].textContent, /Moyenne\s+13,25/);
});

test('navigation : Échap rend le focus à Plus, Tab hors du menu le ferme, la page courante est annoncée', async (t) => {
    t.mock.method(console, 'log', () => {});
    mygesMock();
    const page = browser();
    await page.settle();
    await page.signIn('menu', 'bon');
    const plus = page.root.all((e) => e.className === 'plus')[0];
    const menu = page.byId('plus-menu');
    const link = menu.all((e) => e.tag === 'a')[0];
    const escape = (target) => page.windowListeners.keydown({ key: 'Escape', target, preventDefault() {} });
    const opened = () => plus.getAttribute('aria-expanded') === 'true';

    await plus.click();
    assert.ok(opened());
    plus.focused = false;
    escape(link);
    assert.ok(!opened() && plus.focused, 'le focus qui était dans le menu revient au bouton');

    await plus.click();
    plus.focused = false;
    escape({});
    assert.ok(!opened() && !plus.focused, 'focus ailleurs : Échap ne le déplace pas');

    await plus.click();
    await menu.fire('focusout', { relatedTarget: link });
    assert.ok(opened(), 'le focus reste dans le menu');
    await menu.fire('focusout', { relatedTarget: page.byId('contenu') });
    assert.ok(!opened(), 'le focus part vers le contenu : le menu se ferme');

    await page.go('absences');
    assert.strictEqual(plus.getAttribute('aria-current'), 'true', 'la page courante est dans Plus');
    await page.go('agenda');
    assert.strictEqual(plus.getAttribute('aria-current'), null);
});

test('accueil : agenda en panne, pas de « Sans cours » mensonger ; la phrase du jour commence par une majuscule', async (t) => {
    t.mock.method(console, 'log', () => {});
    t.mock.method(console, 'error', () => {});
    mygesMock([
        ['/agenda', () => json(404, {})],
        ['/projects', () => json(200, { result: [{ project_id: 1, name: 'Projet Web', steps: [{ psp_id: 1, psp_limit_date: Date.now() + 30 * H, psp_type: 'Rendu' }] }] })],
    ]);
    const page = browser();
    await page.settle();
    await page.signIn('panne2', 'bon');
    assert.match(page.text(), /cours sont indisponibles/);
    assert.doesNotMatch(page.text(), /Sans cours/);
    assert.doesNotMatch(page.text(), /Prochains jours/);
    assert.match(page.root.all((e) => e.className === 'day-summary')[0].textContent, /^Rendu /);
});

test('accueil : un onglet laissé ouvert se remet à l\'heure à son retour', async (t) => {
    t.mock.method(console, 'log', () => {});
    const slot = (from, to) => ({ ...course(1, 0, 'T1 - Architecture'), start_date: todayAt(...from), end_date: todayAt(...to) });
    mygesMock([['/agenda', () => json(200, { result: [slot([9], [12, 15])] })]]);
    const page = browser({ clock: todayAt(7, 45) });
    await page.settle();
    await page.signIn('veille', 'bon');
    assert.match(page.text(), /Prochain cours, dans 1 h 15 min/);

    page.setClock(todayAt(7, 45) + 30_000);
    await page.documentListeners.visibilitychange();
    await page.settle();
    assert.match(page.text(), /dans 1 h 15 min/, 'moins d\'une minute : rien n\'est redessiné');

    page.setClock(todayAt(10, 40));
    await page.documentListeners.visibilitychange();
    await page.settle();
    assert.match(page.text(), /Cours en cours, jusqu'à 12:15/, 'trois heures plus tard : l\'accueil est à jour');

    page.setClock(todayAt(10, 40) + 5 * 60_000);
    page.context.document.visibilityState = 'hidden';
    await page.documentListeners.visibilitychange();
    assert.doesNotMatch(page.text(), /Reste 1 h 30 min/, 'onglet masqué : rien à redessiner');
});

const MINUTE = 60_000;

/** Avance l'heure du serveur et celle de la page : `at` minutes après la connexion. */
function sharedClock(t) {
    const real = Date.now;
    let offset = 0;
    t.mock.method(Date, 'now', () => real() + offset);
    return (at, ...pages) => {
        offset = at * MINUTE;
        for (const page of pages) page.setClock(real() + offset);
    };
}

const expiringIn = (seconds) => ['oauth', () => redirect(`x:/#access_token=t&token_type=bearer&expires_in=${seconds}`)];
const sessionChecks = (page) => page.requests.filter((url) => url === '/api/session').length;

test('onglet oublié : les notes ne restent pas à l\'écran quand la session s\'est éteinte', async (t) => {
    t.mock.method(console, 'log', () => {});
    mygesMock([expiringIn(604_800)]);
    const setTime = sharedClock(t);
    const page = browser();
    await page.settle();
    await page.signIn('oublie', 'bon');
    await page.go('notes');
    const asked = sessionChecks(page);

    setTime(29, page);
    await page.tick();
    assert.strictEqual(sessionChecks(page), asked, 'rien à demander avant 30 min');
    assert.match(page.text(), /13,25/);

    setTime(31, page);
    page.failNext(502, '<html>');
    await page.tick();
    assert.match(page.text(), /13,25/, 'une panne ne dit pas que la session est morte');

    await page.tick();
    assert.doesNotMatch(page.text(), /13,25/);
    assert.match(page.text(), /Se connecter/);
    assert.match(page.alerts().join(), /session a expiré/);

    const after = page.requests.length;
    await page.tick();
    assert.strictEqual(page.requests.length, after, 'à la connexion, plus rien à surveiller');
});

test('onglet oublié : un autre onglet actif garde la session, et la vérifier ne la prolonge pas', async (t) => {
    t.mock.method(console, 'log', () => {});
    mygesMock([expiringIn(604_800)]);
    const setTime = sharedClock(t);
    const forgotten = browser();
    await forgotten.settle();
    await forgotten.signIn('deux.onglets', 'bon');
    await forgotten.go('notes');

    const active = browser({ cookie: forgotten.cookieValue() });
    await active.settle();
    setTime(20, forgotten, active);
    await active.go('absences');

    setTime(31, forgotten, active);
    await forgotten.tick();
    assert.match(forgotten.text(), /13,25/, 'session encore ouverte grâce à l\'autre onglet');
    const asked = sessionChecks(forgotten);
    setTime(45, forgotten, active);
    await forgotten.tick();
    assert.strictEqual(sessionChecks(forgotten), asked, 'le serveur a dit combien de temps il restait');

    setTime(51, forgotten, active);
    await forgotten.tick();
    assert.match(forgotten.text(), /Se connecter/, 'trente minutes après la dernière vraie demande');
});

test('onglet oublié : « Rester connecté » le garde, un document ouvert aussi, et la connexion suivante repart de zéro', async (t) => {
    t.mock.method(console, 'log', () => {});
    mygesMock([expiringIn(604_800)]);
    const setTime = sharedClock(t);
    const page = browser();
    await page.settle();
    page.byId('remember').checked = true;
    await page.signIn('reste', 'bon');
    await page.go('notes');
    for (const at of [31, 62, 600]) {
        setTime(at, page);
        await page.tick();
    }
    assert.match(page.text(), /13,25/);
    assert.strictEqual(sessionChecks(page), 2, 'une à l\'ouverture, une après 30 min, puis plus rien');

    await page.button('Déconnexion').click();
    await page.settle();
    await page.signIn('reste', 'bon'); // sans la case, cette fois
    await page.go('documents');
    await page.folder('Réseaux').click();
    await page.settle();
    await page.button('Aperçu').click();
    setTime(640, page);
    await page.tick();
    assert.ok(page.root.querySelector('dialog.viewer'), 'lire un cours plus de 30 min ne le referme pas');
    await page.root.querySelector('dialog').close();
    await page.tick();
    assert.match(page.text(), /Se connecter/);
});

test('retour sur l\'onglet : tout écran trop vieux se relit, sans perdre l\'ancien si MyGES est en panne', async (t) => {
    t.mock.method(console, 'log', () => {});
    t.mock.method(console, 'error', () => {});
    let average = 13.25;
    mygesMock([
        expiringIn(604_800),
        ['/grades', () => json(200, { result: [{ course: 'T1 - Réseaux', trimester_name: 'Semestre 1', average, grades: [12] }] })],
    ]);
    const setTime = sharedClock(t);
    const page = browser();
    await page.settle();
    page.byId('remember').checked = true;
    await page.signIn('retour', 'bon');
    await page.go('notes');
    const reads = () => page.requests.filter((url) => url === '/api/notes').length;
    const before = reads();
    const comeBack = async (at) => {
        setTime(at, page);
        await page.documentListeners.visibilitychange();
        await page.settle();
    };

    await comeBack(5);
    assert.strictEqual(reads(), before, 'cinq minutes : une recherche en cours n\'est pas perdue');

    page.failNext(502, '<html>', '/api/notes');
    await comeBack(70);
    assert.strictEqual(reads(), before + 1);
    assert.match(page.text(), /13,25/, 'l\'écran précédent reste');
    assert.deepStrictEqual(page.alerts(), []);

    average = 15.5;
    await comeBack(140); // au-delà du cache d'une heure du serveur
    assert.match(page.text(), /15,50/);
});

test('navigation : une icône par entrée, trois groupes, déconnexion en bas du menu', async (t) => {
    t.mock.method(console, 'log', () => {});
    mygesMock();
    const page = browser();
    await page.settle();
    await page.signIn('nav', 'bon');
    const nav = page.root.all((e) => e.tag === 'nav')[0];
    const links = nav.all((e) => e.tag === 'a');
    assert.strictEqual(links.length, 10);
    assert.ok(links.every((a) => a.all((e) => e.tag === 'svg' && e.attrs['aria-hidden'] === 'true').length === 1), 'une icône décorative par lien');
    assert.deepStrictEqual(nav.all((e) => e.className === 'group').map((e) => e.textContent), ['Principal', 'Suivi', 'École']);
    const logout = nav.all((e) => e.tag === 'button' && e.className === 'logout')[0];
    assert.match(logout.textContent, /Déconnexion/);
    assert.ok(page.button('Aller à'), 'bouton de recherche dans l\'en-tête');
});

test('déconnexion ratée : la session reste affichée, avec un message, et un nouvel essai aboutit', async (t) => {
    t.mock.method(console, 'log', () => {});
    mygesMock();
    const page = browser();
    await page.settle();
    await page.signIn('sortie', 'bon');

    page.failNext(502, '<html>');
    await page.button('Déconnexion').click();
    await page.settle();
    assert.match(page.alerts().join(), /session reste ouverte/);
    assert.ok(page.button('Déconnexion'), 'toujours dans le panel');
    assert.ok(page.lastCookie().includes('__Host-panel=') && !/Max-Age=0/.test(page.lastCookie()), 'cookie intact');

    await page.button('Déconnexion').click();
    await page.settle();
    assert.match(page.lastCookie(), /Max-Age=0/);
    assert.ok(page.byId('password'), 'écran de connexion');
});

test('réponse encore en route à la déconnexion : elle ne ressort pas au compte suivant', async (t) => {
    t.mock.method(console, 'log', () => {});
    t.mock.method(console, 'error', () => {});
    let release;
    let slow = true;
    const grades = (course) => json(200, { result: [{ course, trimester_name: 'Semestre 1', average: 12, grades: [12] }] });
    mygesMock([['/grades', () => (slow ? new Promise((resolve) => { release = () => resolve(grades('Matière de A')); }) : grades('Matière de B'))]]);
    const page = browser();
    await page.settle();
    await page.signIn('compte.a', 'bon');
    await page.go('notes');

    await page.button('Déconnexion').click();
    await page.settle();
    release();
    await page.settle();

    slow = false;
    await page.signIn('compte.b', 'bon');
    await page.go('notes');
    assert.match(page.text(), /Matière de B/);
    assert.doesNotMatch(page.text(), /Matière de A/);
});

test('défilement : chaque projet garde le sien, un autre projet s\'ouvre en haut', async (t) => {
    t.mock.method(console, 'log', () => {});
    const project = (id) => ({ project_id: id, name: `Projet ${id}`, steps: [{ psp_id: id, psp_limit_date: now + 30 * H, psp_type: 'Rendu' }] });
    mygesMock([['/projects', () => json(200, { result: [project(1), project(2)] })]]);
    const page = browser();
    await page.settle();
    await page.signIn('defile', 'bon');

    await page.go('projet/1');
    page.window.scrollY = 500;
    await page.go('projets');
    page.window.scrollY = 0;
    await page.go('projet/2');
    assert.strictEqual(page.window.lastScroll, 0);
    await page.go('projet/1');
    assert.strictEqual(page.window.lastScroll, 500);
});

test('équipes : le filtre gardé d\'un autre projet ne vide pas la liste d\'un projet complet', async (t) => {
    t.mock.method(console, 'log', () => {});
    const project = (id, students) => ({ project_id: id, name: `Projet ${id}`, project_type_group: 'Libre', project_max_student_group: 2, steps: [], groups: [{ project_group_id: id * 10, group_name: `Groupe ${id}`, project_group_students: students }] });
    mygesMock([['/projects', () => json(200, { result: [project(1, [{ u_id: 1 }]), project(2, [{ u_id: 1 }, { u_id: 2 }])] })]]);
    const page = browser();
    await page.settle();
    await page.signIn('filtre', 'bon');

    await page.go('projet/1/equipes');
    await page.button('Avec de la place').click();
    await page.go('projet/2/equipes');
    assert.match(page.text(), /Groupe 2/);
    assert.doesNotMatch(page.text(), /Aucune équipe ne correspond/);
});

test('actualités : un texte n\'est coupé que si « Lire la suite » existe', async (t) => {
    t.mock.method(console, 'log', () => {});
    const items = [{ ne_id: 1, title: 'Courte', summary: 'x'.repeat(200), date: now }, { ne_id: 2, title: 'Longue', summary: 'y'.repeat(300), date: now }];
    mygesMock([['/news', () => json(200, { result: { content: items } })]]);
    const page = browser();
    await page.settle();
    await page.signIn('news', 'bon');
    await page.go('actualites');
    const clamped = page.root.all((e) => e.className.includes('clamp')).map((e) => e.textContent[0]);
    assert.deepStrictEqual(clamped, ['y']);
    assert.strictEqual(page.root.all((e) => e.tag === 'button' && e.textContent === 'Lire la suite').length, 1);
});

/** Contenu d'un ZIP sans compression : { nom: texte }, sommes de contrôle et longueurs vérifiées. */
async function unzip(blob) {
    const data = Buffer.from(await blob.arrayBuffer());
    const end = data.length - 22;
    assert.strictEqual(data.readUInt32LE(end), 0x06054b50);
    const files = {};
    let at = data.readUInt32LE(end + 16);
    assert.strictEqual(at + data.readUInt32LE(end + 12), end, 'répertoire central à sa place');
    for (let n = 0; n < data.readUInt16LE(end + 10); n++) {
        assert.strictEqual(data.readUInt32LE(at), 0x02014b50);
        const [crc, size, nameLength, local] = [data.readUInt32LE(at + 16), data.readUInt32LE(at + 24), data.readUInt16LE(at + 28), data.readUInt32LE(at + 42)];
        const name = data.toString('utf8', at + 46, at + 46 + nameLength);
        assert.strictEqual(data.readUInt32LE(local), 0x04034b50);
        assert.strictEqual(data.toString('utf8', local + 30, local + 30 + nameLength), name);
        const content = data.subarray(local + 30 + nameLength, local + 30 + nameLength + size);
        assert.strictEqual(crc, zlib.crc32(content), name);
        assert.ok(!(name in files), `doublon : ${name}`);
        files[name] = content.toString();
        at += 46 + nameLength;
    }
    return files;
}

const folderMock = (labels, answer) => mygesMock([
    ...labels.map((_, i) => [`/me/42/files/${i + 1}`, (url, init) => answer(i + 1, init)]),
    ['/me/42/files', () => json(200, { result: labels.map((label, i) => ({ oc_id: i + 1, label, extension: 'txt', update_date: now - i * H })) })],
]);
const plainFile = (text) => new Response(text, { headers: { 'content-type': 'application/octet-stream' } });

test('documents : tout un dossier en une archive, noms nettoyés et sans doublon', async (t) => {
    t.mock.method(console, 'log', () => {});
    folderMock(['Énoncé', 'cours', 'Cours', '../../secret'], (id) => plainFile(`contenu ${id} é`));
    const page = browser();
    await page.settle();
    await page.signIn('archive', 'bon');
    await page.go('documents');
    await page.folder('Réseaux').click();
    await page.button('Tout télécharger').click();
    await page.settle();

    assert.strictEqual(page.blobs.length, 1);
    const files = await unzip(page.blobs[0]);
    assert.deepStrictEqual(Object.values(files), [1, 2, 3, 4].map((id) => `contenu ${id} é`));
    assert.deepStrictEqual(Object.keys(files).slice(0, 3), ['Énoncé.txt', 'cours.txt', 'Cours (2).txt']);
    assert.ok(Object.keys(files).every((name) => !/[\\/]/.test(name)), 'aucun chemin dans un nom');
    assert.match(page.text(), /4 fichiers dans l'archive\./);
    assert.ok(page.button('Tout télécharger'), 'le bouton est de nouveau prêt');
});

test('documents : un fichier illisible est cité et n\'empêche pas l\'archive ; trois d\'affilée arrêtent les demandes', async (t) => {
    t.mock.method(console, 'log', () => {});
    t.mock.method(console, 'error', () => {});
    let broken = [2];
    const read = [];
    folderMock(['Un', 'Deux', 'Trois', 'Quatre', 'Cinq'], (id) => {
        read.push(id);
        return broken.includes(id) ? json(500, {}) : plainFile(`contenu ${id}`);
    });
    const page = browser();
    await page.settle();
    await page.signIn('troue', 'bon');
    await page.go('documents');
    await page.folder('Réseaux').click();
    await page.button('Tout télécharger').click();
    await page.settle();
    assert.deepStrictEqual(Object.keys(await unzip(page.blobs[0])), ['Un.txt', 'Trois.txt', 'Quatre.txt', 'Cinq.txt']);
    assert.match(page.text(), /4 fichiers dans l'archive\. À télécharger à part : Deux\./);

    broken = [1, 2, 3, 4, 5];
    read.length = 0;
    await page.button('Tout télécharger').click();
    await page.settle();
    assert.strictEqual(page.blobs.length, 1, 'aucune archive vide');
    assert.deepStrictEqual([...new Set(read)], [1, 2, 3]);
    assert.match(page.text(), /Aucun fichier n'a pu être lu/);
});

test('documents : serveur occupé, le fichier est redemandé après une attente', async (t) => {
    t.mock.method(console, 'log', () => {});
    folderMock(['Un', 'Deux'], (id) => plainFile(`contenu ${id}`));
    const page = browser();
    await page.settle();
    await page.signIn('occupe', 'bon');
    await page.go('documents');
    await page.folder('Réseaux').click();
    const waits = [];
    page.context.setTimeout = (fn, ms) => { waits.push(ms); if (ms < 60_000) setImmediate(fn); };
    page.failNext(429, '<html>', '/api/documents/42/2?name=Deux.txt');
    await page.button('Tout télécharger').click();
    await page.settle();
    assert.deepStrictEqual(await unzip(page.blobs[0]), { 'Un.txt': 'contenu 1', 'Deux.txt': 'contenu 2' });
    assert.deepStrictEqual(waits.filter((ms) => ms < 60_000), [5_000]);
});

test('documents : le téléchargement d\'un dossier continue ailleurs, s\'annule, et s\'arrête à la déconnexion', { timeout: 15_000 }, async (t) => {
    t.mock.method(console, 'log', () => {});
    const hang = (_, init) => new Promise((resolve, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)));
    folderMock(['Un', 'Deux', 'Trois'], (id, init) => (id === 1 ? plainFile('contenu 1') : hang(id, init)));
    const page = browser();
    await page.settle();
    await page.signIn('annuler', 'bon');
    await page.go('documents');
    await page.folder('Réseaux').click();
    page.button('Tout télécharger').click();
    await page.settle();
    assert.ok(page.button('Annuler (2 sur 3)'), page.text());

    await page.go('notes');
    await page.go('documents');
    assert.ok(page.button('Annuler (2 sur 3)'), 'le même bouton au retour');
    await page.button('Annuler (2 sur 3)').click();
    await page.settle();
    assert.deepStrictEqual(page.aborted, ['/api/documents/42/2?name=Deux.txt']);
    assert.match(page.text(), /Téléchargement annulé/);
    assert.strictEqual(page.blobs.length, 0);

    page.button('Tout télécharger').click();
    await page.settle();
    vm.runInContext('showLogin()', page.context);
    await page.settle();
    assert.strictEqual(page.aborted.length, 2);
    assert.strictEqual(page.blobs.length, 0);
    assert.strictEqual(vm.runInContext('bundle', page.context), null);
});

test('documents : le focus suit l\'ouverture d\'un dossier et le retour, l\'erreur d\'un téléchargement est amenée à l\'écran', async (t) => {
    t.mock.method(console, 'log', () => {});
    t.mock.method(console, 'error', () => {});
    mygesMock();
    const page = browser();
    await page.settle();
    await page.signIn('focus', 'bon');
    await page.go('documents');

    const folder = page.folder('Réseaux');
    await folder.click();
    assert.ok(page.root.all((e) => e.tag === 'h2' && e.focused && e.textContent.includes('Réseaux')).length, 'titre du dossier');

    page.failNext(502, '<html>');
    await page.root.all((e) => e.attrs['aria-label'] === 'Télécharger Cours 1')[0].click();
    await page.settle();
    assert.ok(page.root.all((e) => e.attrs.role === 'alert' && e.scrolled).length, 'erreur visible');

    await page.button('Tous les dossiers').click();
    assert.ok(folder.focused);
});

test('agenda : couleur et nom du campus sur chaque cours, légende avec l\'adresse, aujourd\'hui marqué', async (t) => {
    t.mock.method(console, 'log', () => {});
    const start = Date.now();
    const remote = { reservation_id: 3, name: 'Anglais', start_date: start + 2 * H, end_date: start + 3 * H, modality: 'Distanciel', rooms: [] };
    const elsewhere = { ...course(4, 1, 'Visite'), rooms: [{ name: 'B2', campus: 'REIMS' }] };
    mygesMock([['/agenda', () => json(200, { result: [{ ...course(1, 0, 'T1 - Réseaux'), start_date: start, end_date: start + H }, remote, elsewhere] })]]);
    const page = browser();
    await page.settle();
    await page.signIn('campus', 'bon');
    await page.go('agenda');

    const blocks = Object.fromEntries(page.root.all((e) => e.tag === 'button' && e.className.startsWith('event')).map((e) => [e.textContent.split(' ')[0], e]));
    assert.strictEqual(blocks['Réseaux'].className, 'event c-nation1');
    assert.match(blocks['Réseaux'].textContent, /Nation 1\s+· Salle 12/);
    assert.strictEqual(blocks['Anglais'].className, 'event c-distanciel remote');
    assert.match(blocks['Anglais'].textContent, /Distanciel$/);
    assert.strictEqual(blocks['Visite'].className, 'event c-autre');
    assert.match(blocks['Visite'].textContent, /Reims\s+· B2/);

    const legend = page.root.all((e) => e.className === 'campus-legend')[0];
    assert.strictEqual(legend.attrs['aria-label'], 'Campus de la semaine');
    assert.match(legend.textContent, /Nation 1 242 Rue du Faubourg Saint-Antoine, 75012 Paris/);
    assert.match(legend.textContent, /Distanciel En ligne/);
    assert.match(legend.textContent, /Reims/);
    const address = legend.all((e) => e.tag === 'a')[0];
    assert.strictEqual(address.attrs.href, 'https://www.google.com/maps/search/?api=1&query=242%20Rue%20du%20Faubourg%20Saint-Antoine%2C%2075012%20Paris');
    assert.strictEqual(address.attrs.rel, 'noopener');

    assert.strictEqual(page.root.all((e) => e.attrs['data-today'] === 'true').length, 1);
    assert.strictEqual(page.root.all((e) => e.attrs['aria-current'] === 'date').length, 1);
    assert.strictEqual(page.root.all((e) => e.tag === 'section' && e.scrolled).length, 0, 'plus de liste à faire défiler');
});

test('menu Plus : se referme au contact du contenu', async (t) => {
    t.mock.method(console, 'log', () => {});
    mygesMock();
    const page = browser();
    await page.settle();
    await page.signIn('menu', 'bon');
    const plus = page.button('Plus');
    await plus.click();
    assert.strictEqual(plus.getAttribute('aria-expanded'), 'true');
    await page.byId('contenu').click();
    assert.strictEqual(plus.getAttribute('aria-expanded'), 'false');
});

test('années passées : sélecteur partagé entre écrans, notes de l\'année choisie, retour à l\'année en cours', async (t) => {
    t.mock.method(console, 'log', () => {});
    const { getCurrentYear } = dist('utils/schoolYear.js');
    const current = Number(getCurrentYear());
    const past = current - 1;
    mygesMock([
        ['/me/years', () => json(200, { result: [past, current] })],
        [`/${past}/grades`, () => json(200, { result: [{ course: 'T1 - Ancienne matière', trimester_name: 'Semestre 1', average: 15, grades: [15] }] })],
    ]);
    const page = browser();
    await page.settle();
    await page.signIn('annees', 'bon');

    await page.go('notes');
    const select = page.byId('annee');
    assert.ok(select, 'sélecteur présent');
    assert.match(page.text(), new RegExp(`${current}-${current + 1} \\(en cours\\)`));
    assert.match(page.text(), new RegExp(`${past}-${current}`));
    assert.match(page.text(), /Réseaux/);

    await select.fire('change', { target: { value: String(past) } });
    await page.settle();
    assert.match(page.text(), /Ancienne matière/);
    assert.doesNotMatch(page.text(), /Réseaux/);

    await page.go('absences');
    assert.ok(page.requests.includes(`/api/absences?year=${past}`), page.requests.join(' '));
    assert.ok(page.root.all((e) => e.tag === 'option' && e.attrs.value === String(past))[0].selected, 'année choisie conservée');

    // Liste des années indisponible un instant : l'année choisie reste affichée, et dite.
    vm.runInContext('clearCache()', page.context);
    page.failNext(502, '<html>');
    await page.go('notes');
    assert.ok(page.requests.includes(`/api/notes?year=${past}`), page.requests.join(' '));
    assert.match(page.text(), new RegExp(`Année ${past}-${current}`));

    await page.go('absences');
    await page.byId('annee').fire('change', { target: { value: String(current) } });
    await page.settle();
    assert.ok(page.requests.includes('/api/absences'), 'retour à l\'année en cours, sans paramètre');
});

test('années : pas de sélecteur quand MyGES n\'en connaît qu\'une', async (t) => {
    t.mock.method(console, 'log', () => {});
    const { getCurrentYear } = dist('utils/schoolYear.js');
    mygesMock([['/me/years', () => json(200, { result: [Number(getCurrentYear())] })]]);
    const page = browser();
    await page.settle();
    await page.signIn('premiere.annee', 'bon');
    await page.go('notes');
    assert.strictEqual(page.byId('annee'), undefined);
    assert.match(page.text(), /Réseaux/);
});

test('annuaire : « Ma classe » et « Promotions » séparées, bascule entre les deux', async (t) => {
    t.mock.method(console, 'log', () => {});
    const { getCurrentYear } = dist('utils/schoolYear.js');
    const cur = Number(getCurrentYear());
    const past = cur - 1;
    mygesMock([
        ['/me/years', () => json(200, { result: [past, cur] })],
        [`/${cur}/classes`, () => json(200, { result: [{ puid: 30, promotion: 'M2 actuelle' }] })],
        [`/${past}/classes`, () => json(200, { result: [{ puid: 31, promotion: 'M1 ancienne' }] })],
        ['/classes/30/students', () => json(200, { result: [{ uid: 1, firstname: 'Actu', lastname: 'Elle' }] })],
        ['/classes/31/students', () => json(200, { result: [{ uid: 2, firstname: 'Anci', lastname: 'Enne' }] })],
    ]);
    const page = browser();
    await page.settle();
    await page.signIn('split', 'bon');

    await page.go('annuaire');
    assert.match(page.text(), /Ma classe \(1\)/);
    assert.match(page.text(), /Promotions \(1\)/);
    assert.match(page.text(), /Actu Elle/);
    assert.doesNotMatch(page.text(), /Anci Enne/); // rangée sous Promotions, pas encore affichée

    await page.root.all((e) => e.className === 'tab' && e.textContent.includes('Promotions'))[0].click();
    assert.match(page.text(), /Anci Enne/);
    assert.match(page.text(), /M1 ancienne/);
    assert.doesNotMatch(page.text(), /Actu Elle/);
});

test('annuaire : une seule année, pas d\'onglet Promotions', async (t) => {
    t.mock.method(console, 'log', () => {});
    const { getCurrentYear } = dist('utils/schoolYear.js');
    const cur = Number(getCurrentYear());
    mygesMock([
        ['/me/years', () => json(200, { result: [cur] })],
        [`/${cur}/classes`, () => json(200, { result: [{ puid: 30, promotion: 'M2 actuelle' }] })],
        ['/classes/30/students', () => json(200, { result: [{ uid: 1, firstname: 'Actu', lastname: 'Elle' }] })],
    ]);
    const page = browser();
    await page.settle();
    await page.signIn('seule', 'bon');

    await page.go('annuaire');
    assert.match(page.text(), /Ma classe \(1\)/);
    assert.doesNotMatch(page.text(), /Promotions \(/);
});

test('projets d\'une année passée : choix de l\'année, consultation seulement, étape sans date, lien vers les supports', async (t) => {
    t.mock.method(console, 'log', () => {});
    const { getCurrentYear } = dist('utils/schoolYear.js');
    const cur = Number(getCurrentYear());
    const past = cur - 1;
    const old = Date.now() - 200 * 86_400_000;
    mygesMock([
        ['/me/years', () => json(200, { result: [past, cur] })],
        [`/${past}/projects`, () => json(200, { result: [{
            project_id: 501, name: 'Projet passé', course_name: 'Web', rc_id: 77, project_type_group: 'Libre', project_max_student_group: 3,
            steps: [{ psp_id: 1, psp_limit_date: old, psp_type: 'Rendu' }, { psp_id: 2, psp_limit_date: null, psp_type: 'Soutenance' }],
            groups: [{ project_group_id: 61, group_name: 'Équipe libre', project_group_students: [{ u_id: 9 }] }],
        }] })],
        [`/${past}/practicals`, () => json(200, { result: [] })],
        [`/${past}/courses`, () => json(200, { result: [{ rc_id: 77, name: 'Ancien cours', has_documents: true, trimester: 'Semestre 2' }] })],
    ]);
    const page = browser();
    await page.settle();
    await page.signIn('projets.anciens', 'bon');

    await page.go('projets');
    await page.byId('annee').fire('change', { target: { value: String(past) } });
    await page.settle();
    assert.match(page.text(), /Projet passé/);
    assert.doesNotMatch(page.text(), /Projet Web/);

    await page.go('projet/501');
    assert.ok(page.requests.includes(`/api/projets/501?year=${past}`), page.requests.join(' '));
    assert.match(page.text(), new RegExp(`Projet de ${past}-${cur} : consultation seulement`));
    assert.match(page.text(), /Date non fixée/);
    assert.doesNotMatch(page.text(), /1970/);

    await page.button('Voir les supports de cours').click();
    page.windowListeners.hashchange();
    await page.settle();
    assert.ok(page.requests.includes(`/api/documents?year=${past}`), page.requests.join(' '));
    assert.ok(page.root.all((e) => e.tag === 'h2' && e.textContent.includes('Ancien cours')).length, 'dossier de la matière ouvert');

    await page.go('projet/501/equipes');
    assert.match(page.text(), /Équipe libre/);
    assert.strictEqual(page.button('Rejoindre'), undefined, 'aucune action sur une année passée');
});

test('échéances : l\'heure limite s\'affiche, une date seule (minuit UTC) reste sans heure', async (t) => {
    t.mock.method(console, 'log', () => {});
    const now = new Date();
    const day = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 4);
    const timed = day + 15 * H + 47 * 60_000; // 16:47 ou 17:47 à Paris
    const dateOnly = day + 2 * 86_400_000; // minuit UTC : 01:00 ou 02:00 à Paris
    const clock = (t) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' }).format(t);
    mygesMock([
        ['/projects', () => json(200, { result: [
            { project_id: 1, name: 'Avec heure', steps: [{ psp_id: 1, psp_limit_date: timed, psp_type: 'Rendu' }] },
            { project_id: 2, name: 'Sans heure', steps: [{ psp_id: 2, psp_limit_date: dateOnly, psp_type: 'Rendu' }] },
        ] })],
        ['/practicals', () => json(200, { result: [] })],
    ]);
    const page = browser();
    await page.settle();
    await page.signIn('heures', 'bon');
    await page.go('projets');
    assert.match(page.text(), new RegExp(`à ${clock(timed)}`));
    assert.doesNotMatch(page.text(), new RegExp(`à ${clock(dateOnly)}`));
});

test('mon profil : déconnecter mes autres appareils, après confirmation', async (t) => {
    t.mock.method(console, 'log', () => {});
    mygesMock();
    const page = browser();
    await page.settle();
    await page.signIn('appareils', 'bon');
    await page.go('profil');
    await page.button('Déconnecter mes autres appareils').click();
    const dialog = page.root.all((e) => e.tag === 'dialog')[0];
    assert.match(dialog.textContent, /Cet appareil reste connecté/);
    await dialog.all((e) => e.tag === 'button' && e.textContent === 'Déconnecter les autres')[0].click();
    await page.settle();
    assert.ok(page.requests.includes('/api/deconnexion-autres'), page.requests.join(' '));
    assert.match(page.text(), /Tes autres appareils sont déconnectés/);
    assert.ok(page.byId('contenu'), 'toujours connecté');
});

const memoryStorage = () => {
    const items = new Map();
    return { getItem: (k) => (items.has(k) ? items.get(k) : null), setItem: (k, v) => items.set(k, String(v)), removeItem: (k) => items.delete(k) };
};

test('année choisie : retrouvée au rechargement de l\'onglet, oubliée à la déconnexion', async (t) => {
    t.mock.method(console, 'log', () => {});
    const { getCurrentYear } = dist('utils/schoolYear.js');
    const cur = Number(getCurrentYear());
    const past = cur - 1;
    mygesMock([['/me/years', () => json(200, { result: [past, cur] })]]);
    const storage = memoryStorage();
    const page = browser({ storage });
    await page.settle();
    await page.signIn('onglet', 'bon');
    await page.go('notes');
    await page.byId('annee').fire('change', { target: { value: String(past) } });
    await page.settle();
    assert.strictEqual(storage.getItem('annee'), String(past));

    // Rechargement : même onglet, même cookie.
    const reloaded = browser({ storage, cookie: page.cookieValue() });
    await reloaded.settle();
    await reloaded.go('notes');
    assert.ok(reloaded.requests.includes(`/api/notes?year=${past}`), reloaded.requests.join(' '));

    await reloaded.button('Déconnexion').click();
    await reloaded.settle();
    assert.strictEqual(storage.getItem('annee'), null);
});
