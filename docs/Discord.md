# Outgoing Discord alerts

Alerts start off. A Discord channel webhook is enough for reporting. The desktop app needs no separate account or bot token to send alerts. Incoming commands have separate permissions.

## NodeGSC artwork

Use the [square avatar](../ui/nodegsc.png) for the bot or webhook and the [banner](discord-banner.png) for a launch post. Set the avatar in Discord for the account that sends your alerts.

> Your servers can stay up. You can go to bed.
>
> Schedule backups, check who’s online and get Discord alerts from NodeGSC. WindowsGSM is optional. Your sleep schedule should be too.

## Set up a channel

1. In Discord, use the target channel’s integration settings to create or select a webhook. Keep the copied URL private. Anyone with that URL can post through it.
2. Open Discord alerts in the manager. Paste the original Discord webhook URL into **Default webhook**. Leave it blank to send only to servers with custom destinations. The manager accepts standard HTTPS Discord webhooks without extra path segments or query options.
3. For each dedicated server, choose **Use default**, **Custom webhook** or **Mute**. A custom route replaces the default for that server. Changing it back to default or mute removes its custom URL when saved. Public labels are optional. Alerts otherwise identify the server by slot.
4. Select the events and outcomes to report. Start reports a launch request that completed. Ready reports confirmed readiness. Backup and restore are separate choices. **Mod updates available** reports newer versions, while **Mod sync** reports synchronization. New version notices include no mod names or version strings.
5. Pick **Compact** for event and outcome or **Server activity** for server-specific titles. Customize the sender, footer and title for each event in the local preview. Applying another preset replaces all custom titles. The supported title fields are `{server}`, `{game}`, `{event}` and `{result}`.
6. Enable alerts and select **Save alerts**. Saving and previewing send no messages. Future matching events from dedicated servers use the saved routing. Practice events stay local.

## What leaves the computer

An alert contains the chosen sender, title and footer, the public server label or slot, a game label, the event and outcome, a timestamp and a status color. The manager excludes instance names, player details, credentials, world names, join codes, addresses, commands, filenames, logs and raw errors. Use public text only. Formatting fields reject links, mentions, long digit sequences and unsupported placeholders. Discord mentions are disabled.

The desktop process encrypts the complete settings file with operating-system storage. Saved URLs never return to the settings page. Leave a stored URL blank to keep it, paste to replace it or remove it explicitly. Resetting removes local alert settings. Delete or regenerate the webhook in Discord to revoke it at the channel.

## Delivery status

**Refresh status** shows the latest attempt since startup or the last settings change. Discard pending edits first. A confirmed delivery means Discord accepted the message. A failed request or timeout leaves delivery uncertain. The manager never retries the same alert. Each destination queues up to 12 pending messages. Additional events can be dropped during bursts.

A rate limit pauses that destination for the indicated interval. Rejected credentials or lost channel access suspend delivery to that webhook until settings are saved again or the manager restarts. Correct the channel permissions or replace the webhook first. Settings changes cancel queued work. A message Discord already received cannot be recalled by disabling alerts.

See Discord’s [webhook API](https://docs.discord.com/developers/resources/webhook) and [rate limits](https://docs.discord.com/developers/topics/rate-limits) for delivery semantics. Electron describes the operating-system protections in its [secure storage guide](https://www.electronjs.org/docs/latest/api/safe-storage).
