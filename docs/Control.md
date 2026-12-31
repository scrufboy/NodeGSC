# Incoming Discord commands

Incoming commands start disabled. Outgoing alerts and bot controls work independently. To send notifications alone, use [outgoing alerts](Discord.md) and leave incoming commands off.

## Set up a dedicated bot

1. In Discord's Developer Portal, create a separate application and bot for this manager. Keep its bot token private. Install the app in the intended Discord server with the bot and application command scopes. The manager receives interactions over the Gateway. Leave the interactions endpoint URL empty. No privileged intents, message content access or administrator permission are needed.
2. Enable Developer Mode in Discord. Copy the numeric server ID, the ID of the channel where users should run commands, and the ID of each individual user you want to authorize.
3. Open incoming commands in the manager. Paste the bot token without a prefix and enter the server and channel IDs. Add one grant for each user and game server pair. Start with **Status** alone. Each grant applies to one specific local instance.
4. Enable incoming commands, choose **Save and connect**, then confirm **Connect bot**. This contacts Discord and creates the guild command `/nodegsc` if missing. On explicit connection, the manager upgrades its matching legacy command in place. Other commands are preserved. A conflicting `/nodegsc` blocks setup. Use a separate bot to avoid a name conflict. The manager never bulk-replaces commands or modifies `/wgsm`.
5. In the Discord server's integration settings, allow the intended users to use `/nodegsc` in the selected channel. The command starts with default permissions disabled. Discord administrators still need a matching local grant. Test status with a permitted account before adding further actions.

For example, `/nodegsc action:status slot:1` requests the status of local slot 1. The slot number is visible in the grant selector. The grant follows the instance ID, so reusing the slot for a different server does not transfer access.

## Actions

| Grant | Manager behavior |
| --- | --- |
| Status | Reports a short state such as running, stopped, busy or needs attention. |
| Start | Launches a stopped instance using its saved settings. A completed launch does not confirm that players can join. |
| Stop | Requests a graceful shutdown of a running instance. The normal backup-on-stop policy applies. |
| Restart | Performs a normal stop and relaunch. A scheduled update policy applies only to scheduled restarts. |
| Backup | Creates a backup of a stopped instance. |
| Players | Reports the current player count and capacity when known. |
| Update | Uses the desktop SteamCMD update path for an installed, stopped server. |
| List and Stats | Show only instances granted to the requesting user. |
| Check and Server stats | Show status and optional player counts and uptime. |
| Stop all | Requires a grant and an empty roster for every running dedicated server. |
| Send and Send and read | Run a single authorized RCON command with optional private output. |

Stop and restart can disconnect players. Restrict these actions to trusted operators. Use **Send command** or **Send and read** only with a trusted administrator and an explicitly configured Source RCON endpoint. Configure the game to listen locally first. The manager checks the Windows listener against the running game process before authentication. The command field accepts one line. Discord can retain command inputs. Keep secrets out of commands. It excludes practice and archived instances.

## Safeguards

The manager verifies the Discord application, registered command, server, channel, user, instance and action. Replies are ephemeral and omit private server names, connection details, game join codes, credentials, logs and raw error text. An independently enabled outgoing webhook may still report the resulting lifecycle event.

A state-changing request needs an acknowledged private response before dispatch. The manager checks authorization and server state again inside its operation queue. Requests that wait longer than 15 seconds expire. Duplicate interactions and overlapping requests for the same server are blocked. A 15-second cooldown follows dispatch. A failed reply after dispatch does not undo an operation. Check Activity before retrying.

## Disconnect or recover

- **Disable now** disconnects the bot and retains encrypted preferences. Unstarted requests lose authorization. Existing game operations may finish.
- **Reset commands** disconnects the bot and removes local grants and the encrypted token. Neither action deletes the Discord command. Revoke or rotate the bot token in Discord if it may have been exposed.
- On startup the manager reconnects only if previously enabled. It reuses the existing command. To recreate a missing command, review the grants and explicitly save and connect again.
- If locked, sign in to the operating-system account that saved the settings. Reset only if you intend to discard them.

The protocol follows Discord's [application command permissions](https://docs.discord.com/developers/interactions/application-commands), [interaction responses](https://docs.discord.com/developers/interactions/receiving-and-responding) and [Gateway connection lifecycle](https://docs.discord.com/developers/events/gateway). Automated tests simulate Discord and the game manager. A live Discord installation still needs verification.
