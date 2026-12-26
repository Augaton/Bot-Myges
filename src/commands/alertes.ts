import {
    ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType, EmbedBuilder,
    MessageFlags, SlashCommandBuilder,
} from 'discord.js';
import { Command, CommandInteraction } from '../core/command';
import { getUserAlerts, hasAccount, loadData, saveData } from '../core/store';
import { limitLifetime } from '../utils/collector';
import { sendDM } from '../utils/dm';
import { log, logError } from '../utils/logger';
import { noSessionReply } from '../utils/replies';

const command: Command = {
    data: new SlashCommandBuilder()
        .setName('alertes')
        .setDescription('Gérer tes alertes en MP : notes, absences, rendus, agenda, supports, vie de l\'école, matin'),

    execute: async (interaction: CommandInteraction) => {
        const userId = interaction.user.id;
        if (!hasAccount(userId)) {
            return interaction.reply({ ...noSessionReply(interaction.user.id), flags: MessageFlags.Ephemeral });
        }
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const view = () => {
            const alerts = getUserAlerts(loadData(), userId);
            const embed = new EmbedBuilder()
                .setTitle('🔔 Tes alertes en MP')
                .setDescription(alerts.dmClosed
                    ? '⚠️ **Mon dernier MP n\'a pas pu t\'être remis** : tes messages privés sont fermés. En attendant, je ne regarde MyGES qu\'une fois par jour. Ouvre-les, puis clique sur « Tester les MP ».'
                    : 'Je t\'écris en message privé, à toi seul.')
                .setColor(0x5865f2)
                .addFields(
                    {
                        name: '📝 Nouvelles notes',
                        value: alerts.grades
                            ? '✅ Activées : un MP dès qu\'une note apparaît sur MyGes (vérifié toutes les heures).'
                            : '❌ Désactivées',
                    },
                    {
                        name: '🚫 Nouvelles absences',
                        value: alerts.absences
                            ? '✅ Activées : un MP dès qu\'une absence est enregistrée sur MyGes (vérifié toutes les heures).'
                            : '❌ Désactivées',
                    },
                    {
                        name: '⏰ Rappels de rendus et d\'examens',
                        value: alerts.reminders
                            ? '✅ Activés : un MP la veille (24 h avant) et 2 h avant chaque échéance de projet ou de TP, et une semaine avant si tu n\'as pas encore de groupe. Pour tes examens, un MP une semaine avant, puis la veille.'
                            : '❌ Désactivés',
                    },
                    {
                        name: '🗓️ Changements d\'agenda',
                        value: alerts.agenda
                            ? '✅ Activés : un MP si un cours de la semaine à venir est annulé, déplacé, ajouté ou change de salle (vérifié toutes les heures).'
                            : '❌ Désactivés',
                    },
                    {
                        name: '📚 Nouveaux supports de cours',
                        value: alerts.documents
                            ? '✅ Activés : un MP le soir si un fichier a été déposé dans une de tes matières (vérifié une fois par jour, après 18 h).'
                            : '❌ Désactivés',
                    },
                    {
                        name: '🎉 Événements et actualités de l\'école',
                        value: alerts.events
                            ? '✅ Activés : un MP le soir si un événement ou une actualité est publié, et un rappel avant la fin des inscriptions (vérifié une fois par jour, après 18 h).'
                            : '❌ Désactivés',
                    },
                    {
                        name: '☀️ Programme du matin',
                        value: alerts.digest
                            ? '✅ Activé : chaque matin vers 7 h, un MP avec tes cours du jour.'
                            : '❌ Désactivé',
                    },
                    {
                        name: '🌙 Silence la nuit',
                        value: alerts.quiet
                            ? '✅ Activé : de 22 h à 7 h, seuls les rappels de rendus partent. Le reste attend le matin.'
                            : '❌ Désactivé : une note publiée à 3 h du matin t\'est annoncée dans l\'heure.',
                    },
                )
                .setFooter({ text: 'Rien reçu ? Vérifie que tu acceptes les MP des membres du serveur.' });

            const toggle = (id: string, on: boolean, icon: string, what: string) => new ButtonBuilder()
                .setCustomId(id)
                .setLabel(`${icon} ${on ? 'Désactiver' : 'Activer'} ${what}`)
                .setStyle(on ? ButtonStyle.Secondary : ButtonStyle.Success);
            const toggles = new ActionRowBuilder<ButtonBuilder>().addComponents(
                toggle('alert_grades', alerts.grades, '📝', 'les notes'),
                toggle('alert_absences', alerts.absences, '🚫', 'les absences'),
                toggle('alert_reminders', alerts.reminders, '⏰', 'les rappels'),
                toggle('alert_agenda', alerts.agenda, '🗓️', 'l\'agenda'),
                toggle('alert_digest', alerts.digest, '☀️', 'le matin'),
            );
            // Cinq boutons par rangée au plus : les suivants passent sur la seconde.
            const more = new ActionRowBuilder<ButtonBuilder>().addComponents(
                toggle('alert_documents', alerts.documents, '📚', 'les supports'),
                toggle('alert_events', alerts.events, '🎉', 'l\'école'),
                toggle('alert_quiet', alerts.quiet, '🌙', 'le silence la nuit'),
                new ButtonBuilder().setCustomId('alert_test').setLabel('📨 Tester les MP').setStyle(ButtonStyle.Primary),
            );
            return { embeds: [embed], components: [toggles, more] };
        };

        const msg = await interaction.editReply(view());
        const collector = msg.createMessageComponentCollector({ componentType: ComponentType.Button, time: 300_000 });
        limitLifetime(collector);

        collector.on('collect', async (i) => {
            try {
                if (i.user.id !== userId) {
                    await i.reply({ content: "Ce panneau ne t'appartient pas.", flags: MessageFlags.Ephemeral });
                    return;
                }
                collector.resetTimer();

                if (i.customId === 'alert_test') {
                    await i.deferUpdate();
                    const result = await sendDM(i.client, userId, { content: '✅ Test réussi : tu recevras bien tes alertes ici.' });
                    // MP rouverts : les alertes reprennent leur rythme normal (voir UserAlerts.dmClosed).
                    const data = loadData();
                    if (result === 'sent' && data.users[userId] && data.alerts[userId]?.dmClosed) {
                        delete data.alerts[userId].dmClosed;
                        saveData(data);
                        await i.editReply(view());
                    }
                    await i.followUp({
                        content: result === 'sent'
                            ? '📨 MP envoyé, regarde tes messages privés !'
                            : result === 'closed'
                                ? "❌ Impossible de t'écrire en MP. Active « Messages privés » dans les paramètres de confidentialité du serveur, puis réessaie."
                                : '⚠️ Discord n\'a pas pu remettre le MP pour le moment. Réessaie dans un instant.',
                        flags: MessageFlags.Ephemeral,
                    });
                    return;
                }

                const data = loadData();
                if (!data.users[userId]) {
                    await i.update({ content: "❌ Tu n'es plus connecté.", embeds: [], components: [] });
                    return;
                }
                const alerts = getUserAlerts(data, userId);
                if (i.customId === 'alert_grades') {
                    alerts.grades = !alerts.grades;
                    // Notes oubliées à la désactivation : à la réactivation, celles
                    // parues entre-temps sont mémorisées sans t'inonder de MP.
                    if (!alerts.grades) {
                        delete alerts.knownGrades;
                        delete alerts.gradesYear;
                    }
                } else if (i.customId === 'alert_absences') {
                    alerts.absences = !alerts.absences;
                    // Même logique que les notes.
                    if (!alerts.absences) {
                        delete alerts.knownAbsences;
                        delete alerts.absencesYear;
                    }
                } else if (i.customId === 'alert_reminders') {
                    alerts.reminders = !alerts.reminders;
                } else if (i.customId === 'alert_agenda') {
                    alerts.agenda = !alerts.agenda;
                    // Même logique que les notes : à la réactivation, l'agenda est
                    // relu sans signaler ce qui a changé entre-temps.
                    if (!alerts.agenda) delete alerts.agendaSnapshot;
                } else if (i.customId === 'alert_digest') {
                    alerts.digest = !alerts.digest;
                } else if (i.customId === 'alert_documents') {
                    alerts.documents = !alerts.documents;
                    // Même logique que les notes.
                    if (!alerts.documents) {
                        delete alerts.documentsSnapshot;
                        delete alerts.documentsCheckedOn;
                    }
                } else if (i.customId === 'alert_events') {
                    alerts.events = !alerts.events;
                    // Même logique que les notes.
                    if (!alerts.events) {
                        delete alerts.eventsSnapshot;
                        delete alerts.eventsCheckedOn;
                        delete alerts.newsSnapshot;
                        delete alerts.newsCheckedOn;
                    }
                } else if (i.customId === 'alert_quiet') {
                    alerts.quiet = !alerts.quiet;
                }
                saveData(data);
                const state = (on: boolean) => (on ? 'on' : 'off');
                log('ALERTES', `${userId} : notes ${state(alerts.grades)}, absences ${state(alerts.absences)}, rappels ${state(alerts.reminders)}, agenda ${state(alerts.agenda)}, supports ${state(alerts.documents)}, événements ${state(alerts.events)}, matin ${state(alerts.digest)}, silence la nuit ${state(alerts.quiet)}`);
                await i.update(view());
            } catch (e) {
                logError('ALERTES', 'Mise à jour du panneau impossible :', e);
            }
        });

        collector.on('end', async () => {
            await interaction.editReply({ components: [] }).catch(() => {});
        });
    },
};

export default command;
