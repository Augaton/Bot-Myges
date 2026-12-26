import { Client, EmbedBuilder } from 'discord.js';
import { getCurrentYearFor, getProjects } from '../core/mygesData';
import { Credentials, getGuildConfig, getSession, GuildConfig, hasAccount, loadData, saveData } from '../core/store';
import { discordDeadline, getNextStep, snippet } from '../utils/format';
import { log, logError } from '../utils/logger';
import { md } from '../utils/markdown';

// Garde-fou anti-chevauchement, partagé par TOUS les appelants (tâche horaire
// et déclenchement après un /login). Deux passes concurrentes liraient chacune
// saved_data.json puis le réécriraient : la dernière écrasant la première, des
// identifiants ou des projets déjà annoncés seraient perdus.
let running = false;

/** Point d'entrée à utiliser partout : n'exécute jamais deux cycles en parallèle. */
export async function runProjectCheck(client: Client) {
    if (running) {
        log('PROJET', 'Cycle précédent encore en cours, vérification ignorée.');
        return;
    }
    running = true;
    try {
        await checkNewProjects(client);
    } catch (e) {
        logError('PROJET', 'Cycle de vérification en échec :', e);
    } finally {
        running = false;
    }
}

// Mot de passe refusé : un seul refus peut venir d'une panne de MyGES. Il est réessayé le
// lendemain (voir core/store) ; ce deuxième refus le confirme.
const CONFIRMED_REFUSAL_MS = 20 * 60 * 60 * 1000;
const refusalConfirmed = (creds: Credentials | undefined) =>
    !!creds?.refusedAt && (creds.retriedAt ?? 0) - creds.refusedAt >= CONFIRMED_REFUSAL_MS;

/**
 * Dit une fois, dans le salon des alertes, que les annonces sont en pause : sinon personne ne
 * remarque un silence. Sans nommer le compte de référence, le salon est public.
 */
async function announcePause(client: Client, guildId: string, cfg: GuildConfig, reason: string) {
    const channel = await client.channels.fetch(cfg.announcementChannelId!).catch(() => null);
    if (!channel?.isSendable()) {
        logError('PROJET', `Serveur ${guildId} : salon d'alertes ${cfg.announcementChannelId} introuvable ou inaccessible.`);
        return;
    }
    try {
        await channel.send({
            embeds: [new EmbedBuilder()
                .setTitle('⏸️ Annonces de projets en pause')
                .setColor(0xffa500)
                .setDescription(`${reason} Les nouveaux projets ne sont plus annoncés ici.\nPour relancer : un administrateur fait \`/login\`, puis désigne son compte dans \`/config\`.`)],
            allowedMentions: { parse: [] },
        });
    } catch (e) {
        logError('PROJET', `Serveur ${guildId} : message de pause impossible :`, e);
        return; // réessayé au prochain cycle
    }
    cfg.referenceIssue = 'told';
    saveData();
    log('PROJET', `Serveur ${guildId} : annonces en pause, signalé dans le salon.`);
}

