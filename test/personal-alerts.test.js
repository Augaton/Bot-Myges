// Cycle complet des alertes en MP, avec MyGes simulé et un faux client Discord.
const test = require('node:test');
const assert = require('node:assert');
const { dist, mockFetch, json, redirect } = require('./helpers');

const store = dist('core/store.js');
const { encrypt } = dist('crypto.js');
const { runPersonalCheck } = dist('tasks/personalAlerts.js');

const H = 3_600_000;
const dms = [];
const client = { users: { fetch: async (id) => ({ send: async (payload) => dms.push({ id, payload }) }) } };
const titles = () => dms.flatMap((d) => d.payload.embeds.map((e) => e.data.title));
const login = () => redirect('x:/#access_token=t1&token_type=bearer&expires_in=86400');

function register(userId, prefs = {}) {
    const data = store.loadData();
    data.users[userId] = { user: encrypt('p.nom'), pass: encrypt('secret') };
    Object.assign(store.getUserAlerts(data, userId), { documents: false, events: false, ...prefs });
    store.saveData(data);
}

test('notes, rappel la veille et changement d\'agenda : premier passage silencieux, puis MP', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-01T10:00:00Z') });
    const now = Date.now();
    register('u1');

    const grades = [{ course: 'Anglais', trimester_name: 'Trimestre 1', grades: [15] }];
    const projects = [{ project_id: 7, name: 'Projet Web', course_name: 'Web', steps: [{ psp_id: 1, psp_limit_date: now + 20 * H, psp_type: 'Rendu' }] }];
    const lesson = (startIn) => [{ reservation_id: 9, name: 'Anglais', start_date: now + startIn * H, end_date: now + (startIn + 2) * H, rooms: [] }];

    const absences = [{ course_name: 'Anglais', date: now - 48 * H, justified: true }];

    // Passage 1 : connexion, notes et absences (mémorisées), projets et TP (rendu
    // dans 20 h → rappel « demain », avec l'identité pour l'état du dépôt), agenda (mémorisé).
    const years = () => json(200, { result: [2026] }); // l'année en cours selon MyGes, lue une fois
    mockFetch([
        login(), years(), json(200, { result: grades }), json(200, { result: absences }), json(200, { result: projects }),
        new Response(null, { status: 204 }), json(200, { result: { uid: 7 } }), json(200, { result: lesson(26) }),
    ]);
    await runPersonalCheck(client);
    assert.deepStrictEqual(titles(), ['📅 Rendu demain']);

    // Passage 2, une heure plus tard : une nouvelle note, et le cours a été déplacé.
    t.mock.timers.tick(61 * 60_000);
    mockFetch([ // la liste des années est encore en cache (3 h)
        json(200, { result: [{ ...grades[0], grades: [15, 17.5] }] }),
        json(200, { result: [...absences, { course_name: 'Réseaux', date: now - 2 * H, justified: false }] }),
        json(200, { result: projects }),
        json(200, { result: [{ project_id: 8, name: 'TP Linux', steps: [{ psp_id: 2, psp_limit_date: now + 22 * H, psp_type: 'Rendu' }] }] }),
        json(200, { result: lesson(50) }),
    ]);
    await runPersonalCheck(client);
    assert.deepStrictEqual(titles(), [
        '📅 Rendu demain', '📝 Nouvelle note !', '🚫 Nouvelle absence', '📅 Rendu demain', '🗓️ Changement dans ton agenda',
    ]);
    assert.match(dms[1].payload.embeds[0].data.fields[0].value, /Note : \*\*17,5\*\*\/20/);
    assert.match(dms[2].payload.embeds[0].data.description, /Réseaux.*non justifiée/);
    assert.doesNotMatch(dms[2].payload.embeds[0].data.description, /Anglais/); // déjà connue
    assert.match(dms[3].payload.embeds[0].data.description, /TP Linux/);
    assert.match(dms[4].payload.embeds[0].data.fields[0].name, /Cours déplacé · Anglais/);

    // Ni les notes, ni les absences, ni l'agenda ne sont enregistrés en clair.
    assert.ok(!/Anglais|Réseaux/.test(JSON.stringify(store.loadData().alerts)));
});

test('alertes désactivées : aucun appel à MyGes, aucun MP', async (t) => {
    // Une demi-heure après le passage précédent : u1 n'a encore rien à relire.
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-01T11:30:00Z') });
    register('u2', { grades: false, absences: false, reminders: false, agenda: false, digest: false });
    const before = dms.length;
    const calls = mockFetch([]);
    await runPersonalCheck(client);
    assert.strictEqual(calls.length, 0);
    assert.strictEqual(dms.length, before);
});

