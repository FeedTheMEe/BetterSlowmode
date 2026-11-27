/*
 * This file is part of BetterSlowmode.
 * Copyright (C) 2020, 2021, 2022, 2024 Alejandro Ramos
 *
 * BetterSlowmode is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * BetterSlowmode is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with BetterSlowmode.  If not, see <https://www.gnu.org/licenses/>.
 */

import Discord from "discord.js";
import { REST } from "@discordjs/rest";
import { Routes } from "discord-api-types/rest/v9";

import config from "../config/config.json" with { type: "json" };
import Database from "./Database.js";
import Help from "./Commands/Help.js";
import Info from "./Commands/Info.js";
import Remove from "./Commands/Remove.js";
import Reset from "./Commands/Reset.js";
import Set from "./Commands/Set.js";
import Status from "./Commands/Status.js";

const client = new Discord.Client({
    intents: [Discord.Intents.FLAGS.GUILDS, Discord.Intents.FLAGS.GUILD_MESSAGES],
    makeCache: Discord.Options.cacheWithLimits(Discord.Options.defaultMakeCacheSettings),
    sweepers: {
        ...Discord.Options.defaultSweeperSettings,
        messages: { // 30 second message cache
            lifetime: 30,
            interval: 60
        }
    }
});
let database;
let ready = false;

let commands;
let helpCommand;

process.on("SIGINT", shutDownBot);
process.on("SIGTERM", shutDownBot);

client.on("ready", async () => {
    console.log(`Logged in as ${client.user.tag}`);

    database = new Database(config["database-url"]);
    commands = [
        new Info(client.user.id, config["support-code"]),
        new Remove(client.user.id, database),
        new Reset(client.user.id, database),
        new Set(client.user.id, database),
        new Status(client.user.id, database)
    ];
    helpCommand = new Help(client.user.id, commands);
    commands.splice(0, 0, helpCommand);

    return Promise.all([initializeDB(client, database), initializeSlashCommands(client, config, commands)]).then(() => {
        client.user.setActivity("/help for help!")
        ready = true;
        console.log("Bot is ready!");
    });
});

client.on("interactionCreate", async (interaction) => {
    if (!interaction.guild) {
        if (interaction.commandName !== "help" && interaction.commandName !== "info") {
            return interaction.reply({
                content: "This command can only be used in a server."
            });
        }
    }
    for (const command of commands) {
        if (command.getName() === interaction.commandName) {
            return command.slashCommand(interaction);
        }
    }
});

/**
 * Remove expired slowmodes and information about servers/channels we no longer have access to from the database.
 *
 * @param {Discord.Client} client
 * @param {Database} database
 * @returns {Promise<void>}
 */
async function initializeDB(client, database) {
    const serverIDs = Array.from(client.guilds.cache.keys());
    const channelIDs = Array.from(client.channels.cache.filter(channel => channel.type === "GUILD_TEXT").keys());

    await database.initialize();
    const [deleted, expired] = await database.sanitizeDatabase(serverIDs, channelIDs);
    console.log(`Init: Deleted channels: ${deleted}`);
    console.log(`Init: Expired slowmodes: ${expired}`);
}

/**
 * Register Discord slash commands using Command#getSlashCommand()
 *
 * @param {Discord.Client} client
 * @param {config} config
 * @param {[Command]} commands
 * @returns {Promise<void>}
 */
async function initializeSlashCommands(client, config, commands) {
    const slashCommands = [];
    for (const command of commands) {
        const slashCommand = command.getSlashCommand();
        slashCommand.name = command.getName();
        slashCommands.push(slashCommand);
    }
    const rest = new REST({ version: '9' }).setToken(config["bot-token"]);
    try {
        console.log("Reloading slash commands.");
        await rest.put(Routes.applicationCommands(client.user.id), { body : slashCommands });
        console.log("Successfully reloaded slash commands.");
    } catch (error) {
        console.log(error);
        shutDownBot("Slash command registration error.");
    }
}

function shutDownBot(signal) {
    console.log("Bot has received " + signal + ", shutting down.");
    database.shutDown().then(() => {
        console.log("Database shut down. Bot shutting down now!");

        client.destroy();
        process.exit(0);
    })
}

client.on("guildDelete", async (guild) => {
    if (!ready) {
        return;
    }

    await database.removeServer(guild.id);
});

