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
        .setTitle(`🚀 Mise à jour ${BOT_VERSION} - "Tout dans ton agenda"`)
        .setDescription('Tes rendus de projet dans ton calendrier, et tous tes examens sur une seule page du panel.')
        .setColor(0x5865f2)
        .setThumbnail(client.user?.displayAvatarURL() || null)
        .addFields(
            {
                name: '📅 Tes rendus dans ton calendrier',
                value:
                    '• Le calendrier abonné affiche aussi les dates de rendu de tes projets, et les met à jour si elles changent.\n' +
                    '• Les épreuves y sont intitulées « Examen · matière ».',
            },
            {
                name: '🎓 Une page « Examens » dans le panel',
                value: '• Les 12 prochaines semaines : date, salle, note à viser pour avoir 10 de moyenne, et accès aux supports de cours.',
            },
            {
                name: '✅ Aucune action requise',
                value:
                    '• Déjà abonné au calendrier ? Ton lien reste le même. Sinon, crée-le avec `/panel` sur Discord.\n' +
                    '• Service non officiel, sans lien avec MyGES ni le Réseau GES.' +
                    (panelLink ? `\n• Accès : ${panelLink}` : ''),
            }
        )
        .setFooter({ text: "Merci d'utiliser MyGes Bot ! 🎓" })
        .setTimestamp();
}
