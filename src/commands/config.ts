import {
    ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelSelectMenuBuilder, ChannelType,
    EmbedBuilder, Guild, InteractionContextType, MessageFlags,
    PermissionFlagsBits, PermissionsBitField, SlashCommandBuilder,
} from 'discord.js';
import { Command, CommandInteraction } from '../core/command';
import { accountState, getGuildConfig, loadData, saveData } from '../core/store';
import { publishHub, removeHub } from '../core/hub';
import { isBotOwner } from '../config';
import { limitLifetime } from '../utils/collector';
import { log, logError } from '../utils/logger';

// Droits nécessaires au bot dans un salon pour y poster alertes et annonces.
const REQUIRED_PERMS = [
    { flag: PermissionFlagsBits.ViewChannel, label: 'Voir le salon' },
    { flag: PermissionFlagsBits.SendMessages, label: 'Envoyer des messages' },
    { flag: PermissionFlagsBits.EmbedLinks, label: 'Intégrer des liens' },
];

/** Droits manquants au bot dans ce salon (liste vide si tout va bien). */
async function missingPerms(guild: Guild, channelId: string): Promise<string[]> {
    const channel = await guild.channels.fetch(channelId).catch(() => null);
    if (!channel) return ['salon introuvable'];
    const me = guild.members.me ?? (await guild.members.fetchMe().catch(() => null));
    const perms = me ? channel.permissionsFor(me) : null;
    if (!perms) return ['droits illisibles'];
    return REQUIRED_PERMS.filter((p) => !perms.has(p.flag)).map((p) => p.label);
}

/** Administrateur du serveur ou propriétaire du bot. */
export function mayConfigure(permissions: Pick<PermissionsBitField, 'has'> | null, userId: string): boolean {
    return !!permissions?.has(PermissionFlagsBits.Administrator) || isBotOwner(userId);
}

