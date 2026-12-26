// Feuille de style du panel : ce qu'un test peut garantir sans écran.
// Contrastes des deux thèmes, jetons tous définis, aucune couleur ni aucun rayon en dur
// dans les composants.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const dir = path.join(__dirname, '..', 'assets', 'panel');
const css = fs.readFileSync(path.join(dir, 'style.css'), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '');
const app = fs.readFileSync(path.join(dir, 'app.js'), 'utf-8');

const hexTokens = (block) => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\b/gi)].map((m) => [m[1], m[2]]));
const lightBlock = css.match(/^:root \{[\s\S]*?\n\}/m)[0];
const darkBlock = css.match(/@media screen and \(prefers-color-scheme: dark\) \{\s*:root \{([\s\S]*?)\n  \}/)[1];
const themes = { clair: hexTokens(lightBlock), sombre: { ...hexTokens(lightBlock), ...hexTokens(darkBlock) } };

const luminance = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
};

// [premier plan, fond, minimum] : 4,5 pour du texte, 3 pour un contour ou un remplissage qui porte le sens.
const PAIRS = [
    ['text', 'surface', 4.5], ['text', 'bg', 4.5], ['text', 'hover', 4.5], ['text', 'accent-soft', 4.5],
    ['muted', 'surface', 4.5], ['muted', 'bg', 4.5], ['muted', 'hover', 4.5], ['muted', 'accent-soft', 4.5],
    ['accent', 'surface', 4.5], ['accent', 'bg', 4.5], ['accent', 'accent-soft', 4.5],
    ['on-accent', 'accent', 4.5],
    ['danger', 'surface', 4.5], ['danger', 'danger-soft', 4.5], ['danger', 'accent-soft', 4.5],
    ['ok', 'surface', 4.5],
    ['on-ground', 'ground', 4.5], ['on-block', 'block', 4.5], // page de connexion
    ['surface', 'danger', 4.5], // le badge « Examen » de l'agenda
    ['field', 'surface', 3], ['field', 'bg', 3], // bordure d'un champ
    ['accent', 'line-strong', 3], ['danger', 'line-strong', 3], // remplissage d'une barre sur sa piste
];

for (const [name, tokens] of Object.entries(themes)) {
    test(`style : contrastes du thème ${name}`, () => {
        for (const [fg, bg, min] of PAIRS) {
            const ratio = contrast(tokens[fg], tokens[bg]);
            assert.ok(ratio >= min, `${fg} ${tokens[fg]} sur ${bg} ${tokens[bg]} : ${ratio.toFixed(2)}, il faut ${min}`);
        }
    });
}

test('style : les deux thèmes définissent les mêmes jetons de couleur', () => {
    const light = Object.keys(hexTokens(lightBlock)).sort();
    const dark = Object.keys(hexTokens(darkBlock)).sort();
    // Le thème sombre redéfinit tout sauf ce qui ne change pas (rien aujourd'hui) : un jeton oublié resterait clair.
    assert.deepStrictEqual(dark, light);
});

test('style : chaque variable lue est définie, dans la feuille ou par app.js', () => {
    const defined = new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
    const setByScript = new Set([...app.matchAll(/'(--[\w-]+)'/g)].map((m) => m[1]));
    const missing = [...new Set([...css.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]))].filter((v) => !defined.has(v) && !setByScript.has(v));
    assert.deepStrictEqual(missing, []);
});

test('style : couleurs et rayons passent par les jetons', () => {
    // Hors des jetons, des couleurs de campus (écrites aussi sur l'image de /agenda) et de la visionneuse.
    const components = css
        .replace(/^:root \{[\s\S]*?\n\}/m, '')
        .replace(/@media screen and \(prefers-color-scheme: dark\) \{[\s\S]*?\n\}/g, '')
        .replace(/^\.c-\w+ \{[^}]*\}/gm, '')
        .replace(/dialog\.viewer \{[\s\S]*?\n\}/, '');
    const colours = [...components.matchAll(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/gi)].map((m) => m[0]);
    assert.deepStrictEqual(colours, ['rgb(10 12 15 / .5)'], 'seul le voile derrière une fenêtre reste en dur');
    // Un rayon est un jeton, éventuellement mêlé de 0 (coins droits d'un côté) ; « 50% » est le cercle.
    const radii = [...components.matchAll(/border-radius:\s*([^;}]+)/g)].map((m) => m[1].replace(/var\(--radius(-sm|-lg)?\)/g, '').replace(/\b0\b/g, '').trim()).filter(Boolean);
    assert.deepStrictEqual([...new Set(radii)], ['50%'], 'les coins ronds sont les avatars et les points de frise');
});

test('style : un survol ne remet jamais un fond, sauf le fond de survol', () => {
    // Un `:hover` à force égale écrase le fond propre d'un composant (le bouton de la visionneuse
    // y avait du texte sombre sur le fond d'accent du thème clair).
    const hovers = [...css.matchAll(/([^{}]*:hover[^{}]*)\{([^}]*)\}/g)]
        .filter((m) => /(^|;|\s)background:\s*var\(--(?!hover\b)/.test(m[2]));
    assert.deepStrictEqual(hovers.map((m) => m[1].trim()), []);
});

test('style : le thème sombre ne s\'imprime pas', () => {
    // Un relevé imprimé depuis un ordinateur en thème sombre sortirait sinon en clair sur papier blanc.
    const schemes = [...css.matchAll(/@media ([^{]*prefers-color-scheme: dark[^{]*)\{/g)].map((m) => m[1].trim());
    assert.ok(schemes.length > 0);
    assert.deepStrictEqual([...new Set(schemes)], ['screen and (prefers-color-scheme: dark)']);
});

test('style : sur téléphone, un dossier ouvert ou une recherche prend la place des nouveautés', () => {
    const narrow = css.slice(css.indexOf('@media (max-width: 899px)'));
    assert.match(narrow, /\.explorer\[data-open\] :is\(\.folders, \.recents\) \{ display: none; \}/);
});

test('style : les étiquettes de la frise des rendus restent dans le flux', () => {
    // Placées une à une près de leur point, celles de deux rendus proches se recouvraient.
    const labels = [...css.matchAll(/\.deadline-strip[^{}]*\b(?:a|li)\s*\{([^}]*)\}/g)];
    assert.ok(labels.length > 0);
    for (const [rule, body] of labels) assert.doesNotMatch(body, /position:\s*absolute/, rule);
});

test('style : la barre du navigateur prend la couleur du bandeau de connexion, dans les deux thèmes', () => {
    const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf-8');
    const metas = [...html.matchAll(/<meta name="theme-color"([^>]*) content="(#[0-9a-f]{6})">/g)].map((m) => [m[1].trim(), m[2]]);
    // Le premier qui convient l'emporte : le sombre d'abord, puis celui sans condition.
    assert.deepStrictEqual(metas, [['media="(prefers-color-scheme: dark)"', themes.sombre.ground], ['', themes.clair.ground]]);
});