test('programme du matin : à partir de 7 h, une seule fois par jour, cours du jour uniquement', async (t) => {
    // 6 h 50 à Paris (UTC+2 en octobre).
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-02T04:50:00Z') });
    register('u1', { grades: false, absences: false, reminders: false, agenda: false });
    register('u3', { grades: false, absences: false, reminders: false, agenda: false, digest: true });

    let calls = mockFetch([]);
    await runPersonalCheck(client);
    assert.strictEqual(calls.length, 0); // trop tôt

    t.mock.timers.tick(40 * 60_000); // 7 h 30
    const today = Date.parse('2026-10-02T08:00:00Z');
    const before = dms.length;
    mockFetch([login(), json(200, { result: [
        { reservation_id: 1, name: 'T1 - Anglais', start_date: today, end_date: today + 2 * H, rooms: [{ name: 'Salle 12', campus: 'NATION1' }] },
        { reservation_id: 2, name: 'Maths', start_date: today + 24 * H, end_date: today + 26 * H, rooms: [] },
    ] })]);
    await runPersonalCheck(client);
    assert.deepStrictEqual(dms.slice(before).map((d) => [d.id, d.payload.embeds[0].data.title]), [['u3', '☀️ Ton programme du jour']]);
    const digest = dms.at(-1).payload.embeds[0].data.description;
    assert.match(digest, /Anglais\n📍 Salle 12 \(Nation 1\)/);
    assert.doesNotMatch(digest, /Maths/); // demain : pas au programme

    t.mock.timers.tick(15 * 60_000);
    calls = mockFetch([]);
    await runPersonalCheck(client);
    assert.strictEqual(calls.length, 0); // déjà envoyé aujourd'hui
});

test('agenda : un cours qui commence ne fait pas réécrire (ni rechiffrer) la lecture mémorisée', async (t) => {
    // 8 h à Paris ; tous les autres comptes de ce fichier sont mis en sommeil.
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T06:00:00Z') });
    const now = Date.now();
    for (const id of ['u1', 'u2', 'u3']) register(id, { grades: false, absences: false, reminders: false, agenda: false, digest: false });
    register('u4', { grades: false, absences: false, reminders: false, agenda: true, digest: false });
    const week = [
        { reservation_id: 1, name: 'Anglais', start_date: now + 0.5 * H, end_date: now + 2 * H, rooms: [] },
        { reservation_id: 2, name: 'Réseaux', start_date: now + 26 * H, end_date: now + 28 * H, rooms: [] },
    ];
    mockFetch([login(), json(200, { result: week })]);
    await runPersonalCheck(client);
    const stored = store.loadData().alerts.u4.agendaSnapshot;
    assert.ok(stored);

    t.mock.timers.tick(61 * 60_000); // le cours d'anglais a commencé, rien d'autre ne change
    mockFetch([json(200, { result: week })]);
    await runPersonalCheck(client);
    assert.strictEqual(store.loadData().alerts.u4.agendaSnapshot, stored);
});

test('reconnexion à un autre compte pendant une lecture : rien de l\'ancien compte n\'est mémorisé', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-04T10:00:00Z') });
    register('u4', { grades: false, absences: false, reminders: false, agenda: false, digest: false });
    register('u5', { grades: true, absences: false, reminders: false, agenda: false, digest: false });
    const responses = [login()];
    globalThis.fetch = async () => {
        const next = responses.shift();
        if (next) return next;
        // Pendant la lecture des notes, u5 refait /login avec un autre compte.
        const data = store.loadData();
        data.users.u5 = { user: encrypt('autre.compte'), pass: encrypt('secret') };
        store.resetAlertHistory(data.alerts.u5);
        return json(200, { result: [{ course: 'Anglais', trimester_name: 'T1', grades: [12] }] });
    };
    await runPersonalCheck(client);
    assert.strictEqual(store.loadData().alerts.u5.knownGrades, undefined);
});