// --- ALERTE PROJETS ---
// Pour chaque serveur configuré, on annonce les nouveaux projets du compte de
// référence dans son salon d'alertes. Les serveurs partageant le même compte de
// référence sont regroupés : une seule requête API sert à tous.
export async function checkNewProjects(client: Client) {
    const data = loadData();
    const guildIds = Object.keys(data.guilds);

    // 1. Regroupement des serveurs par compte de référence.
    const guildsByUser = new Map<string, string[]>();
    for (const guildId of guildIds) {
        const cfg = getGuildConfig(data, guildId);

        if (cfg.announcementChannelId && !cfg.referenceUserId && cfg.referenceIssue === 'lost') {
            await announcePause(client, guildId, cfg, 'Le compte de référence s\'est déconnecté du bot.');
            continue;
        }
        if (!cfg.announcementChannelId || !cfg.referenceUserId) {
            log('PROJET', `Serveur ${guildId} : configuration incomplète (/config), ignoré.`);
            continue;
        }
        if (!hasAccount(cfg.referenceUserId)) {
            log('PROJET', `Serveur ${guildId} : compte de référence ${cfg.referenceUserId} non connecté, ignoré.`);
            continue;
        }

        const list = guildsByUser.get(cfg.referenceUserId) ?? [];
        list.push(guildId);
        guildsByUser.set(cfg.referenceUserId, list);
    }

    log('PROJET', `Vérification lancée · ${guildIds.length} serveur(s) enregistré(s) · ${guildsByUser.size} compte(s) de référence à interroger`);

    // 2. Une requête API par compte de référence (et non par serveur).
    let detected = 0;
    let firstCall = true;
    for (const [userId, guilds] of guildsByUser) {
        // Temporisation uniquement ENTRE deux appels API réels.
        if (!firstCall) await new Promise((r) => setTimeout(r, 5000));
        firstCall = false;

        const token = await getSession(userId);
        if (!token) {
            log('PROJET', `Compte ${userId} : session MyGes indisponible, vérification reportée.`);
            for (const guildId of refusalConfirmed(data.users[userId]) ? guilds : []) {
                const cfg = getGuildConfig(data, guildId);
                if (cfg.referenceIssue !== 'told') await announcePause(client, guildId, cfg, 'MyGES refuse le mot de passe du compte de référence.');
            }
            continue;
        }
        // Le compte lit de nouveau MyGES : une prochaine pause sera signalée à son tour.
        for (const guildId of guilds) {
            const cfg = getGuildConfig(data, guildId);
            if (!cfg.referenceIssue) continue;
            delete cfg.referenceIssue;
            saveData(data);
        }
        let projects: any[];
        try {
            projects = await getProjects(userId, token, await getCurrentYearFor(userId, token));
        } catch (e) {
            logError('PROJET', `Compte ${userId} : récupération des projets impossible :`, e);
            continue;
        }
        log('PROJET', `Compte ${userId} : ${projects.length} projet(s) récupéré(s) · ${guilds.length} serveur(s) concerné(s)`);

        // 3. Diffusion sur chaque serveur, avec son propre historique.
        for (const guildId of guilds) {
            const cfg = getGuildConfig(data, guildId);
            // Première lecture pour ce compte de référence : l'historique n'est pas une nouveauté.
            if (!cfg.projectsSeeded) {
                const ids = projects.map((p) => p.project_id).filter((id) => id != null);
                cfg.knownProjectIds = [...new Set([...cfg.knownProjectIds, ...ids])];
                cfg.projectsSeeded = true;
                saveData(data);
                log('PROJET', `Serveur ${guildId} : ${ids.length} projet(s) existant(s) marqué(s) comme déjà vus.`);
                continue;
            }
            const channel = await client.channels.fetch(cfg.announcementChannelId!).catch(() => null);
            if (!channel?.isSendable()) {
                logError('PROJET', `Serveur ${guildId} : salon d'alertes ${cfg.announcementChannelId} introuvable ou inaccessible.`);
                continue;
            }

            for (const p of projects) {
                // On ignore les projets déjà annoncés ici ou sans identifiant fiable.
                if (p.project_id == null || cfg.knownProjectIds.includes(p.project_id)) continue;

                const nextStep = getNextStep(p);
                // Horodatage Discord : affiché dans le fuseau de chacun, pas celui du serveur.
                const dateStr = nextStep ? discordDeadline(nextStep.date) : 'Non définie';
                const typeStep = nextStep ? nextStep.type : 'Lancement';

                const embed = new EmbedBuilder()
                    .setTitle('🚨 NOUVEAU PROJET !')
                    .setDescription(`Nouveau projet en **${md(String(p.course_name ?? '')).slice(0, 1024)}**`)
                    .setColor(0xff0000)
                    .addFields(
                        { name: 'Nom', value: md(String(p.name || 'Sans titre')).slice(0, 1024), inline: true },
                        { name: `📅 ${typeStep}`.slice(0, 256), value: dateStr, inline: true },
                        { name: 'Objectif', value: md(snippet(p.project_teaching_goals, 500)).slice(0, 1024) || 'Voir MyGes' }
                    )
                    .setFooter({ text: 'Alerte MyGes' })
                    .setTimestamp();

                log('PROJET', `Serveur ${guildId} : nouveau détecté #${p.project_id} "${p.name}" (${p.course_name})`);
                try {
                    await channel.send({ embeds: [embed] });
                } catch (e) {
                    logError('PROJET', `Serveur ${guildId} : envoi de l'alerte #${p.project_id} impossible :`, e);
                    continue; // on n'enregistre pas : on réessaiera au prochain cycle
                }
                // On enregistre l'ID AVANT de continuer, pour ne jamais re-notifier
                // le même projet même en cas d'interruption ou d'erreur ultérieure.
                cfg.knownProjectIds.push(p.project_id);
                saveData(data);
                detected++;
                log('PROJET', `Serveur ${guildId} : annoncé + enregistré #${p.project_id} · ${cfg.knownProjectIds.length} connu(s)`);
            }
        }
    }
    log('PROJET', `Vérification terminée · ${detected} nouvelle(s) alerte(s) envoyée(s)`);
}
