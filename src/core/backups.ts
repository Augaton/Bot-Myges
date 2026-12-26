// Copies de secours de saved_data.json : une par jour, à côté du fichier, les trois
// dernières seulement. Elles rattrapent un fichier effacé ou abîmé, pas un disque perdu.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { DB_FILE } from '../config';
import { eraseUser, loadData } from './store';
import { dayKey } from '../utils/datePicker';
import { log, logError } from '../utils/logger';
import { writePrivate } from '../utils/privateFile';

// Peu, à dessein : un mot de passe remplacé y reste (chiffré) jusqu'à leur effacement.
const KEPT_COPIES = 3;
const PREFIX = `${path.basename(DB_FILE)}.copie-`;

/** Copies présentes, de la plus ancienne à la plus récente. */
export function backupFiles(): string[] {
    const dir = path.dirname(DB_FILE);
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir)
        .filter((name) => name.startsWith(PREFIX) && /^\d{4}-\d{2}-\d{2}$/.test(name.slice(PREFIX.length)))
        .sort()
        .map((name) => path.join(dir, name));
}

/** Fait la copie du jour si elle manque, puis efface les plus anciennes. Faux si elle n'a pas pu être faite. */
export function backupData(): boolean {
    try {
        const data = loadData();
        const file = path.join(path.dirname(DB_FILE), PREFIX + dayKey(new Date()));
        // Sans aucun compte, il n'y a rien à sauver : après la perte du fichier, des copies
        // vides ne doivent pas chasser les bonnes.
        if (fs.existsSync(file) || !Object.keys(data.users).length) return true;
        writePrivate(file, JSON.stringify(data, null, 2));
        for (const old of backupFiles().slice(0, -KEPT_COPIES)) fs.unlinkSync(old);
        log('STORE', `Copie de secours du jour : ${file}`);
        return true;
    } catch (e) {
        logError('STORE', 'Copie de secours impossible :', e);
        return false;
    }
}

/** Efface aussi l'utilisateur des copies : /logout promet la suppression de ses données. */
export function eraseFromBackups(userId: string) {
    for (const file of backupFiles()) {
        try {
            const data = JSON.parse(fs.readFileSync(file, 'utf-8'));
            eraseUser(data, userId);
            writePrivate(file, JSON.stringify(data, null, 2));
        } catch (e) {
            // Une copie qu'on ne sait pas nettoyer ne doit pas garder ses données.
            logError('STORE', `Copie ${file} impossible à nettoyer, elle est supprimée :`, e);
            fs.rmSync(file, { force: true });
        }
    }
}
