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
        .setTitle(`🚀 Mise à jour ${BOT_VERSION} - "Prévenu à temps"`)
        .setDescription('De nouvelles alertes en MP, et de quoi savoir où tu en es avant les examens.')
        .setColor(0x5865f2)
        .setThumbnail(client.user?.displayAvatarURL() || null)
        .addFields(
            {
                name: '🔔 Trois nouvelles alertes en MP',
                value:
                    '• 📚 Un support de cours déposé dans une de tes matières : un MP en fin de journée.\n' +
                    '• 🎉 Un événement publié par l\'école, puis un rappel avant la fin des inscriptions.\n' +
                    '• 👥 Pas encore de groupe une semaine avant un rendu : un rappel tant qu\'il reste le temps d\'en trouver un.',
            },
            {
                name: '📊 Tes notes, avant l\'examen',
                value:
                    '• « Quelle note me faut-il ? » : clique sur une matière pour voir ce qu\'il te faut à l\'examen.\n' +
                    '• « Simuler ma moyenne » : imagine tes prochaines notes, ta moyenne générale se recalcule.',
            },
            {
                name: '🖨️ Agenda et notes sur papier',
                value: '• Un bouton pour imprimer ta semaine, ton mois ou tes notes, sur une page propre.',
            },
            {
                name: '✨ Un panel plus lisible',
                value:
                    '• Projets : les échéances proches ne se chevauchent plus.\n' +
                    '• Documents : sur téléphone, le dossier ouvert et les résultats de recherche s\'affichent en premier.\n' +
                    '• Les recherches ignorent les accents, et les fichiers texte venus de Windows s\'affichent correctement.',
            },
            {
                name: '✅ Aucune action requise',
                value:
                    '• Les nouvelles alertes sont déjà actives. Pour en couper une : `/alertes`.\n' +
                    '• Service non officiel, sans lien avec MyGES ni le Réseau GES.' +
                    (panelLink ? `\n• Accès : ${panelLink}` : ''),
            }
        )
        .setFooter({ text: "Merci d'utiliser MyGes Bot ! 🎓" })
        .setTimestamp();
}