test('MP non remis : une panne de Discord fait réessayer, des MP fermés espacent les lectures', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-05T10:00:00Z') });
    t.mock.method(console, 'log', () => {});
    t.mock.method(console, 'error', () => {});
    for (const id of ['u1', 'u2', 'u3', 'u4', 'u5']) register(id, { grades: false, absences: false, reminders: false, agenda: false, digest: false });
    register('u6', { grades: true, absences: false, reminders: false, agenda: false, digest: false });

    let grades = [12];
    let calls = [];
    globalThis.fetch = async (url) => {
        const u = String(url);
        calls.push(u);
        if (u.includes('oauth')) return login();
        if (u.includes('/me/years')) return json(200, { result: [2026] });
        if (u.includes('/grades')) return json(200, { result: [{ course: 'Anglais', trimester_name: 'T1', grades }] });
        throw new Error(`fetch inattendu : ${u}`);
    };
    let failure = null;
    const sent = [];
    const flaky = { users: { fetch: async () => ({ send: async (payload) => {
        if (failure) throw failure;
        sent.push(payload);
    } }) } };
    const known = () => store.loadData().alerts.u6.knownGrades.length;
    const pass = async () => {
        t.mock.timers.tick(61 * 60_000);
        calls = [];
        await runPersonalCheck(flaky);
    };

    await runPersonalCheck(flaky); // premier relevé : mémorisé sans MP
    assert.strictEqual(known(), 1);

    // Discord en panne au moment d'annoncer la note : elle n'est pas perdue.
    grades = [12, 15];
    failure = new Error('ECONNRESET');
    await pass();
    assert.strictEqual(sent.length, 0);
    assert.strictEqual(known(), 1);

    failure = null;
    await pass();
    assert.strictEqual(sent.length, 1);
    assert.match(sent[0].embeds[0].data.fields[0].value, /Note : \*\*15\*\*\/20/);
    // Un bouton sous le MP ouvre /notes, routé comme ceux du tableau de bord.
    assert.deepStrictEqual(sent[0].components[0].toJSON().components.map((b) => b.custom_id), ['hub:notes']);
    assert.strictEqual(known(), 2);

    // MP fermés : la note est abandonnée (réessayer n'y changerait rien)...
    grades = [12, 15, 9];
    failure = Object.assign(new Error('Cannot send messages to this user'), { code: 50007 });
    await pass();
    assert.strictEqual(known(), 3);
    assert.strictEqual(store.loadData().alerts.u6.dmClosed, true);

    // ... et MyGes n'est plus relu qu'une fois par jour.
    await pass();
    assert.ok(!calls.some((u) => u.includes('/grades')));
    t.mock.timers.tick(24 * H);
    failure = null;
    grades = [12, 15, 9, 18];
    await pass();
    assert.ok(calls.some((u) => u.includes('/grades')));
    // Le MP est passé : les MP sont rouverts, retour à une lecture par heure.
    assert.strictEqual(sent.length, 2);
    assert.strictEqual(store.loadData().alerts.u6.dmClosed, undefined);
});

test('MP non remis : fermé, panne passagère ou refus durable', async (t) => {
    t.mock.method(console, 'log', () => {});
    t.mock.method(console, 'error', () => {});
    const { sendDM } = dist('utils/dm.js');
    const err = (fields) => Object.assign(new Error('refus'), fields);
    const sendFails = (e) => ({ users: { fetch: async () => ({ send: async () => { throw e; } }) } });
    const result = (e) => sendDM(sendFails(e), 'u', {});

    assert.strictEqual(await result(err({ code: 50007, status: 403 })), 'closed'); // MP fermés
    const gone = { users: { fetch: async () => { throw err({ code: 10013, status: 404 }); } } };
    assert.strictEqual(await sendDM(gone, 'u', {}), 'closed'); // compte supprimé
    assert.strictEqual(await result(err({ code: 50035, status: 400 })), 'failed'); // retenter échouerait encore
    assert.strictEqual(await result(err({ status: 503 })), 'transient');
    assert.strictEqual(await result(err({ status: 429 })), 'transient');
    assert.strictEqual(await result(new Error('ECONNRESET')), 'transient');
});

