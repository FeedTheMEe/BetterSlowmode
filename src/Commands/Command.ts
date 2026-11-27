/*
 * This file is part of BetterSlowmode.
 * Copyright (C) 2021, 2022, 2024 Alejandro Ramos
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


/**
 * Base class for all bot commands (like Set and Help), including all functions for handling slash commands,
 * with a few static functions that were useful to have.
 */
abstract class Command {
    /**
     * The Discord user ID of the bot.
     *
     * @protected
     */
    protected readonly id: Discord.Snowflake;

    /**
     * @param id The Discord user ID of the bot.
     * @protected
     */
    protected constructor(id: Discord.Snowflake) {
        this.id = id;
    }

    /**
     * @returns The name of the command used for the slash command.
     */
    public abstract getName(): string;

    /**
     * @returns The help message for this command.
     */
    public abstract getHelp(): string;

    /**
     * @returns The object to send the REST API to register the slash command.
     */
    public abstract getSlashCommand(): object;

    /**
     * Handles and responds to a user's slash command request.
     *
     * @param interaction The user's request through the slash command.
     */
    public abstract slashCommand(interaction: Discord.CommandInteraction): Promise<void>;

    /**
     * Converts a time given in seconds to years, days, hours, minutes, and seconds in a user-friendly format.
     *
     * @param totalSeconds A positive integer amount of seconds.
     *
     * @returns A string in the form: "1 hour, 23 minutes, 20 seconds".
     * @protected
     */
    protected static getPrettyTime(totalSeconds: number): string {
        const years = Math.floor(totalSeconds / 31536000);
        const days = Math.floor(totalSeconds % 31536000 / 86400);
        const hours = Math.floor(totalSeconds % 86400 / 3600);
        const minutes = Math.floor(totalSeconds % 3600 / 60);
        const seconds = totalSeconds % 60;

        let string = seconds > 0 ? `${seconds} second` + (seconds > 1 ? "s " : " ") : "";
        string = (minutes > 0 ? `${minutes} minute` + (minutes > 1 ? "s" : "") + (string.length > 0 ? ", " : " ") : "") + string;
        string = (hours > 0 ? `${hours} hour` + (hours > 1 ? "s" : "") + (string.length > 0 ? ", " : " ") : "") + string;
        string = (days > 0 ? `${days} day` + (days > 1 ? "s" : "") + (string.length > 0 ? ", " : " ") : "") + string;
        string = (years > 0 ? `${years} year` + (years > 1 ? "s" : "") + (string.length > 0 ? ", " : " ") : "") + string;

        return string;
    }

    /**
     * Checks if the user and the bot have permission to use a command in this channel.
     *
     * @param author The user whose permissions are being checked.
     * @param channel The channel to check permissions in.
     * @param userPermissions Map of <Permission, User-friendly permission name> with the permissions the user requires.
     * @param botPermissions Map of <Permission, User-friendly permission name> with the permissions the bot requires.
     *
     * @returns A user-friendly list of required user/bot permissions that are missing, or an empty string if the requirements are met.
     * @protected
     */
    protected static getMissingPermissions(author: Discord.GuildMember, channel: Discord.GuildChannel, userPermissions: Map<Discord.PermissionResolvable, string>, botPermissions: Map<Discord.PermissionResolvable, string>): string {
        let output = "";
        const bot = <Discord.GuildMember>author.guild.members.me;

        let missingPermissions = this.getMissingMemberPermissions(author, channel, userPermissions);
        if (missingPermissions !== "") {
            output += `${author}, you don't have permission to use this command in <#${channel.valueOf()}>. You need: ${missingPermissions}.`;
        }

        missingPermissions = this.getMissingMemberPermissions(bot, channel, botPermissions);
        if (missingPermissions !== "") {
            if (output) {
                output += "\n";
            }
            output += `${author}, this bot does not have permission to use this command in <#${channel.valueOf()}>. The bot needs: ${missingPermissions}.`;
        }

        return output;
    }

    /**
     * Gets user-friendly string listing the users and roles included in or excluded from a slowmode.
     *
     * @param userIncludes List of users specially included in the slowmode
     * @param userExcludes List of users specially excluded from the slowmode.
     * @param roleIncludes List of roles specially included in the slowmode.
     * @param roleExcludes List of roles specially excluded from the slowmode.
     *
     * @returns A string listing the includes and excludes of the slowmode, including the default permission-based inclusions.
     * @protected
     */
    protected static getSlowmodeSubjects(userIncludes: Discord.GuildMember[], userExcludes: Discord.GuildMember[], roleIncludes: Discord.Role[], roleExcludes: Discord.Role[]): string {
        let includes = roleIncludes.length === 0 ? "" : " It specially includes: " + Command.getDiscordRoleTags(roleIncludes).join(", ");
        includes +=    userIncludes.length === 0 ? "" : (includes === "" ? " It specially includes: " : ", ") + Command.getDiscordUserTags(userIncludes).join(", ");
        includes +=    includes === "" ? "" : ".";

        let excludes = roleExcludes.length === 0 ? "" : " It specially excludes: " + Command.getDiscordRoleTags(roleExcludes).join(", ");
        excludes +=    userExcludes.length === 0 ? "" : (excludes === "" ? " It specially excludes: " : ", ") + Command.getDiscordUserTags(userExcludes).join(", ");
        excludes +=    excludes === "" ? "" : ".";

        return " It applies to users without the Administrator, Manage Channel, or Manage Messages permissions in the channel." + includes + excludes;
    }

    /**
     * Lists permissions the given user is missing in a channel in a user-friendly format.
     * Used as a helper function for getMissingPermissions.
     *
     * @param member The member to check the permissions of.
     * @param channel The channel to check the permissions in.
     * @param requiredPermissions Map of <Permission, User-Friendly Permission Name> with the permissions the user requires.
     *
     * @returns A list of missing permissions in the form: "Manage Messages, Embed Links". Returns an empty string if the user has the permissions.
     * @private
     */
    private static getMissingMemberPermissions(member: Discord.GuildMember, channel: Discord.GuildChannel, requiredPermissions: Map<Discord.PermissionResolvable, string>): String {
        let missingPermissions = "";
        requiredPermissions.forEach((value, key) => {
            if (!channel.permissionsFor(member).has(key)) {
                if (missingPermissions !== "") {
                    missingPermissions += ", ";
                }
                missingPermissions += value;
            }
        });
        return missingPermissions;
    }

    /**
     * Used as a helper function for getSlowmodeSubjects.
     *
     * @param members List of members from which the usernames are read.
     *
     * @returns An array in the form ["@Jack", "@Jill"].
     * @private
     */
    private static getDiscordUserTags(members: Discord.GuildMember[]): string[] {
        const array = [];
        for (const member of members) {
            array.push("@" + member.user.tag);
        }
        return array;
    }

    /**
     * Used as a helper function for getSlowmodeSubjects.
     *
     * @param roles List of roles from which the names are read.
     *
     * @returns An array in the form ["@Admins", "@Moderators"].
     * @private
     */
    private static getDiscordRoleTags(roles: Discord.Role[]): string[] {
        const array = [];
        for (const role of roles) {
            array.push("@" + role.name);
        }
        return array;
    }
}
export default Command;
