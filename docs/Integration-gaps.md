# Discord event coverage

Node GSC reports actions the manager can verify. Choose the events and destinations in [Discord settings](Discord.md). All webhook destinations are configured locally.

| Event | Source |
| --- | --- |
| Launch, stop, restart and unexpected exit | Process supervisor |
| Ready | Readiness checks supported by the game profile |
| Backup, restore and update | Completed manager operations |
| Mod sync and available updates | Supported mod profiles with monitoring configured |
| Individual joins, departures, chat and in-game events | Optional server plugins configured separately by the operator |

A player count alone cannot identify who joined or left. An unknown player count does not mean the server is empty. Avoid enabling the same notification in multiple tools. See [remote controls](Control.md) for command permissions.