test('supports de cours : une lecture par jour après 18 h, premier passage silencieux, puis un MP par dépôt', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-06T15:30:00Z') }); // 17 h 30 à Paris
    t.mock.method(console, 'log', () => {});
    t.mock.method(console, 'error', () => {});
    const off = { grades: false, absences: false, reminders: false, agenda: false, digest: false };
    for (const id of ['u1', 'u2', 'u3', 'u4', 'u5', 'u6']) register(id, off);
    register('u7', { ...off, documents: true });

    const file = (id, label) => ({ oc_id: id, label, extension: 'pdf' });
    const files = { 42: [file(1, 'Cours 1')], 43: [] };
    let broken = null; // matière dont la lecture échoue, et comment
    let reads = [];
    globalThis.fetch = async (url) => {
        const u = String(url);
        if (u.includes('oauth')) return login();
        if (u.includes('/me/years')) return json(200, { result: [2026] });
        reads.push(u);
        if (u.includes('/courses')) return json(200, { result: [{ rc_id: 42, name: 'T1 - Réseaux', has_documents: true }, { rc_id: 43, name: 'T1 - Droit' }, { rc_id: 44, name: 'T1 - Vide', has_documents: false }] });
        const course = u.match(/\/me\/(\d+)\/files$/)?.[1];
        if (!course) throw new Error(`fetch inattendu : ${u}`);
        return broken?.course === course ? json(broken.status, {}) : json(200, { result: files[course] });
    };
    let failure = null;
    const sent = [];
    const mail = { users: { fetch: async () => ({ send: async (payload) => {
        if (failure) throw failure;
        sent.push(payload);
    } }) } };
    const at = async (iso) => { t.mock.timers.setTime(Date.parse(iso)); reads = []; await runPersonalCheck(mail); };

    await runPersonalCheck(mail);
    assert.strictEqual(reads.length, 0, 'rien avant 18 h');

    await at('2026-10-06T16:05:00Z');
    assert.strictEqual(reads.length, 3, 'les matières, puis chacune de celles qui ont des documents');
    assert.strictEqual(sent.length, 0, 'premier passage silencieux');
    assert.doesNotMatch(JSON.stringify(store.loadData().alerts.u7), /"42"|Cours/, 'rien en clair');

    await at('2026-10-06T19:00:00Z');
    assert.strictEqual(reads.length, 0, 'une seule lecture par jour');

    // Lendemain : une matière refusée ne cache pas les autres.
    files[42].push(file(2, 'TP *noté*'));
    broken = { course: '43', status: 403 };
    await at('2026-10-07T16:05:00Z');
    assert.strictEqual(sent.length, 1);
    assert.strictEqual(sent[0].embeds[0].data.title, '📚 Nouveau support de cours');
    assert.strictEqual(sent[0].embeds[0].data.description, '**Réseaux**\n• TP \\*noté\\*');

    // Discord en panne : le MP repart au passage suivant, le même soir.
    broken = null;
    files[43].push(...Array.from({ length: 17 }, (_, i) => file(10 + i, `Fiche ${i + 1}`)));
    failure = new Error('ECONNRESET');
    await at('2026-10-08T16:05:00Z');
    assert.strictEqual(sent.length, 1);
    failure = null;
    await at('2026-10-08T16:20:00Z');
    assert.strictEqual(sent.length, 2);
    assert.strictEqual(sent[1].embeds[0].data.title, '📚 17 nouveaux supports de cours');
    assert.match(sent[1].embeds[0].data.description, /Fiche 15\n\n… et 2 autres\.$/);

    // Refus passager d'une matière : lecture reprise, sans mémoriser une liste incomplète.
    files[42].push(file(3, 'Cours 2'));
    broken = { course: '43', status: 400 };
    await at('2026-10-09T16:05:00Z');
    assert.strictEqual(sent.length, 2);
    broken = null;
    await at('2026-10-09T16:20:00Z');
    assert.strictEqual(sent.length, 3);
    assert.match(sent[2].embeds[0].data.description, /^\*\*Réseaux\*\*\n• Cours 2$/);
});

const OFF = { grades: false, absences: false, reminders: false, agenda: false, digest: false };

/** Un seul compte actif, un faux Discord qu'on peut mettre en panne, et une horloge à avancer. */
function solo(t, userId, prefs, now) {
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse(now) });
    t.mock.method(console, 'log', () => {});
    t.mock.method(console, 'error', () => {});
    for (const id of Object.keys(store.loadData().users)) register(id, OFF);
    register(userId, { ...OFF, ...prefs });
    const box = { sent: [], failure: null };
    const mail = { users: { fetch: async () => ({ send: async (payload) => {
        if (box.failure) throw box.failure;
        box.sent.push(payload);
    } }) } };
    box.at = async (iso) => { t.mock.timers.setTime(Date.parse(iso)); await runPersonalCheck(mail); };
    box.embed = (i, j = 0) => box.sent[i].embeds[j].data;
    return box;
}

