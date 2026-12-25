// Téléchargement des photos MyGes (annuaire, équipes, profil), pour le panel.
import { readBounded } from '../myges/services/base';
import { fetchTrusted, isTrustedMygesUrl } from '../myges/trusted';
import { logError } from './logger';

// Une photo pèse quelques Ko : cette limite borne la mémoire, quoi que réponde le serveur.
const MAX_PHOTO_BYTES = 2 * 1024 * 1024;

/** Contenu de la photo, ou null si elle est indisponible. */
export async function fetchPhotoBuffer(photoUrl: string, token: { token_type: string; access_token: string }): Promise<Buffer | null> {
    if (!isTrustedMygesUrl(photoUrl)) {
        logError('PHOTO', `URL non fiable ignorée, token non transmis : ${photoUrl}`);
        return null;
    }

    try {
        // On tente d'abord sans authentification, puis avec le token si besoin.
        // Délai maximal : une photo qui ne vient pas ne doit pas retenir la requête.
        const load = (headers: Record<string, string>) => fetchTrusted(photoUrl, { headers, signal: AbortSignal.timeout(10_000) });
        let response = await load({});
        if (!response.ok) {
            // Corps non lu = connexion retenue : on le libère avant de rejouer.
            await response.body?.cancel().catch(() => {});
            response = await load({ Authorization: `${token.token_type} ${token.access_token}` });
        }
        if (response.ok) return await readBounded(response, MAX_PHOTO_BYTES);
        await response.body?.cancel().catch(() => {});
    } catch (e) {
        logError('PHOTO', 'Téléchargement de la photo impossible :', e);
    }
    return null;
}

/**
 * Type réel d'une image d'après ses premiers octets, ou null si ce n'en est pas une.
 * Le panel ne relaie rien d'autre : ni page HTML, ni SVG, qui peut contenir du script.
 */
export function imageType(data: Buffer): string | null {
    if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg';
    if (data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
    if (data.subarray(0, 4).toString('latin1') === 'RIFF' && data.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
    if (data.subarray(0, 4).toString('latin1') === 'GIF8') return 'image/gif';
    return null;
}
