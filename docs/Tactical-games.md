# Tactical and legacy Windows servers

Eight experimental profiles have synthetic checks. Live starts, client compatibility, listener isolation, save locations and clean stops still need verification on authorized test installations. Install the matching dedicated build and prerequisites. Review the applicable terms and entitlements yourself.

Each instance owns a complete `game/` tree. Installation backups include the server, defaults, configuration and saves. Use stock, trusted folders without custom launch code or external paths. File checks validate the expected layout and Windows headers. They cannot establish provenance. Keep backups private and separate editions during restore.

## Profile choices

Here **P** denotes the game port. Ports are consecutive for local collision checks. The adapters request a loopback bind. Verify actual sockets and service visibility before relying on it, especially for Steam and other online services. No firewall, public listing credentials, remote administration or mods are set up. The world field is a manager label. The server name is passed only for CS:GO and Astro Colony.

| Profile | Windows installation and launch | Ports and state |
| --- | --- | --- |
| `CSGO` · 740 | Import a trusted original 32-bit [CS:GO dedicated folder](https://zap-hosting.com/en/help/articles/csgo-dedicated-server-windows-setup). Requires SRCDS, engine and game DLLs, game metadata and the original Dust II BSP. Rejects a mixed CS2 tree. Stop targets only the managed SRCDS console for the Dust II profile, with process, path and lock checks. The manager leaves the imported server.cfg alone. [LAN switches](https://steamcommunity.com/discussions/forum/13/1743358239844972760/) request a local casual match. | P defaults to 27015. Game and query share P. Reserve P+1 as well. Use a distinct join password visible to local process inspection. Check [client and server build compatibility](https://steamcommunity.com/sharedfiles/filedetails/?id=3680627349). |
| `INSS` · 581330 | [Sandstorm server](https://steamdb.info/depot/581332/) with [Farmhouse Checkpoint Security](https://gameteam.io/blog/insurgency-sandstorm-dedicated-server-guide/). Up to 12 players in this profile. No progression or stats token. | P defaults to 27102. Query uses P+1. Preserve `Insurgency/Saved` and `Insurgency/Config/Server`. |
| `MORDHAU` · 629800 | [Windows shipping server](https://steamdb.info/patchnotes/14348513/) on [FFA The Pit](https://mordhaucommunity.org/docs/en/dedicated-server-guide/). | P defaults to 7777. Query uses P+1 and beacon P+2. Slots are display only. Check `Mordhau/Saved/Config/WindowsServer/Game.ini`. |
| `PS` · 746200 | [Squad 44 server](https://steamdb.info/patchnotes/18970107/) with the original [Post Scriptum launch syntax](https://steamcommunity.com/app/736220/discussions/0/2967271684632425013/) and rotation. | P defaults to 10027. Query uses P+1 and P+2. Reserve TCP and UDP. Preserve `PostScriptum/ServerConfig`. |
| `SQ` · 403240 | [Squad server](https://steamdb.info/patchnotes/25027968/) with [fixed capacity and rotation](https://www.redswitches.com/blog/squad-dedicated-server-setup-windows-linux-ports-and-licensing/). Custom server only. A licensed listing has separate requirements. | P defaults to 7787. Reserve [game and query pairs](https://gameserverhosting.co.uk/squad/squad-server-requirements/) at P and P+2, then beacon P+4. Preserve `SquadGame/ServerConfig`. |
| `GroundBranch` · 476400 | [Ground Branch shipping image](https://steamdb.info/patchnotes/24963338/) with [native player and network arguments](https://steamcommunity.com/app/16900/discussions/1/5254037276312546116/). | P defaults to 7777. Query uses P+1. Check the rotation and access settings in `GroundBranch/ServerConfig`. |
| `ConanExilesLegacy` · 443030 | Import the Windows [conan-exiles-legacy branch](https://steamdb.info/app/443030/depots/). Require the [UE4 package layout](https://steamdb.info/patchnotes/12135042/) and reject mixed [Enhanced containers](https://steamdb.info/patchnotes/27042000/). | [Game, pinger and query](https://www.conanexiles.com/dedicated-servers/) use P, P+1 and P+2. P defaults to 7777. Keep the database in `ConanSandbox/Saved` separate from Enhanced. |
| `AstroColony` · 2662210 | [Windows dedicated image](https://steamdb.info/patchnotes/25418910/), [fixed game port and custom query](https://zap-hosting.com/en/help/articles/astrocolony-vps-installation). Keep the browser name under 30 ASCII characters. Review access and password settings before starting. | P must be 7777. Query uses 7778. Only one local instance on this bind. Slots are display only. Check [ServerSettings.ini](https://knowledge.wslatl.com/article/astro-colony/first-server-setup) and [dedicated saves](https://mintservers.com/knowledgebase/astro-colony-upload-download-save) under `AstroColony/Saved`. |

## Sandstorm on Windows

Build 27218373 loaded Farmhouse Checkpoint with no stats token. The gameplay port listened on loopback. The Steam query port and two other UDP sockets used all interfaces. The log showed online session activity. Restrict inbound access before testing. Public listing and client access remain unverified.

A stop during startup timed out. A separate Ctrl+C sent to the verified server console shut the game down normally. Node GSC now checks the managed process, session, instance lock and exclusive console before sending that interrupt. It refuses a shared console. The new handler still needs a full live retest.

## Verification before promotion

Run `node --test tests/tactical-games.test.js` for inert fixtures. No server program is executed. On a separate authorized Windows host, check each profile as follows.

1. Verify the matching edition, package files and foreground PID. Confirm the requested map or rotation, player capacity, real listening interfaces and each port. Test an overlapping instance. Check that custom bindings have not exposed other services.
2. Join with a compatible client. Reject a wrong CS:GO password. For Astro Colony verify privacy, save a distinct change and confirm the latest save loads after restart. Inspect for writes outside the instance.
3. Request `quit` for SRCDS or Ctrl+C in the private console for Unreal. [Squad 44 instructions](https://steamcommunity.com/app/736220/discussions/0/2967271684632425013/), [Sandstorm operator notes](https://steamcommunity.com/sharedfiles/filedetails/?id=2045873833) and [Funcom support](https://forums.funcom.com/t/conan-exiles-dedicated-server-launcher-official-version-1-10-0-beta/21699?page=100) describe console interruption. Other Unreal profiles rely on [engine console behavior](https://forums.unrealengine.com/t/shut-down-dedicated-server-properly/413517), which [can vary by build](https://forums.unrealengine.com/t/ctrl-c-ctrl-break-doesnt-shut-the-dedicated-server-down-on-windows-as-of-4-15-0/386618). Verify save completion, exit and released ports. Keep ownership on timeout and investigate without forcing termination.
4. Back up the stopped installation. Restore separately and verify configuration, rotation and persistent game state while leaving the original intact.

## Additional validation

Farming Simulator, ARK Server API and Over The Top have separate, experimental profiles. See the [current compatibility table](Compatibility.md) for setup guides and live status.

- **Farming Simulator 22 and 25** need verification of [dedicated licensing](https://forum.giants-software.com/viewtopic.php?t=181694), the [server control workflow](https://forum.giants-software.com/viewtopic.php?t=202119), isolated profiles and graceful shutdown of the actual game process for each edition.
- **ARK Survival Ascended with Server API** needs a trusted operator-supplied [API installation](https://forum.ark-server-api.com/resources/asa-server-api.31/), compatible plugins and proof of process ownership and shutdown through the loader. The stock game cannot establish API readiness.
- **Over The Top WWI** retains catalogue code `OverTheTopWW2`. The [Windows depot](https://steamdb.info/depot/3052621/) and [configuration reference](https://zap-hosting.com/en/help/articles/over-the-top-wwi-server-configuration) identify the payload and settings. A reliable foreground start, argument precedence and clean console stop still need confirmation.
