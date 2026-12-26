const test = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const { dist } = require('./helpers');

test('le bot vit à l\'heure de Paris, même sur un serveur en UTC', () => {
    // Processus séparé : le fuseau de départ doit vraiment être UTC.
    const script = `require(${JSON.stringify(path.join(__dirname, '..', 'dist', 'config.js'))});` +
        `process.stdout.write(String(new Date('2026-09-28T07:00:00Z').getHours()));`;
    const out = spawnSync(process.execPath, ['-e', script], { env: { ...process.env, TZ: 'UTC' }, encoding: 'utf-8' });
    assert.strictEqual(out.status, 0, out.stderr);
    assert.strictEqual(out.stdout, '9'); // 07:00 UTC = 09:00 à Paris (heure d'été)
});

test('le propriétaire du bot est reconnu, et lui seul', () => {
    const script = `const {isBotOwner}=require(${JSON.stringify(path.join(__dirname, '..', 'dist', 'config.js'))});` +
        `process.stdout.write(String([isBotOwner('111'),isBotOwner('222')]));`;
    const out = spawnSync(process.execPath, ['-e', script], { env: { ...process.env, OWNER_IDS: '111' }, encoding: 'utf-8' });
    assert.strictEqual(out.stdout, 'true,false');
});

test('la version affichée suit package.json', () => {
    const { BOT_VERSION } = dist('config.js');
    assert.strictEqual(BOT_VERSION, `v${require('../package.json').version}`);
});

test('annonce : le lien du panel n\'y figure que s\'il est renseigné, et seulement en https', () => {
    const { buildChangelogEmbed } = dist('utils/changelog.js');
    const text = () => JSON.stringify(buildChangelogEmbed({ user: null }).toJSON());
    const before = process.env.PANEL_PUBLIC_URL;
    delete process.env.PANEL_PUBLIC_URL;
    assert.doesNotMatch(text(), /Accès :/);
    process.env.PANEL_PUBLIC_URL = 'http://exemple.test';
    assert.doesNotMatch(text(), /exemple\.test/);
    process.env.PANEL_PUBLIC_URL = 'https://exemple.test:8443';
    assert.match(text(), /Accès : https:\/\/exemple\.test:8443/);
    if (before === undefined) delete process.env.PANEL_PUBLIC_URL;
    else process.env.PANEL_PUBLIC_URL = before;
    for (const field of buildChangelogEmbed({ user: null }).toJSON().fields) assert.ok(field.value.length <= 1024, field.name);
});

test('annonce : les versions sautées sont résumées, de la plus récente à la plus ancienne', () => {
    const { buildChangelogEmbed, PAST_RELEASES } = dist('utils/changelog.js');
    const { BOT_VERSION } = dist('config.js');
    const announce = (since) => buildChangelogEmbed({ user: null }, since).toJSON();
    const recap = (since) => announce(since).fields.filter((f) => f.name.startsWith('⏪')).map((f) => f.name.split(' ')[1]);

    const versions = PAST_RELEASES.map((r) => r.version);
    const oldest = versions.at(-1);
    assert.deepStrictEqual(recap('v0.0.0'), versions);
    assert.ok(recap('v4.9.0').includes(versions[0]), 'v4.10 compte comme plus récente que v4.9');
    assert.deepStrictEqual(recap(oldest), versions.slice(0, -1), 'la version déjà annoncée n\'est pas répétée');
    assert.ok(announce(oldest).description.includes(`de la ${oldest} à la ${BOT_VERSION}`));
    assert.match(announce(oldest).fields.at(-1).name, /Bon à savoir/);
    assert.deepStrictEqual(recap(PAST_RELEASES[0].version), [], 'rien de sauté : l\'annonce habituelle');
    assert.doesNotMatch(announce(PAST_RELEASES[0].version).description, /sautées/);
    assert.deepStrictEqual(recap(undefined), [], 'nouveau serveur, ou /help : pas d\'historique');

    // Oublier de résumer l'annonce précédente laisserait un trou dans la compilation.
    const [major, minor] = BOT_VERSION.slice(1).split('.').map(Number);
    if (minor > 0) assert.ok(PAST_RELEASES[0].version.startsWith(`v${major}.${minor - 1}.`), 'résume la version précédente dans PAST_RELEASES');
});

test('annonce : la compilation la plus longue tient dans les limites de Discord', () => {
    const { embedLength } = require('discord.js');
    const { buildChangelogEmbed } = dist('utils/changelog.js');
    const embed = buildChangelogEmbed({ user: null }, 'v0.0.0').toJSON();
    // Si ça échoue, retire les plus anciennes versions de PAST_RELEASES. 200 : la place du lien du panel.
    assert.ok(embedLength(embed) <= 6000 - 200, `${embedLength(embed)} caractères`);
    assert.ok(embed.fields.length <= 25);
    for (const field of embed.fields) assert.ok(field.value.length <= 1024, field.name);
});

test('rappel au démarrage : panel lancé sans adresse publique en https', () => {
    const { panelLinkHint } = dist('config.js');
    const saved = { port: process.env.PANEL_PORT, url: process.env.PANEL_PUBLIC_URL };
    try {
        delete process.env.PANEL_PORT;
        delete process.env.PANEL_PUBLIC_URL;
        assert.strictEqual(panelLinkHint(), null); // pas de panel : rien à dire
        process.env.PANEL_PORT = '8788';
        assert.match(panelLinkHint(), /PANEL_PUBLIC_URL absent/);
        process.env.PANEL_PUBLIC_URL = 'http://exemple.test:8443';
        assert.match(panelLinkHint(), /https:\/\//);
        process.env.PANEL_PUBLIC_URL = 'https://exemple.test:8443';
        assert.strictEqual(panelLinkHint(), null);
    } finally {
        for (const [key, value] of [['PANEL_PORT', saved.port], ['PANEL_PUBLIC_URL', saved.url]]) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
    }
});
