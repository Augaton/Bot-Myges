// Copies de secours de saved_data.json : une par jour, trois au plus, et /logout les nettoie aussi.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { dist } = require('./helpers');

const store = dist('core/store.js');
const { encrypt } = dist('crypto.js');
const { backupData, backupFiles } = dist('core/backups.js');
const { forgetAccount } = dist('commands/logout.js');

const names = () => backupFiles().map((f) => path.basename(f).replace('saved_data.json.copie-', ''));
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf-8'));

test('copie de secours : une par jour, trois au plus, jamais vide, et nettoyée par /logout', (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-20T10:00:00Z') });
    t.mock.method(console, 'log', () => {});
    const errors = t.mock.method(console, 'error', () => {}).mock;
    const day = (d) => { t.mock.timers.setTime(Date.parse(`2026-12-${d}T10:00:00Z`)); backupData(); };

    backupData();
    assert.deepStrictEqual(names(), [], 'aucun compte : rien à copier');

    const data = store.loadData();
    for (const id of ['a', 'b']) {
        data.users[id] = { user: encrypt('p.nom'), pass: encrypt('secret') };
        store.getUserAlerts(data, id);
    }
    data.feeds = { a: { secret: encrypt('x') }, b: { secret: encrypt('y') } };
    store.getGuildConfig(data, 'g').referenceUserId = 'a';
    store.saveData();

    // Un fichier voisin au nom proche n'est ni compté ni effacé.
    const neighbour = `${process.env.DB_FILE}.bak-avant-scrypt`;
    fs.writeFileSync(neighbour, '{}');
    for (const d of ['20', '21', '22', '23']) day(d);
    assert.deepStrictEqual(names(), ['2026-12-21', '2026-12-22', '2026-12-23']);
    assert.ok(fs.existsSync(neighbour));

    const last = backupFiles().at(-1);
    assert.strictEqual(fs.statSync(last).mode & 0o777, 0o600);
    assert.deepStrictEqual(read(last), read(process.env.DB_FILE), 'la copie suffit à tout restaurer, sel compris');

    // Déjà faite aujourd'hui : elle n'est pas réécrite.
    delete data.guilds.g.knownProjectIds;
    backupData();
    assert.ok(read(last).guilds.g.knownProjectIds);

    // Déconnexion : plus rien de lui nulle part, l'autre compte reste. Une copie illisible est supprimée.
    fs.writeFileSync(backupFiles()[0], '{ abîmé');
    assert.strictEqual(forgetAccount('a'), 1);
    assert.deepStrictEqual(names(), ['2026-12-22', '2026-12-23']);
    assert.strictEqual(errors.callCount(), 1);
    for (const file of [...backupFiles(), process.env.DB_FILE]) {
        const saved = read(file);
        for (const part of ['users', 'alerts', 'feeds']) assert.deepStrictEqual(Object.keys(saved[part]), ['b'], `${file} : ${part}`);
        assert.strictEqual(saved.guilds.g.referenceUserId, undefined);
    }

    // Fichier perdu et bot reparti de zéro : des copies vides ne chassent pas les bonnes.
    forgetAccount('b');
    for (const d of ['24', '25', '26']) day(d);
    assert.deepStrictEqual(names(), ['2026-12-22', '2026-12-23']);
});
