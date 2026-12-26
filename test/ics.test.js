process.env.TZ = 'Europe/Paris'; // comme src/config.ts et src/panel/server.ts
const test = require('node:test');
const assert = require('node:assert');
const { dist } = require('./helpers');

const { buildIcs, escapeText, foldLine } = dist('utils/ics.js');

test('échappement des caractères spéciaux iCalendar', () => {
    assert.strictEqual(escapeText('a;b,c\\d\ne'), 'a\\;b\\,c\\\\d\\ne');
});

test('repli des lignes à 75 octets sans couper un accent', () => {
    const line = `SUMMARY:${'é'.repeat(100)}`;
    const folded = foldLine(line);
    for (const part of folded.split('\r\n')) assert.ok(Buffer.byteLength(part) <= 75, part);
    assert.strictEqual(folded.split('\r\n').map((p, i) => (i ? p.slice(1) : p)).join(''), line);
});

test('un cours devient un VEVENT en UTC, avec salle et campus', () => {
    const ics = buildIcs([{
        reservation_id: 42,
        name: 'T1 - Programmation, avancée',
        start_date: Date.parse('2026-09-28T09:00:00+02:00'),
        end_date: Date.parse('2026-09-28T12:00:00+02:00'),
        rooms: [{ name: 'Salle 12', campus: 'NATION1' }],
        teacher: 'M. Dupont',
        modality: 'Présentiel',
    }], new Date('2026-10-01T10:00:00Z'));

    assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
    assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
    assert.match(ics, /UID:myges-42@botmyges/);
    assert.match(ics, /DTSTART:20260928T070000Z/); // 9 h à Paris = 7 h UTC
    assert.match(ics, /DTEND:20260928T100000Z/);
    assert.match(ics, /SUMMARY:Programmation\\, avancée/);
    assert.match(ics, /LOCATION:Salle 12 \(Nation 1\)/);
    assert.ok(!/\r\n\r\n/.test(ics) && !/[^\r]\n/.test(ics), 'fins de ligne CRLF uniquement');
});

test('les cours en double ou sans date valide sont ignorés', () => {
    const c = { reservation_id: 1, name: 'A', start_date: 0, end_date: 3600_000 };
    const ics = buildIcs([c, c, { name: 'B', start_date: 'x', end_date: 'y' }]);
    assert.strictEqual(ics.match(/BEGIN:VEVENT/g).length, 1);
});

test('un examen le dit dans son titre, sans se répéter', () => {
    const exam = (id, name) => ({ reservation_id: id, name, type: 'Examen', start_date: 0, end_date: 3600_000 });
    const ics = buildIcs([exam(1, 'T1 - Anglais'), exam(2, 'Examen final')]);
    assert.deepStrictEqual(ics.match(/SUMMARY:.*/g).map((l) => l.trim()), ['SUMMARY:Examen · Anglais', 'SUMMARY:Examen final']);
});

test('les rendus : heure limite ou journée entière, identifiant stable si la date change', () => {
    const { upcomingDeadlines } = dist('utils/deadlines.js');
    const project = (date) => [{ project_id: 7, name: 'Site, web', course_name: 'T1 - Web', steps: [
        { psp_id: 1, psp_type: 'Rendu', psp_limit_date: date, psp_desc: '<p>Une archive</p>' },
        { psp_id: 2, psp_type: 'Soutenance', psp_limit_date: Date.parse('2026-12-20T23:00:00Z') }, // minuit à Paris, le 21 : pas d'heure
    ] }];
    const events = (date) => buildIcs([], new Date(0), upcomingDeadlines(project(date), 0)).split('BEGIN:VEVENT').slice(1);
    const [timed, allDay] = events(Date.parse('2026-12-18T17:30:00Z'));
    assert.match(timed, /UID:rendu-7-1@botmyges\r\n/);
    assert.match(timed, /DTSTART:20261218T173000Z\r\n/);
    assert.match(timed, /SUMMARY:Rendu · Site\\, web\r\n/);
    assert.match(timed, /DESCRIPTION:T1 - Web\\nUne archive\r\n/);
    assert.match(timed, /TRANSP:TRANSPARENT\r\n/);
    assert.match(allDay, /DTSTART;VALUE=DATE:20261221\r\n/);
    assert.match(events(Date.parse('2026-12-19T17:30:00Z'))[0], /UID:rendu-7-1@botmyges\r\nDTSTAMP:\S+\r\nDTSTART:20261219T173000Z/);
});
