// MP au propriétaire : plantages, panne générale de MyGES, copie de secours impossible.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const { dist, json, mockFetch, redirect } = require('./helpers');

// Avant tout chargement du bot : la liste des propriétaires est lue au démarrage.
process.env.OWNER_IDS = 'proprio, second';
const { markStarted, markStopped, runHealthCheck } = dist('tasks/ownerAlerts.js');
const { noteRead, outageSince } = dist('myges/health.js');
const { ProfileService } = dist('myges/services/profile.js');
const { GesAPI } = dist('myges/ges-api.js');

const H = 3_600_000;
const STATE = `${process.env.DB_FILE}.etat`;
const START = Date.parse('2026-12-20T10:00:00Z');

/** Discord simulé : retient les MP, ou échoue comme demandé. */
function discord() {
    const sent = [];
    const box = { sent, failure: null };
    box.client = { users: { fetch: async (id) => ({ send: async (p) => {
        if (box.failure) throw box.failure;
        sent.push({ id, title: p.embeds[0].data.title, text: p.embeds[0].data.description });
    } }) } };
    return box;
}
const titles = (box) => box.sent.splice(0).map((m) => `${m.id} ${m.title}`);
const silence = (t) => { t.mock.method(console, 'log', () => {}); t.mock.method(console, 'error', () => {}); };

test('plantage : un MP à chaque propriétaire, avec la cause ; un arrêt voulu n\'en envoie pas', async (t) => {
    silence(t);
    t.mock.timers.enable({ apis: ['Date'], now: START });
    const box = discord();
    const boot = async () => { markStarted(); await runHealthCheck(box.client, true); };

    await boot();
    assert.deepStrictEqual(titles(box), [], 'premier démarrage');
    if (process.platform !== 'win32') assert.strictEqual(fs.statSync(STATE).mode & 0o777, 0o600);
    markStopped('SIGTERM reçu', 0);
    await boot();
    assert.deepStrictEqual(titles(box), [], 'arrêt voulu');

    markStopped('Exception non interceptée', 1);
    await boot();
    assert.match(box.sent[0].text, /Redémarré le <t:\d+:f> : Exception non interceptée\./);
    assert.deepStrictEqual(titles(box), ['proprio 💥 Le bot a planté, puis redémarré', 'second 💥 Le bot a planté, puis redémarré']);

    // En boucle : rien de plus pendant 6 h, puis un seul MP qui les compte.
    for (let i = 0; i < 3; i++) { t.mock.timers.tick(60_000); await boot(); }
    assert.deepStrictEqual(titles(box), []);
    t.mock.timers.tick(6 * H);
    box.failure = Object.assign(new Error('coupure'), { status: 503 });
    await runHealthCheck(box.client, true);
    box.failure = null;
    await runHealthCheck(box.client, true);
    // Processus tué : la cause du plantage précédent n'est pas reprise.
    assert.match(box.sent[0].text, /Arrêt brutal/);
    assert.doesNotMatch(box.sent[0].text, /Exception/);
    assert.deepStrictEqual(titles(box)[0], 'proprio 💥 Le bot a planté 3 fois', 'panne de Discord : le MP est reparti');

    fs.writeFileSync(STATE, '{ abîmé');
    await boot();
    assert.deepStrictEqual(titles(box), [], 'fichier abîmé : on repart de zéro');
    markStopped('SIGTERM reçu', 0);
});

test('MyGES illisible pour tous depuis 3 h : un MP par panne ; une seule lecture réussie l\'écarte', async (t) => {
    silence(t);
    t.mock.timers.enable({ apis: ['Date'], now: START + 24 * H });
    const box = discord();
    const pass = async (ok, hours = 1) => { t.mock.timers.tick(hours * H); noteRead(ok); await runHealthCheck(box.client, true); };

    for (const ok of [true, false, false, false]) await pass(ok);
    assert.deepStrictEqual(titles(box), [], '2 h entre le premier et le dernier échec');
    await pass(false);
    await pass(false);
    assert.deepStrictEqual(titles(box), ['proprio 🔌 MyGES est illisible', 'second 🔌 MyGES est illisible']);
    await pass(true);
    await pass(false);
    await pass(true, 5); // un échec isolé, puis plus rien pendant 5 h : pas une panne
    assert.deepStrictEqual(titles(box), []);
    await pass(false);
    await pass(false, 4);
    assert.strictEqual(titles(box).length, 2, 'nouvelle panne, nouveau MP');
    noteRead(true);
});

test('ce qui compte comme une lecture ratée : panne ou page inattendue, pas un compte refusé', async (t) => {
    silence(t);
    t.mock.timers.enable({ apis: ['Date'], now: START + 72 * H });
    const token = { token_type: 'bearer', access_token: 't' };
    const read = () => ProfileService.getProfile(token);
    const down = () => outageSince(0) !== null;

    mockFetch([json(403, {}), json(200, { result: {} }), new Response('<html>maintenance', { status: 200 }), json(200, { result: {} }), json(401, {})]);
    await assert.rejects(read());
    assert.ok(down(), 'HTTP 403');
    await read();
    assert.ok(!down());
    await assert.rejects(read());
    assert.ok(down(), 'page HTML à la place des données');
    await read();
    await assert.rejects(read());
    assert.ok(!down(), 'jeton refusé : ce compte seul est concerné');

    mockFetch([new Response(null, { status: 401 }), new Response(null, { status: 503 }), redirect('x:/#access_token=t&token_type=bearer&expires_in=3600')]);
    await assert.rejects(GesAPI.login('a', 'b'));
    assert.ok(!down(), 'mot de passe refusé');
    await assert.rejects(GesAPI.login('a', 'b'));
    assert.ok(down(), 'connexion en panne');
    await GesAPI.login('a', 'b');
    assert.ok(down(), 'se connecter ne prouve pas que les lectures passent');
    noteRead(true);
});

test('copie de secours impossible : un MP par jour, et backupData le signale', async (t) => {
    silence(t);
    t.mock.timers.enable({ apis: ['Date'], now: START + 96 * H });
    const { backupData } = dist('core/backups.js');
    const store = dist('core/store.js');
    const { encrypt } = dist('crypto.js');
    store.loadData().users.a = { user: encrypt('a.b'), pass: encrypt('x') };
    store.saveData();
    const box = discord();

    const write = t.mock.method(fs, 'writeFileSync', () => { throw Object.assign(new Error('disque plein'), { code: 'ENOSPC' }); });
    const failed = backupData();
    write.mock.restore();
    assert.strictEqual(failed, false);
    assert.strictEqual(backupData(), true);
    assert.strictEqual(backupData(), true, 'déjà faite aujourd\'hui');

    await runHealthCheck(box.client, failed);
    t.mock.timers.tick(H);
    await runHealthCheck(box.client, failed);
    assert.deepStrictEqual(titles(box), ['proprio 💾 Copie de secours impossible', 'second 💾 Copie de secours impossible']);
    t.mock.timers.tick(24 * H);
    await runHealthCheck(box.client, failed);
    assert.strictEqual(titles(box).length, 2);
});
