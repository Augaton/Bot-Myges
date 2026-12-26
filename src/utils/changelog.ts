import { Client, EmbedBuilder } from 'discord.js';
import { BOT_VERSION, panelPublicUrl } from '../config';

/**
 * Une version corrective (v4.5.0 → v4.5.1) n'est pas annoncée, sauf celle-ci : son annonce
 * complète celle de la V4.10.0, qui taisait les MP activés d'office depuis la V4.8.0.
 */
export const ANNOUNCED_PATCH = 'v4.10.1';

/**
 * Construit l'embed du changelog de la version courante.
 * Partagé entre le bouton « Nouveautés » de `/help` et l'annonce automatique de MAJ.
 */
export function buildChangelogEmbed(client: Client): EmbedBuilder {
    // Annonce publique : le lien du panel n'y figure que s'il a été renseigné.
    const panelLink = panelPublicUrl();
    return new EmbedBuilder()
        .setTitle(`🚀 Mise à jour ${BOT_VERSION} - "Le récap complet"`)
        .setDescription('Tout ce qui vient d\'arriver, en un seul message : la dernière annonce n\'en montrait qu\'une partie.')
        .setColor(0x5865f2)
        .setThumbnail(client.user?.displayAvatarURL() || null)
        .addFields(
            {
                name: '🔔 De nouveaux MP, déjà actifs',
                value:
                    '• 🎓 Tes examens : une semaine avant, puis la veille, avec l\'heure, la salle et le campus.\n' +
                    '• 📚 Un support de cours déposé dans une de tes matières : un MP en fin de journée.\n' +
                    '• 🎉 Un événement publié par l\'école, puis un rappel avant la fin des inscriptions.\n' +
                    '• 👥 Pas encore de groupe une semaine avant un rendu : un rappel, si tu peux choisir ton équipe.\n' +
                    '• 📤 Les rappels de rendus disent combien de fichiers ton groupe a déjà déposés sur MyGES.',
            },
            {
                name: '🔕 Qui les reçoit, comment les couper',
                value:
                    '• Ils arrivent à tous ceux qui ont fait `/login`.\n' +
                    '• `/alertes` a un bouton pour les supports, un pour les événements, et un pour les rappels de rendus et d\'examens.',
            },
            {
                name: '📊 Tes notes, dans le panel',
                value:
                    '• « Quelle note me faut-il ? » : clique sur une matière pour voir ce qu\'il te faut à l\'examen.\n' +
                    '• « Simuler ma moyenne » : imagine tes prochaines notes, ta moyenne générale se recalcule.\n' +
                    '• « Évolution de tes moyennes » : une courbe, années passées comprises.',
            },
            {
                name: '📅 Examens et rendus',
                value:
                    '• Une page « Examens » dans le panel : date, salle, note à viser pour avoir 10 de moyenne et supports de cours.\n' +
                    '• Le calendrier abonné affiche aussi tes rendus de projet. Pas encore abonné ? `/panel` te donne le lien.\n' +
                    '• L\'agenda et les notes s\'impriment sur une page propre.',
            },
            {
                name: 'ℹ️ Bon à savoir',
                value:
                    '• Service non officiel, sans lien avec MyGES ni le Réseau GES.' +
                    (panelLink ? `\n• Accès : ${panelLink}` : ''),
            }
        )
        .setFooter({ text: "Merci d'utiliser MyGes Bot ! 🎓" })
        .setTimestamp();
}
