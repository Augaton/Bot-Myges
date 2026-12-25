// Écriture des fichiers privés (identifiants, sessions, tickets, abonnements).
// Uniquement des modules de Node, à dessein : le panel l'importe aussi.
import * as fs from 'node:fs';

/**
 * Écriture atomique (temporaire puis renommage), en mode 600 : jamais de fichier à moitié
 * écrit, ni lisible par un autre compte de la machine. En cas d'échec, l'erreur remonte
 * et l'ancien fichier reste intact.
 */
export function writePrivate(file: string, content: string) {
    const tmp = `${file}.tmp`;
    try {
        // flush : sans lui, une panne de la machine peut laisser un fichier vide après le renommage.
        fs.writeFileSync(tmp, content, { mode: 0o600, flush: true });
        fs.chmodSync(tmp, 0o600); // le mode ne s'applique pas à un temporaire déjà présent
        fs.renameSync(tmp, file);
    } catch (e) {
        try {
            fs.unlinkSync(tmp);
        } catch {
            /* pas de temporaire à nettoyer */
        }
        throw e;
    }
}
