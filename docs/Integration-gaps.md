# Serves-U-Right · Discord, Munin and Ravens

**The Munin preset formats outgoing alerts.** Serves-U-Right can announce that a world is ready. The Windows manager's in-game commands still depend on the separate Ravens bridge.

Windows records `/munin players`, `/munin say` and `/munin tell`. The matrix abbreviates those names. Serves-U-Right's independent `/sur` command supports status, start, stop, restart and backup. Keep existing command registrations intact. A [Discord webhook](https://docs.discord.com/developers/resources/webhook) posts alerts. [Application interactions](https://docs.discord.com/developers/interactions/overview) receive commands.

| Capability | Evidence and current limit | What to preserve or verify |
| --- | --- | --- |
| Steam and Xbox roster | Windows recorded both platforms joining and leaving. Serves-U-Right can query a Steam player count. Crossplay tests confirmed a PlayFab session without a client join. Crossplay occupancy remains unknown. | Require a fresh roster for the current world and session. Test mixed joins, departures and reconnects. Only a confirmed empty roster may satisfy an empty-server requirement. |
| `/players` | Windows queried Ravens. Serves-U-Right has no named roster command. | Return permitted display names privately. Distinguish an empty world from a stale or unavailable bridge. Omit platform identifiers. |
| `/say` | Windows routed announcements to the in-game HUD. A Discord alert alone cannot display one in game. | Authorize the sender for the selected world. Deliver one announcement there. Verify both client platforms and check that another world receives nothing. |
| `/tell` | Windows tested missing and duplicate character names locally. Xbox HUD delivery remains unverified. | Resolve exactly one current character. Reject ambiguity or departure without broadcasting. Verify only the intended player sees the message and check the historical eight-second display duration. |
| Public ready card | Windows distinguished startup from a ready invitation. Serves-U-Right separates Launch and World ready. Crossplay requires a matching active [PlayFab session](https://www.valheimgame.com/support/a-guide-to-dedicated-servers/). | Use a reviewed public label and the Munin sender. Keep join details private. Test provisional, repeated and invalidated sessions. Recreating the original badge and invitation variants requires approved assets. |
| Lifecycle and maintenance | The alert preset covers startup, shutdown, unexpected exit, restart, updates, backup, restore and mod events. | Verify success and failure separately. Announce clean shutdown only after exit. Preview without sending. Exclude logs, player details and private message text. |
| Gameplay notices | Windows kept gameplay reporting separate from manager cards. Ravens, Discord Connector, raid commentary and dialogue generation are external components. | Obtain the event definitions and sender rules. Replay synthetic gameplay events once each. A lifecycle event must never invent a raid or duplicate a gameplay notice. |

## What is missing

The Windows feature history describes behavior. The supplied mod rules protect custom packages from replacement. Neither supplies a versioned Ravens interface. Before enabling game commands, obtain the bridge's supported versions, authentication and authorization rules, session and player identity model, request and reply formats, delivery acknowledgments, timeouts and duplicate handling. Test the roster first with simulated replies. Require separate grants per user, world and action. Keep messaging disabled until targeting, expiry and duplicate rejection pass.

The current Discord tests simulate delivery and command handling. Verify the full path separately on Steam and Xbox.
