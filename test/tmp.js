// Dossiers temporaires des tests, supprimés à la fin du programme : sans cela, chaque
// passage de la suite en laisse une cinquantaine dans /tmp.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const created = [];
process.on('exit', () => {
    for (const dir of created) fs.rmSync(dir, { recursive: true, force: true });
});

exports.tempDir = (prefix) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    created.push(dir);
    return dir;
};
