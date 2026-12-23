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
        .setTitle(`🚀 Mise à jour ${BOT_VERSION} - "Un panel plus clair et plus sobre"`)
        .setDescription('Le panel change de look : un accueil qui montre tout de suite ce qui compte, une navigation plus claire et une recherche pour aller droit au but.')
        .setColor(0x5865f2)
        .setThumbnail(client.user?.displayAvatarURL() || null)
        .addFields(
            {
                name: '🏠 Un nouvel accueil',
                value:
                    '• Le cours en cours ou le prochain, avec le temps qu\'il reste.\n' +
                    '• Ta journée en frise, tes échéances et les cinq prochains jours.\n' +
                    '• Quatre chiffres : ta moyenne, tes absences non justifiées, tes projets en cours et tes cours à venir.\n' +
                    '• Un onglet resté ouvert se remet à l\'heure quand tu y reviens.',
            },
            {
                name: '🧭 Navigation',
                value:
                    '• Sur ordinateur, un menu à gauche rangé par thème ; sur téléphone, une barre en bas et un menu « Plus ».\n' +
                    '• « Aller à… » (Ctrl K ou `/`) trouve une page, un cours, un rendu, une note ou un document en tapant quelques lettres.',
            },
            {
                name: '🎨 Un style plus sobre',
                value:
                    '• Le même style partout : agenda, notes, projets, absences, documents, annuaire, profil et connexion.\n' +
                    '• Plus compact sur ordinateur, avec de grandes zones à toucher sur téléphone.\n' +
                    '• Thèmes clair et sombre, contrastes vérifiés.',
            },
            {
                name: '🌐 Le panel étudiant',
                value:
                    '• Connecté au bot ? Le bouton « Ouvrir le panel » de `/panel` t\'y fait entrer sans mot de passe.\n' +
                    '• Service non officiel, sans lien avec MyGES ni le Réseau GES.' +
                    (panelLink ? `\n• Accès : ${panelLink}` : ''),
            },
            {
                name: '✅ Aucune action requise',
                value: '• Tes alertes, ton abonnement calendrier et ta connexion restent tels quels.',
            }
        )
        .setFooter({ text: "Merci d'utiliser MyGes Bot ! 🎓" })
        .setTimestamp();
}
