// Champs reçus de MyGES comparés à ceux que le bot utilise : seuls des noms sont retenus.
const test = require('node:test');
const assert = require('node:assert');
const { dist, json, mockFetch } = require('./helpers');

const { formatReport, noteCourses } = dist('core/mygesFormat.js');
const { getAssignments, getEvents, getNews, getTimetable } = dist('core/mygesData.js');
const { isExam } = dist('utils/format.js');

const token = { token_type: 'bearer', access_token: 't' };

test('format : champs absents et types de cours journalisés une fois, sans aucune valeur', async (t) => {
    const lines = [];
    t.mock.method(console, 'log', (line) => lines.push(line.replace(/^\[.*?\] /, '')));
    const course = { reservation_id: 1, name: 'Cours secret', type: 'Cours', start_date: 1, end_date: 2, rooms: [], teacher: 'Prof Secret' };
    mockFetch([
        json(200, { result: [] }),
        json(200, { result: [course] }),
        json(200, { result: [course, { ...course, type: 'Examen' }] }),
        json(200, { result: [{ project_id: 9, name: 'Projet secret', project_type_group: 'Libre', groups: [{ project_group_id: 3, project_group_students: [{ u_id: 7, name: 'Secret' }] }], steps: [{ psp_id: 1, psp_type: 'Rendu', psp_limit_date: 5, files: [{ psf_id: 4, groupe: 3 }] }] }] }),
        json(200, { result: [] }),
        json(200, { result: [{ id: 5, event_title: 'Soirée secrète', event_date: 9 }] }),
        json(200, { result: { content: [{ ne_id: 6, title: 'Annonce secrète', html: 'x', date: 9 }] } }),
    ]);
    const day = (n) => new Date(n * 86_400_000);
    await getTimetable('f1', token, day(0), day(1));
    assert.deepStrictEqual(lines, [], 'liste vide : rien à en dire');
    await getTimetable('f1', token, day(1), day(2));
    await getTimetable('f1', token, day(2), day(3));
    noteCourses([course]); // déjà dit
    await getAssignments('f1', token, '2026');
    await getEvents('f1', token);
    await getNews('f1', token);

    assert.deepStrictEqual(lines, [
        '[FORMAT] MyGES, cours : champs attendus présents. Types vus : Cours.',
        '[FORMAT] MyGES, cours : champs attendus présents. Types vus : Cours, Examen.',
        '[FORMAT] MyGES, projets : champs attendus présents.',
        '[FORMAT] MyGES, étapes : champs attendus présents.',
        '[FORMAT] MyGES, dépôts : jamais vus : pgr_id. Reçus : groupe, psf_id.',
        '[FORMAT] MyGES, groupes : champs attendus présents.',
        '[FORMAT] MyGES, membres : champs attendus présents.',
        '[FORMAT] MyGES, événements : jamais vus : event_id, end_subscription_date. Reçus : event_date, event_title, id.',
        '[FORMAT] MyGES, actualités : champs attendus présents.',
    ]);
    const report = formatReport();
    assert.strictEqual(report[0], '✅ cours : champs attendus présents. Types vus : Cours, Examen.');
    assert.ok(report.includes('⚠️ dépôts : jamais vus : pgr_id.'));
    assert.doesNotMatch([...lines, ...report].join(), /secr/i);
});

test('format : une réponse aberrante ne casse rien et ne remplit pas les journaux', (t) => {
    const lines = t.mock.method(console, 'log', () => {}).mock;
    for (const raw of [null, 'x', {}, [null, 1, 'x']]) noteCourses(raw);
    assert.strictEqual(lines.callCount(), 0);
    for (let i = 0; i < 200; i++) noteCourses([{ type: `Type ${i}`, [`champ_${i}`]: 1 }]);
    assert.ok(lines.callCount() <= 20, String(lines.callCount()));
});

test('examen : reconnu par son type, quelles que soient la casse et la forme', () => {
    for (const type of ['Examen', 'EXAMEN', 'Examens', ' examen final']) assert.ok(isExam({ type }), type);
    for (const type of ['Cours', 'TP', '', null, undefined]) assert.ok(!isExam({ type }), String(type));
    assert.ok(!isExam(null));
});
