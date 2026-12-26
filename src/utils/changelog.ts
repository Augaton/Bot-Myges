import { Client, EmbedBuilder } from 'discord.js';
import { BOT_VERSION, panelPublicUrl } from '../config';

/**
 * Une version corrective (v4.5.0 → v4.5.1) n'est pas annoncée, sauf celle-ci : son annonce
 * complète celle de la V4.10.0, qui taisait les MP activés d'office depuis la V4.8.0.
 */
export const ANNOUNCED_PATCH = 'v4.10.1';

/**
 * Versions déjà publiées, de la plus récente à la plus ancienne, en quelques lignes.
 * Un serveur mis à jour après en avoir sauté plusieurs les reçoit sous l'annonce courante :
 * sans cela, il n'entendrait jamais parler des MP qu'elles ont activés d'office.
 * La V4.10.1 récapitulait déjà les V4.8.0 et V4.9.0 : elles n'ont pas d'entrée à elles.
 */
export const PAST_RELEASES: { version: string; name: string; summary: string }[] = [
    {
        version: 'v4.10.1',
        name: 'Le récap complet',
        summary:
            '• 🔔 De nouveaux MP, déjà actifs pour tous ceux qui ont fait `/login` : tes examens (une semaine avant, puis la veille), les nouveaux supports de cours, les événements de l\'école, et un rappel si tu n\'as pas de groupe une semaine avant un rendu. Pour les couper : `/alertes`.\n' +
            '• Les rappels de rendus disent combien de fichiers ton groupe a déjà déposés sur MyGES.\n' +
            '• Dans les notes du panel : la note qu\'il te faut à l\'examen, une simulation de ta moyenne et son évolution.\n' +
            '• L\'agenda et les notes s\'impriment sur une page propre.',
    },
    {
        version: 'v4.10.0',
        name: 'Tout dans ton agenda',
        summary:
            '• Tes rendus de projet s\'affichent dans le calendrier abonné. Pas encore abonné ? `/panel` te donne le lien.\n' +
            '• Une page « Examens » dans le panel : date, salle, note à viser pour avoir 10 de moyenne et supports de cours.',
    },
];

// Comparaison numérique : dans l'ordre alphabétique, v4.10.0 passerait avant v4.9.0.
const isAfter = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true }) > 0;

/**
 * Construit l'embed du changelog de la version courante.
 * Partagé entre le bouton « Nouveautés » de `/help` et l'annonce automatique de MAJ.
 * Avec `since`, la dernière version annoncée sur un serveur, il résume aussi celles sautées depuis.
 */
export function buildChangelogEmbed(client: Client, since?: string): EmbedBuilder {
    const missed = since ? PAST_RELEASES.filter((r) => isAfter(r.version, since)) : [];
    // Annonce publique : le lien du panel n'y figure que s'il a été renseigné.
    const panelLink = panelPublicUrl();
    return new EmbedBuilder()
        .setTitle(`🚀 Mise à jour ${BOT_VERSION} - "En toute clarté"`)
        .setDescription(
            'Tu peux maintenant voir ce que le panel et le bot retiennent de toi, et ce qu\'ils ne retiennent pas.' +
            (missed.length ? `\n\n📦 Ce serveur passe directement de la ${since} à la ${BOT_VERSION} : les versions sautées sont résumées plus bas.` : '')
        )
        .setColor(0x5865f2)
        .setThumbnail(client.user?.displayAvatarURL() || null)
        .addFields(
            {
                name: '🔒 « Ce qu\'on retient, ou pas »',
                value:
                    '• Un bouton sur la page de connexion du panel et dans « Mon profil » : ce qui est gardé, combien de temps, et comment tout effacer.\n' +
                    '• Le panel n\'enregistre jamais ton mot de passe.\n' +
                    '• Le bot, lui, le garde si tu as fait `/login`, pour lire MyGES à ta place. Il est chiffré, l\'hébergeur a la clé, et `/logout` le supprime.',
            },
            {
                name: '🖥️ Une nouvelle page de connexion',
                value:
                    '• Redessinée, sur téléphone comme sur ordinateur.\n' +
                    '• Tu peux afficher ton mot de passe avant de l\'envoyer, et la touche Verr. Maj est signalée.\n' +
                    '• MyGES est en panne ? Ton mot de passe reste dans le champ, plus besoin de le retaper.',
            },
            ...missed.map((r) => ({ name: `⏪ ${r.version} · ${r.name}`, value: r.summary })),
            {
                name: 'ℹ️ Bon à savoir',
                value:
                    '• `/panel` te connecte au panel sans retaper ton mot de passe, si tu es connecté au bot.\n' +
                    '• Service non officiel, sans lien avec MyGES ni le Réseau GES.' +
                    (panelLink ? `\n• Accès : ${panelLink}` : ''),
            }
        )
        .setFooter({ text: "Merci d'utiliser MyGes Bot ! 🎓" })
        .setTimestamp();
}
