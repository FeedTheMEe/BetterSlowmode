# BetterSlowmode
Original repository: [link](https://github.com/aeramos/BetterSlowmode)

## Additions
- Custom reply with a removal reason
- Docker compose for easy setup
- Cleaning up the repo

## Overview
BetterSlowmode is a verified Discord bot designed to give users more power when defining slowmodes for text channels.

BetterSlowmode is designed for as much customization as possible. Your slowmodes can be as short as 1 second, or as long
as a year. You can even specially include or exclude certain members or roles to/from the slowmode!

## How to use
BetterSlowmode is controlled entirely with slash commands (the bot does not read message content). Press `/` and select
or type any BetterSlowmode command. Use `/help` for a list of all the commands, and `/help command:set` for help with a
specific command.
```
/help
/set days:0 hours:1 minutes:30 seconds:10 exclude:@aeramos
/status
/remove
/reset user:@aeramos
/info
```
