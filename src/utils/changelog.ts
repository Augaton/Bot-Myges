import { Client, EmbedBuilder } from 'discord.js';
import { BOT_VERSION, panelPublicUrl } from '../config';

/**
 * Construit l'embed du changelog de la version courante.
 * Partagé entre le bouton « Nouveautés » de `/help` et l'annonce automatique de MAJ.
 */
export function buildChangelogEmbed(client: Client): EmbedBuilder {
    // Annonce publique : le lien du panel n'y figure que s'il a été renseigné.
    const panelLink = panelPublicUrl();
    return new EmbedBuilder()
        .setTitle(`🚀 Mise à jour ${BOT_VERSION} - "Prêt pour les examens"`)
        .setDescription('Tes examens annoncés à l\'avance, l\'état de tes dépôts dans les rappels, et tes moyennes en une courbe.')
        .setColor(0x5865f2)
        .setThumbnail(client.user?.displayAvatarURL() || null)
        .addFields(
            {
                name: '🎓 Tes examens, rappelés en MP',
                value: '• Un MP une semaine avant, puis un la veille, avec l\'heure, la salle et le campus.',
            },
            {
                name: '📤 As-tu déposé ton rendu ?',
                value: '• Les rappels 24 h et 2 h avant un rendu disent combien de fichiers ton groupe a déjà déposés sur MyGES.',
            },
            {
                name: '📈 L\'évolution de tes moyennes',
                value: '• Dans le panel, page Notes : une courbe avec un point par période, années passées comprises.',
            },
            {
                name: '✅ Aucune action requise',
                value:
                    '• Les rappels d\'examens suivent ton réglage des rappels de rendus. Pour les couper : `/alertes`.\n' +
                    '• Service non officiel, sans lien avec MyGES ni le Réseau GES.' +
                    (panelLink ? `\n• Accès : ${panelLink}` : ''),
            }
        )
        .setFooter({ text: "Merci d'utiliser MyGes Bot ! 🎓" })
        .setTimestamp();
}