client.on("channelDelete", async (channel) => {
    if (!ready) {
        return;
    }

    if (channel.type !== "GUILD_TEXT") {
        return; // we only manage guild text channels
    }
    await database.removeChannel(channel.id);
});

const channelLocks = new Map();

async function withChannelLock(channelID, fn) {
    const previous = channelLocks.get(channelID) ?? Promise.resolve();
    let release;
    const current = previous.then(() => new Promise(resolve => release = resolve));
    channelLocks.set(channelID, current);
    await previous;
    try {
        return await fn();
    } finally {
        release();
        if (channelLocks.get(channelID) === current) {
            channelLocks.delete(channelID);
        }
    }
}

client.on("messageCreate", async (message) => {
    if (!ready) {
        return;
    }

    // don't respond to bots
    if (message.author.bot) {
        if (message.webhookId) {
            console.log(`[slowmode] ignored webhook message ch=${message.channel.id} webhook=${message.webhookId} name="${message.author.username}"`);
        }
        return;
    }
    // bot does not handle dm messages yet
    if (message.guild === null) {
        return;
    }

    const authorID = message.author.id;
    const channel = message.channel;
    const channelID = channel.id;

    const nextAllowedMs = await withChannelLock(channelID, async () => {
        const channelData = await database.getChannel(channelID);
        if (channelData === null) {
            return null;
        }
        const logPrefix = `[slowmode] ch=${channelID} user=${authorID} (${message.author.tag}) msg=${message.id}`;
        if (!channelData.subjectToSlowmode(message.member, channel)) {
            console.log(`${logPrefix} -> EXEMPT (owner / excluded / has Manage Messages, Manage Channels or Admin)`);
            return null;
        }
        const messageTimestamp = message.createdTimestamp;
        const userTimestamp = channelData.getUserTime(authorID); // -1 if the user has no cooldown entry
        const cooldownEndMs = userTimestamp + (channelData.getLength() * 1000);

        const allowed = userTimestamp === -1 || messageTimestamp >= cooldownEndMs;
        console.log(`${logPrefix} msgTime=${new Date(messageTimestamp).toISOString()} lastTime=${userTimestamp === -1 ? "none" : new Date(userTimestamp).toISOString()}`
            + ` length=${channelData.getLength()}s serverClockSkew=${Date.now() - messageTimestamp}ms -> ${allowed ? "ALLOW" : "BLOCK"}`);

        if (allowed) {
            channelData.addUser(authorID, messageTimestamp);
            await database.setChannel(channelData);
            return null;
        }
        return cooldownEndMs;
    });

    if (nextAllowedMs !== null) {
        if (!message.guild.members.me.permissionsIn(message.channel).has(Discord.Permissions.FLAGS.MANAGE_MESSAGES)) {
            await sendMessage(message.channel, "Error: Could not delete message because BetterSlowmode does not have the \"Manage Messages\" permission in this channel." +
                "\nBetterSlowmode needs the \"Manage Messages\" and \"Send Messages\" permissions to function." +
                "\nIf you want to remove the slowmode, use: `/remove`. Use `/help` for help.");
        } else {
            try {
                await message.delete();
            } catch (e) {
                // 10008 = Unknown Message (really really already deleted). Anything else means the message may still be there
                console.error(`[slowmode] delete failed for msg=${message.id} code=${e.code} status=${e.httpStatus} name=${e.name}: ${e.message}`);
            }
            const nextTimeSec = Math.ceil(nextAllowedMs / 1000);

            try {
                await sendMessage(message.channel, `Please slow down <@${authorID}>! This channel has a slowmode enabled, you can send your next message in <t:${nextTimeSec}:R>`);
            } catch (e) {
                console.error("Error: Attempted to send message in a channel where the bot lacks permissions.");
                console.error(e);
            }
        }
        return;
    }
});


/**
 * Sends a plain-text message in a channel, if the bot has permission to.
 *
 * @param {Discord.TextChannel} channel The channel to send the message in.
 * @param {string} message The message to send.
 * @returns {Promise<Discord.Message | undefined>} The sent message.
 */
async function sendMessage(channel, message) {
    if (channel.guild.members.me.permissionsIn(channel).has(Discord.Permissions.FLAGS.SEND_MESSAGES)) {
        return channel.send(message);
    }
}

client.login(config["bot-token"]);