const command: Command = {
    data: new SlashCommandBuilder()
        .setName('config')
        .setDescription('Configurer le bot pour ce serveur (réservé aux administrateurs)')
        // Pas de permission par défaut côté Discord : elle masquerait la commande
        // au propriétaire du bot lorsqu'il n'est pas admin du serveur. Le contrôle
        // (administrateur OU propriétaire) est fait à l'exécution, ci-dessous.
        .setContexts(InteractionContextType.Guild),

    execute: async (interaction: CommandInteraction) => {
        if (!interaction.inCachedGuild()) {
            return interaction.reply({ content: "❌ Cette commande s'utilise uniquement sur un serveur où le bot est présent.", flags: MessageFlags.Ephemeral });
        }

        const isAdmin = interaction.memberPermissions.has(PermissionFlagsBits.Administrator);
        const ownerOverride = !isAdmin && isBotOwner(interaction.user.id);
        if (!isAdmin && !ownerOverride) {
            return interaction.reply({ content: '⛔ Seuls les **administrateurs** du serveur peuvent configurer le bot.', flags: MessageFlags.Ephemeral });
        }

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const guild = interaction.guild;
        const guildId = guild.id;
        const adminId = interaction.user.id;
        if (ownerOverride) log('CONFIG', `${guild.name} : accès propriétaire du bot (${interaction.user.tag}, non admin)`);

        // Construit le panneau (embed + contrôles) à partir de la config enregistrée.
        const render = async () => {
            const data = loadData();
            const cfg = getGuildConfig(data, guildId);

            // Le compte de référence ne peut être que celui de l'admin qui configure :
            // désigner le compte d'un tiers exposerait ses données sans son accord.
            const adminHasAccount = !!data.users[adminId];
            const isSelfRef = cfg.referenceUserId === adminId;

            const refState = cfg.referenceUserId ? accountState(cfg.referenceUserId) : 'absent';
            const refStatus = cfg.referenceUserId
                ? `<@${cfg.referenceUserId}> ${{
                    ok: '✅ connecté',
                    refused: '⚠️ mot de passe refusé par MyGES (refaire `/login`)',
                    absent: '⚠️ non connecté (`/login` requis)',
                }[refState]}`
                : '*non défini*';

            const complete = cfg.announcementChannelId && cfg.referenceUserId;
            const ready = complete && refState === 'ok';

            // Un salon où le bot ne peut pas écrire fait échouer les alertes en
            // silence : on le signale dès la configuration.
            const channelValue = async (id?: string) => {
                if (!id) return '*non défini*';
                const missing = await missingPerms(guild, id);
                return missing.length ? `<#${id}>\n⚠️ Droits manquants pour le bot : ${missing.join(', ')}` : `<#${id}>`;
            };

            const embed = new EmbedBuilder()
                .setTitle('⚙️ Configuration du bot')
                .setDescription(`Réglages propres à **${guild.name}**.\nChaque serveur a sa propre configuration.`)
                .setColor(ready ? 0x2ecc71 : 0xe67e22)
                .addFields(
                    { name: '📢 Salon des alertes projets', value: await channelValue(cfg.announcementChannelId) },
                    { name: '🚀 Salon des mises à jour', value: await channelValue(cfg.updateChannelId) },
                    { name: '👤 Compte MyGes de référence', value: refStatus },
                    {
                        name: '🧭 Tableau de bord',
                        value: (cfg.hubChannelId && cfg.hubMessageId
                            ? `${await channelValue(cfg.hubChannelId)}\n[Voir le message](https://discord.com/channels/${guildId}/${cfg.hubChannelId}/${cfg.hubMessageId})`
                            : '*non publié*') +
                            '\nUn message à boutons : les étudiants se connectent et consultent agenda, notes ou panel sans taper de commande. ' +
                            'Choisir un salon le publie en bas (le précédent est retiré). Conseil : un salon où les membres ne peuvent pas écrire, pour qu\'il reste visible.',
                    },
                    {
                        name: '📊 État',
                        value: ready
                            ? '✅ Les alertes projets sont actives sur ce serveur.'
                            : complete
                            ? '⏸️ Les alertes projets sont **en pause** : le compte de référence doit refaire `/login`, ou un administrateur connecté peut désigner le sien.'
                            : "⚠️ Il faut **un salon d'alertes** ET **un compte de référence** pour activer les alertes.",
                    }
                );

            if (!adminHasAccount) {
                embed.addFields({
                    name: '❗ Connexion requise',
                    value: "Tu dois d'abord te connecter avec `/login` pour pouvoir définir **ton** compte comme référence.",
                });
            }

            embed.setFooter({
                text: ownerOverride
                    ? 'Accès propriétaire du bot · seul ton propre compte peut servir de référence.'
                    : 'Confidentialité : seul ton propre compte peut servir de référence.',
            });

            // Sélecteur : salon des alertes projets
            const announceRow = new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(
                new ChannelSelectMenuBuilder()
                    .setCustomId('cfg_announce')
                    .setPlaceholder('📢 Choisir le salon des alertes projets')
                    .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
            );

            // Sélecteur : salon des mises à jour
            const updateRow = new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(
                new ChannelSelectMenuBuilder()
                    .setCustomId('cfg_update')
                    .setPlaceholder('🚀 Choisir le salon des mises à jour')
                    .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
            );

            // Sélecteur : salon du tableau de bord (choisir le même salon le republie en bas)
            const hubRow = new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(
                new ChannelSelectMenuBuilder()
                    .setCustomId('cfg_hub')
                    .setPlaceholder('🧭 Publier le tableau de bord dans…')
                    .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
            );

            const buttonRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
                new ButtonBuilder()
                    .setCustomId('cfg_ref_self')
                    .setLabel(isSelfRef ? '✅ Ton compte est la référence' : '👤 Utiliser mon compte comme référence')
                    .setStyle(isSelfRef ? ButtonStyle.Secondary : ButtonStyle.Primary)
                    .setDisabled(!adminHasAccount || isSelfRef),
                new ButtonBuilder().setCustomId('cfg_hub_remove').setLabel('🗑️ Retirer le tableau de bord').setStyle(ButtonStyle.Secondary)
                    .setDisabled(!cfg.hubMessageId),
                new ButtonBuilder().setCustomId('cfg_reset').setLabel('Réinitialiser').setStyle(ButtonStyle.Danger),
                new ButtonBuilder().setCustomId('cfg_done').setLabel('Terminer').setStyle(ButtonStyle.Success)
            );

            return { embeds: [embed], components: [announceRow, updateRow, hubRow, buttonRow] };
        };

        const msg = await interaction.editReply(await render());
        const collector = msg.createMessageComponentCollector({ time: 300_000 });
        limitLifetime(collector);

        collector.on('collect', async (i) => {
            try {
                if (i.user.id !== interaction.user.id) {
                    await i.reply({ content: "Ce panneau ne t'appartient pas.", flags: MessageFlags.Ephemeral });
                    return;
                }
                // Le panneau reste ouvert plusieurs minutes : un admin rétrogradé entre-temps
                // ne doit pas pouvoir continuer à s'en servir.
                if (!mayConfigure(i.memberPermissions, i.user.id)) {
                    collector.stop('revoked');
                    await i.reply({ content: '⛔ Tu n\'es plus administrateur de ce serveur.', flags: MessageFlags.Ephemeral });
                    return;
                }
                collector.resetTimer();

                if (i.isButton() && i.customId === 'cfg_done') {
                    collector.stop('done');
                    await i.update({ content: '✅ Configuration enregistrée.', embeds: [], components: [] });
                    return;
                }

                // Certaines actions (amorçage des projets) appellent l'API MyGes et
                // peuvent dépasser les 3 s : on acquitte l'interaction d'abord.
                await i.deferUpdate();

                const data = loadData();
                const cfg = getGuildConfig(data, guildId);
                const by = `par ${i.user.tag}${ownerOverride ? ' [propriétaire]' : ''}`;

                if (i.isChannelSelectMenu()) {
                    if (i.customId === 'cfg_announce') {
                        cfg.announcementChannelId = i.values[0];
                        log('CONFIG', `${guild.name} : salon alertes = ${i.values[0]} (${by})`);
                    } else if (i.customId === 'cfg_update') {
                        cfg.updateChannelId = i.values[0];
                        log('CONFIG', `${guild.name} : salon MAJ = ${i.values[0]} (${by})`);
                    } else if (i.customId === 'cfg_hub') {
                        const missing = await missingPerms(guild, i.values[0]);
                        const failure = missing.length ? `droits manquants pour le bot : ${missing.join(', ')}` : await publishHub(guild, cfg, i.values[0]);
                        if (failure) await i.followUp({ content: `❌ Tableau de bord non publié dans <#${i.values[0]}> : ${failure}.`, flags: MessageFlags.Ephemeral });
                        else log('CONFIG', `${guild.name} : tableau de bord publié dans ${i.values[0]} (${by})`);
                    }
                } else if (i.isButton() && i.customId === 'cfg_ref_self') {
                    // Uniquement son propre compte : aucune donnée d'un tiers ne peut
                    // être exposée par un administrateur.
                    if (!data.users[i.user.id]) {
                        await i.followUp({ content: '❌ Connecte-toi d\'abord avec `/login`.', flags: MessageFlags.Ephemeral });
                        return;
                    }
                    // Ses projets existants ne sont pas des nouveautés : le prochain cycle les
                    // marquera comme vus. Lire ici ferait annoncer tout l'historique si MyGes
                    // était indisponible à cet instant précis.
                    if (cfg.referenceUserId !== i.user.id) cfg.projectsSeeded = false;
                    cfg.referenceUserId = i.user.id;
                    delete cfg.referenceIssue;
                    log('CONFIG', `${guild.name} : compte de référence = ${i.user.id} (son propre compte)`);
                } else if (i.isButton() && i.customId === 'cfg_hub_remove') {
                    await removeHub(i.client, cfg);
                    log('CONFIG', `${guild.name} : tableau de bord retiré (${by})`);
                } else if (i.isButton() && i.customId === 'cfg_reset') {
                    // On repart d'une config vierge pour ce serveur uniquement : le
                    // tableau de bord, qui n'y serait plus rattaché, est retiré aussi.
                    await removeHub(i.client, cfg);
                    data.guilds[guildId] = { knownProjectIds: [] };
                    log('CONFIG', `${guild.name} : configuration réinitialisée (${by})`);
                }

                saveData(data);
                await interaction.editReply(await render());
            } catch (e) {
                logError('CONFIG', `${guild.name} : mise à jour du panneau impossible :`, e);
            }
        });

        collector.on('end', async (_collected, reason) => {
            if (reason === 'done') return; // panneau déjà refermé par « Terminer »
            // Panneau expiré : les contrôles ne répondraient plus, on les retire.
            await interaction.editReply({ components: [] }).catch(() => {});
        });
    },
};

export default command;