test('sans groupe : un MP une semaine avant le rendu, en journée, à qui peut encore choisir', async (t) => {
    const box = solo(t, 'g1', { reminders: true }, '2026-11-02T12:00:00Z');
    const due = Date.parse('2026-11-10T22:59:00Z'); // mardi 10, 23 h 59 à Paris
    const project = (id, name, group, members = [], at = due) => ({
        project_id: id, name, course_name: 'Web', project_type_group: group,
        steps: [{ psp_id: 9, psp_limit_date: at + 480 * H, psp_type: 'Soutenance' }, { psp_id: 1, psp_limit_date: at, psp_type: 'Rendu' }],
        groups: [{ project_group_id: id * 10, project_group_students: [{ u_id: 4 }, ...members] }],
    });
    const me = { u_id: 7 };
    let projects = [
        project(1, 'Site *vitrine*', 'Libre'), project(2, 'Déjà en équipe', 'Libre', [me]),
        project(3, 'Groupes imposés', 'Imposé'), project(4, 'Lointain', 'Libre', [], due + 240 * H),
    ];
    let accounts = 0;
    let account = () => json(200, { result: { uid: 7 } });
    globalThis.fetch = async (url) => {
        const u = String(url);
        if (u.includes('oauth')) return login();
        if (u.includes('/me/years')) return json(200, { result: [2026] });
        if (u.includes('/projects')) return json(200, { result: projects });
        if (u.includes('/practicals') || u.includes('/agenda')) return new Response(null, { status: 204 });
        if (u.endsWith('/me')) { accounts++; return account(); }
        throw new Error(`fetch inattendu : ${u}`);
    };

    await box.at('2026-11-03T12:00:00Z');
    assert.strictEqual(accounts, 0, 'plus d\'une semaine avant : son identité n\'est même pas lue');
    await box.at('2026-11-03T23:05:00Z');
    assert.strictEqual(box.sent.length, 0, 'minuit passé de cinq minutes : on attend le matin');

    // MyGES ne dit pas qui il est, ou Discord est en panne : rien n'est tenu pour envoyé.
    account = () => json(403, {});
    await box.at('2026-11-04T08:05:00Z');
    assert.strictEqual(box.sent.length, 0);
    account = () => json(200, { result: { uid: 7 } });
    box.failure = new Error('ECONNRESET');
    await box.at('2026-11-04T09:10:00Z');
    box.failure = null;
    await box.at('2026-11-04T10:15:00Z');
    assert.strictEqual(box.sent.length, 1);
    assert.strictEqual(box.embed(0).title, '👥 Tu n\'as pas encore de groupe');
    assert.match(box.embed(0).description, /^\*\*Site \\\*vitrine\\\*\*\*\n📚 Web\n🗓️ Rendu : <t:/);
    assert.doesNotMatch(box.embed(0).description, /Déjà en équipe|imposés|Lointain/);

    await box.at('2026-11-05T10:15:00Z');
    assert.strictEqual(box.sent.length, 1, 'une seule fois par rendu');
    assert.doesNotMatch(JSON.stringify(store.loadData().alerts.g1), /vitrine|groupe"/, 'rien en clair');

    // Les rappels de rendus suivent leur cours, groupe ou pas.
    projects = projects.slice(0, 1);
    await box.at('2026-11-10T08:00:00Z');
    assert.strictEqual(box.embed(1).title, '📅 Rendu demain');
    assert.strictEqual(box.sent.length, 2);
});

test('rappel de rendu : dit si le groupe a déjà déposé un fichier, et se tait quand il ne peut pas le savoir', async (t) => {
    const box = solo(t, 'd1', { reminders: true }, '2026-11-23T08:00:00Z');
    const due = Date.parse('2026-11-25T10:00:00Z');
    const file = (group, id) => ({ pgr_id: group, psf_id: id, psf_name: 'rapport' });
    const project = (id, files, groups = [{ project_group_id: 5, project_group_students: [{ u_id: 7 }] }, { project_group_id: 6, project_group_students: [{ u_id: 8 }] }]) => ({
        project_id: id, name: `Projet ${id}`, groups, steps: [{ psp_id: id, psp_limit_date: due, psp_type: 'Rendu', files }],
    });
    // Le dépôt d'un autre groupe ne compte pas : MyGES envoie ceux de tout le monde.
    const projects = [project(1, [file(6, 1)]), project(2, [file(5, 2), file(6, 3), file(5, 4)]), project(3, [], [])];
    let accounts = 0;
    let account = () => json(200, { result: { uid: 7 } });
    globalThis.fetch = async (url) => {
        const u = String(url);
        if (u.includes('oauth')) return login();
        if (u.includes('/me/years')) return json(200, { result: [2026] });
        if (u.includes('/projects')) return json(200, { result: projects });
        if (u.includes('/practicals') || u.includes('/agenda')) return new Response(null, { status: 204 });
        if (u.endsWith('/me')) { accounts++; return account(); }
        throw new Error(`fetch inattendu : ${u}`);
    };
    const deposit = (i) => box.sent.at(-1).embeds[i].data.fields.find((f) => f.name.includes('Dépôt'))?.value;

    await box.at('2026-11-23T10:00:00Z');
    assert.strictEqual(accounts, 0, 'rendu encore loin : son identité n\'est pas lue');

    // Identité refusée : le rappel de la veille part quand même, sans parler du dépôt.
    account = () => json(403, {});
    await box.at('2026-11-24T10:05:00Z');
    assert.strictEqual(box.sent.length, 1);
    assert.strictEqual(deposit(0), undefined);

    account = () => json(200, { result: { uid: 7 } });
    await box.at('2026-11-25T07:30:00Z');
    await box.at('2026-11-25T08:05:00Z'); // calculé sur la lecture de 7 h 30
    assert.strictEqual(box.sent.length, 2);
    assert.match(deposit(0), /^Aucun fichier de ton groupe sur MyGES \(vu <t:\d+:R>\)\. C'est normal si/);
    assert.match(deposit(1), /^✅ 2 fichiers de ton groupe sur MyGES/);
    assert.strictEqual(deposit(2), undefined, 'sans groupe, rien à dire du dépôt');
});

test('examens : un seul MP une semaine avant la session, puis un la veille de chacun', async (t) => {
    const box = solo(t, 'x1', { reminders: true }, '2026-12-01T12:00:00Z');
    const course = (id, name, start, extra = {}) => ({
        reservation_id: id, name, type: 'Examen', start_date: Date.parse(start), end_date: Date.parse(start) + 2 * H,
        rooms: [{ name: 'A12', campus: 'NATION1' }], ...extra,
    });
    let courses = [
        course(1, 'Droit *civil*', '2026-12-14T08:00:00Z'), course(2, 'Réseaux', '2026-12-16T08:00:00Z'),
        course(3, 'Anglais', '2026-12-14T13:00:00Z', { type: 'Cours' }), course(4, 'Lointain', '2027-01-20T08:00:00Z'),
    ];
    const reads = [];
    globalThis.fetch = async (url) => {
        const u = String(url);
        if (u.includes('oauth')) return login();
        if (u.includes('/me/years')) return json(200, { result: [2026] });
        if (u.includes('/projects') || u.includes('/practicals')) return new Response(null, { status: 204 });
        if (!u.includes('/agenda')) throw new Error(`fetch inattendu : ${u}`);
        reads.push(u);
        const [start, end] = ['start', 'end'].map((k) => Number(new URL(u).searchParams.get(k)));
        return json(200, { result: courses.filter((c) => c.start_date >= start && c.start_date <= end) });
    };

    await box.at('2026-12-06T12:00:00Z');
    assert.strictEqual(reads.length, 1, 'l\'agenda est lu pour les examens même quand son alerte est coupée');
    await box.at('2026-12-06T23:05:00Z');
    assert.strictEqual(box.sent.length, 0, 'plus d\'une semaine avant, puis en pleine nuit : rien');

    box.failure = new Error('ECONNRESET');
    await box.at('2026-12-07T08:05:00Z');
    box.failure = null;
    await box.at('2026-12-07T09:10:00Z');
    assert.strictEqual(box.sent.length, 1, 'panne de Discord : reparti à la lecture suivante');
    assert.strictEqual(box.embed(0).title, '🎓 2 examens à venir');
    assert.match(box.embed(0).description, /^\*\*Droit \\\*civil\\\*\*\*\n🗓️ <t:\d+:F> – <t:\d+:t> \(<t:\d+:R>\)\n📍 A12 \(.+\)\n\n\*\*Réseaux\*\*/);
    assert.doesNotMatch(box.embed(0).description, /Anglais|Lointain/);
    assert.doesNotMatch(JSON.stringify(store.loadData().alerts.x1), /civil|examen\|/, 'rien en clair');

    for (const day of ['08', '09', '12']) await box.at(`2026-12-${day}T10:00:00Z`);
    assert.strictEqual(box.sent.length, 1, 'une seule annonce pour toute la session');

    // La veille du premier, un troisième vient d'être ajouté pour le jour même.
    courses.push(course(5, 'Rattrapage', '2026-12-13T15:00:00Z'));
    await box.at('2026-12-13T10:00:00Z');
    assert.strictEqual(box.sent.length, 2);
    assert.strictEqual(box.embed(1).title, '🎓 2 examens d\'ici demain');
    assert.match(box.embed(1).description, /^\*\*Rattrapage[^]*\*\*Droit/);
    await box.at('2026-12-13T14:00:00Z');
    await box.at('2026-12-15T10:00:00Z');
    assert.deepStrictEqual(box.sent.map((p) => p.embeds.map((e) => e.data.title)).slice(2), [['🎓 Examen demain']]);

    // Rappels coupés : l'agenda n'est plus lu.
    register('x1', OFF);
    const before = reads.length;
    await box.at('2026-12-15T14:00:00Z');
    assert.strictEqual(reads.length, before);
});

test('événements : premier passage silencieux, annonce le soir, puis rappel avant la fin des inscriptions', async (t) => {
    const box = solo(t, 'e1', { events: true }, '2026-11-16T12:00:00Z');
    const event = (id, title, at, extra = {}) => ({ event_id: id, event_title: title, event_date: Date.parse(at), location: 'Nation 1', ...extra });
    const until = (iso) => ({ end_subscription_date: Date.parse(iso) });
    const list = [event(1, 'Ancien forum', '2026-12-10T17:00:00Z', until('2026-11-20T12:00:00Z'))];
    let reads = 0;
    globalThis.fetch = async (url) => {
        const u = String(url);
        if (u.includes('oauth')) return login();
        if (u.includes('/me/news')) return new Response(null, { status: 204 });
        if (!u.endsWith('/me/events')) throw new Error(`fetch inattendu : ${u}`);
        reads++;
        return json(200, { result: list });
    };

    await box.at('2026-11-16T16:30:00Z');
    assert.strictEqual(reads, 0, 'rien avant 18 h');
    await box.at('2026-11-16T17:05:00Z');
    await box.at('2026-11-16T20:00:00Z');
    assert.strictEqual(reads, 1, 'une lecture par jour');
    assert.strictEqual(box.sent.length, 0, 'événements déjà en ligne : mémorisés sans MP');

    // Publiés le lendemain. Le troisième, où il est déjà inscrit, n'a rien à lui apprendre.
    list.push(
        event(2, 'Hackathon *cyber*', '2026-12-05T08:00:00Z', until('2026-11-18T22:59:00Z')),
        event(3, 'Déjà inscrit', '2026-12-06T08:00:00Z', { is_participant_subscribed: true, ...until('2026-11-18T12:00:00Z') }),
        event(4, 'Passé', '2026-11-01T08:00:00Z'),
        { event_title: 'Sans identifiant', event_date: Date.parse('2026-12-07T08:00:00Z') },
    );
    box.failure = new Error('ECONNRESET');
    await box.at('2026-11-17T17:05:00Z');
    box.failure = null;
    await box.at('2026-11-17T17:20:00Z');
    assert.strictEqual(box.sent.length, 1, 'panne de Discord : reparti au passage suivant');
    assert.strictEqual(box.sent[0].embeds.length, 1, 'publié et bientôt clos : une seule annonce, qui donne la date limite');
    assert.strictEqual(box.embed(0).title, '🎉 2 nouveaux événements');
    assert.match(box.embed(0).description, /Hackathon \\\*cyber\\\*.*\n🗓️ .*\n📍 Nation 1\n✍️ Inscription sur MyGES jusqu'au/);
    assert.match(box.embed(0).description, /Sans identifiant/);
    assert.doesNotMatch(box.embed(0).description, /Ancien forum|Déjà inscrit|Passé/);

    // Fin des inscriptions dans moins de deux jours : un rappel, une fois.
    await box.at('2026-11-18T17:05:00Z');
    await box.at('2026-11-19T17:05:00Z');
    assert.strictEqual(box.sent.length, 2);
    assert.strictEqual(box.embed(1).title, '⏳ Inscriptions bientôt closes');
    assert.match(box.embed(1).description, /Ancien forum/);
    assert.doesNotMatch(box.embed(1).description, /Hackathon/);
    assert.doesNotMatch(JSON.stringify(store.loadData().alerts.e1), /forum|Hackathon/i, 'rien en clair');
});

test('actualités : premier passage silencieux, annonce le soir, une ancienne qui remonte n\'est pas nouvelle', async (t) => {
    const box = solo(t, 'n1', { events: true }, '2026-11-16T12:00:00Z');
    const item = (id, title, day, extra = {}) => ({ ne_id: id, title, html: `<p>Texte de ${title}</p>`, date: Date.parse(`${day}T09:00:00Z`), ...extra });
    let list = [];
    let reads = 0;
    globalThis.fetch = async (url) => {
        const u = String(url);
        if (u.includes('oauth')) return login();
        if (u.includes('/me/events')) return new Response(null, { status: 204 });
        if (!u.includes('/me/news')) throw new Error(`fetch inattendu : ${u}`);
        reads++;
        return json(200, { result: { content: list } });
    };

    await box.at('2026-11-16T16:30:00Z');
    assert.strictEqual(reads, 0, 'rien avant 18 h');
    // Liste vide : rien n'est mémorisé, sinon les anciennes seraient annoncées demain.
    await box.at('2026-11-16T17:05:00Z');
    list = [item(2, 'Rentrée', '2026-11-10'), item(1, 'Bourses', '2026-11-02')];
    await box.at('2026-11-17T17:05:00Z');
    await box.at('2026-11-17T20:00:00Z');
    assert.strictEqual(reads, 2, 'une lecture par jour');
    assert.strictEqual(box.sent.length, 0, 'déjà en ligne : mémorisées sans MP');

    // Une nouvelle, une sans identifiant ni date, et une vieille remontée après le retrait d'une autre.
    list = [item(3, 'Portes *ouvertes*', '2026-11-18'), { title: 'Sans rien', content: 'Autre champ' }, item(1, 'Bourses', '2026-11-02'), item(0, 'Très ancienne', '2026-09-02')];
    box.failure = new Error('ECONNRESET');
    await box.at('2026-11-18T17:05:00Z');
    box.failure = null;
    await box.at('2026-11-18T17:20:00Z');
    assert.strictEqual(box.sent.length, 1, 'panne de Discord : reparti au passage suivant');
    assert.strictEqual(box.embed(0).title, '📰 2 actualités de l\'école');
    assert.match(box.embed(0).description, /^\*\*Portes \\\*ouvertes\\\*\*\*\nTexte de Portes \\\*ouvertes\\\*\n\n\*\*Sans rien\*\*\nAutre champ$/);

    // Retirée puis remise en ligne : elle reste connue.
    list = [item(2, 'Rentrée', '2026-11-18')];
    await box.at('2026-11-19T17:05:00Z');
    assert.strictEqual(box.sent.length, 1);
    assert.doesNotMatch(JSON.stringify(store.loadData().alerts.n1), /Rentrée|Portes|Bourses/, 'rien en clair');
});

test('note : le MP donne la moyenne de la matière et la moyenne générale, sans demande de plus', async (t) => {
    const box = solo(t, 'm1', { grades: true }, '2026-11-16T12:00:00Z');
    const subject = (course, grades, fields = {}) => ({ course, trimester_name: 'Semestre 1', ects: 2, grades, ...fields });
    let list = [subject('T1 - Anglais', [15], { ccaverage: 15 }), subject('Réseaux', [], { ects: 6 }), { ...subject('Ancien', [], { average: 2 }), trimester_name: 'Semestre 0' }];
    let reads = 0;
    globalThis.fetch = async (url) => {
        const u = String(url);
        if (u.includes('oauth')) return login();
        if (u.includes('/me/years')) return json(200, { result: [2026] });
        if (!u.endsWith('/grades')) throw new Error(`fetch inattendu : ${u}`);
        reads++;
        return json(200, { result: list });
    };
    const fields = (i) => Object.fromEntries(box.embed(i).fields.map((f) => [f.name.replace(/^\P{L}+| · .*$/gu, ''), f.value]));
    await box.at('2026-11-16T12:00:00Z');
    assert.strictEqual(box.sent.length, 0);

    // Deux notes en contrôle continu : tout est provisoire. Réseaux, une seule note : sa moyenne la répéterait.
    list = [subject('T1 - Anglais', [15, 10], { ccaverage: 12.5 }), subject('Réseaux', [18], { ects: 6, ccaverage: 18 }), list[2]];
    await box.at('2026-11-16T13:05:00Z');
    assert.strictEqual(reads, 2);
    assert.match(fields(0).Anglais, /10\*\*\/20\nMoyenne provisoire de la matière : \*\*12,5\*\*\/20 \(contrôle continu\)$/);
    assert.doesNotMatch(fields(0)['Réseaux'], /Moyenne/);
    // (12,5 × 2 + 18 × 6) / 8 = 16,63 : l'autre semestre n'y entre pas.
    assert.match(box.embed(0).description, /^📊 Moyenne générale · Semestre 1 : \*\*16,63?\*\*\/20 \(provisoire\)$/);

    // La moyenne définitive tombe : elle est déjà la nouvelle, pas la peine de la redire.
    list = [subject('T1 - Anglais', [15, 10], { ccaverage: 12.5, average: 13 }), list[1], list[2]];
    await box.at('2026-11-16T14:10:00Z');
    assert.strictEqual(fields(1).Anglais, '• Moyenne de la matière : **13**/20');
});

test('silence la nuit : en option, rien n\'est lu de 22 h à 7 h, sauf les rappels de rendus', async (t) => {
    assert.strictEqual(store.getUserAlerts({ alerts: {} }, 'neuf').quiet, false, 'désactivé par défaut');
    const box = solo(t, 'q1', { grades: true, agenda: true, reminders: true, quiet: true }, '2026-11-16T12:00:00Z');
    let grades = [{ course: 'Anglais', trimester_name: 'S1', grades: [15] }];
    const due = Date.parse('2026-11-17T04:00:00Z'); // 5 h du matin à Paris
    const asked = [];
    globalThis.fetch = async (url) => {
        const u = String(url);
        asked.push(u);
        if (u.includes('oauth')) return login();
        if (u.includes('/me/years')) return json(200, { result: [2026] });
        if (u.endsWith('/grades')) return json(200, { result: grades });
        if (u.endsWith('/projects')) return json(200, { result: [{ project_id: 1, name: 'Site', course_name: 'Web', steps: [{ psp_id: 1, psp_limit_date: due, psp_type: 'Rendu' }] }] });
        if (u.endsWith('/me')) return json(200, { result: { uid: 7 } });
        return new Response(null, { status: 204 });
    };
    const titles = () => box.sent.map((p) => p.embeds[0].data.title);

    await box.at('2026-11-16T20:00:00Z'); // 21 h : tout est lu, la nuit n'a pas commencé
    assert.deepStrictEqual(titles(), ['📅 Rendu demain']);
    grades = [{ ...grades[0], grades: [15, 17] }];
    asked.length = 0;
    await box.at('2026-11-16T21:30:00Z');
    await box.at('2026-11-17T02:15:00Z'); // 3 h 15 : moins de deux heures avant le rendu
    assert.ok(!asked.some((u) => /grades|agenda/.test(u)), asked.join(' '));
    assert.strictEqual(box.sent.length, 2, 'le rappel part, la note attend');
    assert.match(titles()[1], /Rendu/);

    await box.at('2026-11-17T06:05:00Z'); // 7 h 05
    assert.strictEqual(titles()[2], '📝 Nouvelle note !');
    assert.strictEqual(box.sent.length, 3);
});
