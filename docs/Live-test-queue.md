# Windows live-test queue

Check [game compatibility](Compatibility.md) for the latest results before choosing a trial. This checklist covers the bundled catalogue. A row describes what to verify. Installation, launch, shutdown, recovery and a successful client join are separate results.

## Windows checks on 2026-12-30

Node GSC created each of the 99 profiles in a separate test directory. Every profile rejected a launch with missing files, an overlapping instance and an occupied loopback game port. **60 profiles still need a first live server trial.** Of those, 43 require a prepared folder and 17 use SteamCMD. The two groups include 48 entries with verified Steam build IDs and 12 without an app ID. The compatibility table records 33 local passes, 2 failed launches and 4 partial trials.

The test inventory had files that passed folder checks for 28 bundled profiles. **19 of the 60 untried profiles passed file checks**, including 6 folder imports and 13 SteamCMD profiles. A file check cannot establish that a server starts, accepts players or shuts down cleanly. This inventory covers only the staged test folders.

The Steam build column records anonymous branch lookups for all 84 entries with a Steam ID. It uses `public` except for the `latest_experimental` edition of 7 Days to Die. A folder import can have a Steam ID without supporting automated installation. A build number does not confirm access to the files or a successful launch.

## Suggested next local tests

Check the current public build, download size and required space for a second installation and snapshots first. These are small test scenarios. The catalogue does not establish download sizes or guarantee anonymous access.

1. **Risk of Rain 2** requires a working server depot. Check the public branch for missing content before reserving a trial. An empty SteamCMD download cannot run a server. For a complete build, verify the three sockets and whether Unity receives `quit`.
2. **Zombie Panic! Source** passed a local launch and quit with active polling off. Keep player counts unknown and use a separate client to test password enforcement.
3. **Nuclear Dawn** passed a [dedicated folder trial](Source-games.md#nuclear-dawn). SteamCMD returned support files alone. Direct requests to Steam provided the engine and content. Test a password-protected client session on `downtown` next.

Prefer an already prepared, licensed standalone Factorio copy with a small synthetic save when one is available. Keep relay, wildcard and public-listing candidates outside the loopback queue.

## First Steam installation

For a fresh SteamCMD instance that stores the entire installation together, Node GSC verifies the download and moves the staged folder into place on the same volume. It checks the inventory and file hashes again before exposing the game. Both passes report files checked and MiB read. This avoids a second full copy of the download. An existing installation still requires a separate instance for a version change. Folder imports keep their original files.

## Windows installation results

Six anonymous Windows downloads supplied the expected server executables. All six were missing required setup. Node GSC now checks the listed files or directories before it starts copying the selected folder. If setup is missing, the error identifies what to prepare. Full validation of the private copy still runs before installation.

**Prepared** means a test copy passed the import workflow and the manager built a launch command for the expected executable. Automobilista 2 subsequently passed a [local Sports Play trial](Arena-games.md#automobilista-2-local-trial). Barotrauma also passed a local lobby trial. Check the compatibility table for subsequent runs. The trials used disposable local settings. A configuration accepted by Node GSC still needs validation in the game.

| Profile | Windows SteamCMD app | Public build checked | What the download lacked | Windows checks |
| --- | ---: | ---: | --- | --- |
| Automobilista 2 | `1338040` | 27532689 | `server.cfg` with loopback binding, HTTP off and matching consecutive ports | Sports Play tested locally |
| Barotrauma | `1026340` | 27568457 | `config_player.xml`, private `serversettings.xml` and `nodegsc-saves/Multiplayer` | Private lobby tested locally |
| Core Keeper | `1963720` | 27381648 | Private `keeper` directory | Direct session and world save tested |
| SCP Secret Laboratory | `996560` | 26443947 | LocalAdmin setup including `hoster_policy.txt`, local AppData and port-specific configuration | Stock files only |
| Windrose | `4129620` | 24913903 | `R5/ServerDescription.json` with nested protected direct settings | Prepared |
| The Riftbreaker | `4114030` | 22623747 | Operator-prepared `bin/config.cfg` | Stock files only |

These are folder imports. Verify each publisher’s instructions and permission to host before opening network access. A Steam app ID identifies the distribution. It does not establish an entitlement, license acceptance or a private server.

### Additional Windows downloads

- SteamCMD supplied the expected launcher and the manager built a launch plan for Avorion, Eco, Enshrouded, Rust, Beasts of Bermuda, Arma Reforger, Ground Branch, Astro Colony, Cubic Odyssey, Outlaws of the Old West, Insurgency Sandstorm, Mordhau and Squad 44. See the compatibility table for actual launch results. Eco failed during online authentication.
- Direct Steam downloads supplied the Windows executables for Blackwake, Echoes of Elysium, Plains of Pain, Longvinter and The Forest. Blackwake started after access file initialization, then crashed during shutdown. The other games still need game-specific settings. The Forest also needs an account token and a prepared save for this profile. Never copy a token into a report.
- Nuclear Dawn required separate Windows, content and runtime downloads. The Windows server folder passed import and a local map trial. Risk of Rain 2 still has an empty public depot.

### Folder checks and unavailable downloads

- Windows downloads contained the expected launcher for Onset, Stormworks, Totally Accurate Battlegrounds, ASKA, HumanitZ, Reign of Kings, Hurtworld and Heat. These checks do not certify the game settings or a multiplayer session.
- Black Ops III delivered its signed Windows launcher inside `UnrankedServer`. Select the prepared inner folder. A private configuration and restricted playlist are required before starting.
- The validated Windows download for Pirates, Vikings and Knights II passed the dedicated executable, game library and `bt_island` map checks. Only its own plugin accepted it. A live session is pending.
- Source SDK Base 2013 supplied the engine but lacked the required mod and map. The bare SDK has been checked against all 96 attended Windows entries. None accepted it as a game installation.
- Steam declined anonymous requests for [Brink](https://www.splashdamage.com/news/brink-dedicated-server-files-available/), [Over The Top](https://fsegames.eu/guide/index.html), DayZ and Arma 3. Check the Steam Library Tools collection using an account with the required access. Do not use a retail client in place of a server.
- The [public Risk of Rain 2 build](https://steamdb.info/app/1180760/depots/) returned no server content. Steam did not grant anonymous access to the older Windows manifest. No working installation was recovered.

## Acceptance checklist

- [ ] Select **Bundled** and match the exact code and edition. Use a fresh instance with no schedules, production saves, plugins or credentials. Verify free RAM, commit headroom, disk space, required runtime, inactive process locks and a free port range. Never interrupt a running instance.
- [ ] **SteamCMD** identifies the dedicated app to request on the public branch unless a row pins another branch. Confirm anonymous access, matching build and required Windows binaries. Never substitute the stable build after a branch failure. **Folder** identifies an executable relative to an authorized, prepared installation. Verify provenance, license, first-run requirements, private paths and any required native configuration before importing. Never run an imported plugin to resolve a missing dependency.
- [ ] Use an isolated network before launching anything that might listen beyond this computer. Confirm each PID belongs to the expected executable, parent and lock. Check actual TCP and UDP listeners, including IPv6, for the entire process tree. A requested local bind or hidden listing alone cannot prove isolation. Stop the trial normally if an unexpected listener or advertisement appears. Never publish a server during local testing.
- [ ] Wait for a game-specific readiness signal plus the expected map, lobby or world. Record query availability separately. Missing counts remain unknown. Use a separate client to verify that a player can join. Verify capacity in the native server whenever the manager displays a label.
- [ ] Save before requesting the listed stop. Verify a normal process exit, child shutdown, released lock and free ports. Console controls require the matching Windows console support. **Window** requests a verified main-window close. **Operator** requires the operator to save and exit inside the application.
- [ ] Back up only after shutdown. Restore into an isolated test copy and relaunch. Compare a world digest or a deliberate in-game change. For a session-only title verify configuration and map recovery. Most profiles snapshot the full installation. Exceptions appear in the relevant sections.
- [ ] Record version, mode, evidence, failed gate and remaining gaps. Use unique test credentials. Process arguments and snapshots can contain private values. Keep raw logs, arguments, codes and account details out of the report.

**Ports** are the manager's default reservation range. Select unused alternatives when allowed. Offsets refer to the base port. Additional discovery and web listeners require independent checks.

## Worlds and LAN sessions

Steam discovery, LAN queries and online relays can still expose an unlisted world. Check each route separately. For Valheim and both Project Zomboid rows, restore the private data folder. For Unturned, restore the private `Servers` folder.

| Profile | Acquire | Steam build | Ports | Specific checks | Stop |
| --- | --- | --- | --- | --- | --- |
| `Valheim` Valheim | SteamCMD `896660` | 27032955 | 2456–2457 UDP | Keep the Steam world unlisted. Check the game and query ports separately, save, then recover both world files. Slots are a display setting. | Ctrl+C |
| `ValheimCrossplay` Valheim (Crossplay) | SteamCMD `896660` | 27032955 | 2456–2457 UDP | Require an unlisted PlayFab lobby and a fresh join code visible only through Join details. Verify a new session after restore. Use the relay for any authorized join. Maximum ten slots. | Ctrl+C |
| `UNT` Unturned | SteamCMD `1110390` | 27634423 | 27015–27016 UDP | Use a stock PEI LAN instance. Test the base query port for wildcard binding and game traffic at +1. Verify a fresh save for the selected server ID. | Shutdown |
| `ProjectZomboid` Project Zomboid | SteamCMD `380870` | 27379959 | 16261–16262 UDP | Choose Local only on creation. Require the Build 42 non-Steam native library, one slot and a closed world. Verify only loopback sockets, then save and recover the marked world. | quit |
| `ProjectZomboid42` Project Zomboid (Build 42) | SteamCMD `380870` | 27379959 | 16261–16262 UDP | Same Build 42 launcher as ProjectZomboid. Verify the edition resolves identically. Confirm restored local data rejects Steam mode. Test Steam hosting separately with a new account-protected world. | quit |

## GoldSrc

Use a separate installation for each mod. App 90 needs `app_set_config 90 mod` with the directory in the row. Check the mod DLL, its map and the game ID before opening the lobby. `quit` requires a verified, exclusive native HLDS console. A Windows error dialog or an exit before map load is a failed run.

| Profile | Acquire | Steam build | Ports | Specific checks | Stop |
| --- | --- | --- | --- | --- | --- |
| `CS` Counter-Strike 1.6 | SteamCMD `90` | 15961496 | 27015–27016 TCP + UDP | Use mod `cstrike`, game ID 10 and verify `de_dust2` on loopback. Check the game-specific DLL and clean console exit. | quit |
| `CSCZ` Counter-Strike: Condition Zero | SteamCMD `90` | 15961496 | 27015–27016 TCP + UDP | Use mod `czero`, game ID 80 and verify `de_dust2_cz` on loopback. Check the game-specific DLL and clean console exit. | quit |
| `DOD` Day of Defeat | SteamCMD `90` | 15961496 | 27015–27016 TCP + UDP | Use mod `dod`, game ID 30 and verify `dod_anzio` on loopback. Check the game-specific DLL and clean console exit. | quit |
| `DMC` Deathmatch Classic | SteamCMD `90` | 15961496 | 27015–27016 TCP + UDP | Use mod `dmc`, game ID 40 and verify `dmc_dm2` on loopback. Check the game-specific DLL and clean console exit. | quit |
| `HLOF` Half-Life: Opposing Force | SteamCMD `90` | 15961496 | 27015–27016 TCP + UDP | Use mod `gearbox`, game ID 50 and verify `op4_bootcamp` on loopback. Check the game-specific DLL and clean console exit. | quit |
| `RCC` Ricochet | SteamCMD `90` | 15961496 | 27015–27016 TCP + UDP | Use mod `ricochet`, game ID 60 and verify `rc_arena` on loopback. Check the game-specific DLL and clean console exit. | quit |
| `TFC` Team Fortress Classic | SteamCMD `90` | 15961496 | 27015–27016 TCP + UDP | Use mod `tfc`, game ID 20 and verify `2fort` on loopback. Check the game-specific DLL and clean console exit. | quit |

## Source

Use loopback, LAN mode and a separate join password. Verify matching engine and game DLL architecture, the BSP and a live map after startup. Where available, compare the query identity to the selected title. Record console status separately if UDP is silent. The World label does not choose a stock map.

| Profile | Acquire | Steam build | Ports | Specific checks | Stop |
| --- | --- | --- | --- | --- | --- |
| `CSS` Counter-Strike: Source | SteamCMD `232330` | 27426644 | 27015–27016 TCP + UDP | Verify x86 `srcds.exe`, `cstrike` and `de_dust2`. Confirm the Source edition and its slot setting before comparing query output. | quit |
| `DODS` Day of Defeat: Source | SteamCMD `232290` | 27426658 | 27015–27016 TCP + UDP | Verify x86 `srcds.exe`, `dod` and `dod_anzio`. Verify the Source edition and its slot setting before comparing query output. | quit |
| `GMOD` Garry's Mod | SteamCMD `4020` | 27128718 | 27015–27016 TCP + UDP | Verify x64 `srcds_console_win64.exe`, `garrysmod` and `gm_construct`. Require Sandbox. Verify database recovery and console player status. | quit |
| `HL2DM` Half-Life 2: Deathmatch | SteamCMD `232370` | 27426654 | 27015–27016 TCP + UDP | Verify x86 `srcds.exe`, `hl2mp` and `dm_lockdown`. Verify the 16-slot ceiling. | quit |
| `INS` Insurgency | SteamCMD `237410` | 20000984 | 27015–27017 TCP + UDP | Verify x86 `srcds.exe`, `insurgency` and `market`. Confirm the original Insurgency server and its game DLL. | quit |
| `L4D2` Left 4 Dead 2 | SteamCMD `222860` | 26770943 | 27015–27016 TCP + UDP | Verify x86 `srcds.exe`, `left4dead2` and `c1m1_hotel`. Confirm four-player co-op. Capacity is fixed. | quit |
| `NMRIH` No More Room in Hell | SteamCMD `317670` | 24996675 | 27015–27016 TCP + UDP | Verify x86 `srcds.exe`, `nmrih` and `nmo_broadway`. Verify the objective map with at most eight slots. | quit |
| `NuclearDawn` Nuclear Dawn | SteamCMD `111710` or trusted dedicated folder | 3212411 | 27015–27016 TCP + UDP | The public depot can report success with only redistributables. On a fresh default-branch instance with SteamCMD configured, use Import server folder for a complete dedicated distribution. Verify x86 `ndsrv.exe`, engine and server DLLs, `nucleardawn` and `downtown`. Client folders are rejected. | quit |
| `TF2` Team Fortress 2 | SteamCMD `232250` | 27630350 | 27015–27016 TCP + UDP | Verify x86 `srcds.exe`, `tf` and `ctf_2fort`. Keep the x86 runtime separate from its x64 sibling. | quit |
| `TF2_64bit` Team Fortress 2 (64-bit) | SteamCMD `232250` | 27630350 | 27015–27016 TCP + UDP | Verify x64 `srcds_win64.exe`, `tf` and `ctf_2fort`. Check the x64 engine and game DLLs in both bin trees. | quit |
| `ZPS` Zombie Panic! Source | SteamCMD `17505` | 26335118 | 27015–27016 TCP + UDP | Verify x86 `srcds.exe`, `zps` and `zps_cinema`. Check map load and owned listeners without sending status requests. | quit |

## Minecraft

Use a prepared, licensed distribution and separate disposable world. Java variants require a compatible private x64 JRE and operator-accepted EULA. Check online authentication, loopback binding and disabled RCON and query for Java. Verify the named world saves and reopens. Bedrock has separate network exposure.

| Profile | Acquire | Steam build | Ports | Specific checks | Stop |
| --- | --- | --- | --- | --- | --- |
| `MC` Minecraft: Java Edition | Folder `jre/bin/java.exe` | — | 25565–25566 TCP | Check the vanilla `server.jar` against the chosen Java version. Confirm world generation and a ready console before saving. | stop |
| `PaperMC` Minecraft: Paper | Folder `jre/bin/java.exe` | — | 25565–25566 TCP | Verify `paper.jar`, match the server properties and start without third-party plugins. Confirm the console accepts input without JLine. | stop |
| `ForgeMC` Minecraft: Forge | Folder `jre/bin/java.exe` | — | 25565–25566 TCP | Use an installed Forge distribution. Verify one matching Windows argument file, local runtime libraries and successful mod initialization. | stop |
| `NeoForge` Minecraft: NeoForge | Folder `jre/bin/java.exe` | — | 25565–25566 TCP | Verify the installed NeoForge argument file and loader version. Confirm the selected world and mod list survive a restart. | stop |
| `ATM10` Minecraft: All the Mods 10 | Folder `jre/bin/java.exe` | — | 25565–25566 TCP | Require a prepared All the Mods 10 pack and matching NeoForge libraries. Budget beyond the 8 GiB heap. Verify registration finishes before testing a save. | stop |
| `MCBE` Minecraft: Bedrock Edition | Folder `bedrock_server.exe` | — | 19132–19133 TCP + UDP | Require a licensed package, packs, online authentication and a prepared allowlist. Disable LAN discovery. Check NetherNet signaling and allow for additional UDP endpoints. Test player traffic separately. | stop |
| `MCPE` Minecraft: Pocket Edition (PocketMine-MP) | Folder `bin/php/php.exe` | — | 19132–19133 UDP | Finish PocketMine-MP setup first. Check custom PHP, `php.ini`, PHAR and YAML. Require Xbox authentication, loopback IPv4 and disabled IPv6 and query. | stop |

## Dedicated installations

Check that configuration files, databases and world files stay in the installation. Validate any web, administration and query service on its own port. Local administration must remain inaccessible from untrusted accounts.

| Profile | Acquire | Steam build | Ports | Specific checks | Stop |
| --- | --- | --- | --- | --- | --- |
| `Terraria` Terraria | Folder `TerrariaServer.exe` | — | 7777–7778 TCP + UDP | Require XNA 4.0. Use a protected small world. Check for a single loopback TCP listener with `-nogns` and no wildcard or UDP sockets. Verify the generated world loads after restore. | exit |
| `Factorio` Factorio | Folder `bin/x64/factorio.exe` | 27438880 | 34197–34198 UDP | Import a licensed standalone installation with an existing named save ZIP. Confirm loopback and a current autosave. Restore and load that exact save. | /quit |
| `VTS` Vintage Story | Folder `VintagestoryServer.exe` | — | 42420–42421 TCP + UDP | For 1.22 provide .NET 10 or the approved private x64 runtime. Require local mods, no startup commands and a private named `.vcdbs` save. Verify the bind. | /stop |
| `RUST` Rust | SteamCMD `258550` | 27502668 | 28015–28016 UDP | Use a new server identity with no overriding `server.cfg`. Require a loopback procedural map, separate query port and disabled RCON and Rust+. Verify writes under that identity. | quit |
| `Enshrouded` Enshrouded | SteamCMD `2278520` | 27410843 | 15637–15638 UDP | Use a fresh installation for a single world. The base port is the query port. Verify loopback and private `savegame` updates after an autosave. | Ctrl+C |
| `ECO` Eco | SteamCMD `739590` | 27573072 | 3000–3001 TCP + UDP | Complete the vendor sign-in locally. Check loopback UDP and the web service at TCP +1. Keep web access private and recover the named Storage save. | Ctrl+C |
| `SDTD` 7 Days to Die | SteamCMD `294420` | 27247313 | 26900–26904 TCP + UDP | Pin stable `public`. Epic device registration failed before gameplay on both isolated attempts. Confirm a new Navezgane save and unlisted access. There is no join password. Check the process-owned local administration endpoint and all five ports. | saveworld → shutdown |
| `SDTD_ExperimentalBeta` 7 Days to Die (Experimental Beta) | SteamCMD `294420` | 27247313 | 26900–26904 TCP + UDP | Pin `latest_experimental`. Refuse a missing branch or stable fallback. Isolate the world from stable, restrict the unprotected listener and verify the owned local console saves it. | saveworld → shutdown |

## ARK, Conan and Space Engineers

ARK can list servers publicly and uses process-visible join credentials. Require an authorized isolated network, an independent save directory and fresh autosaves. Check all child processes before snapshotting.

| Profile | Acquire | Steam build | Ports | Specific checks | Stop |
| --- | --- | --- | --- | --- | --- |
| `ARKSE` ARK: Survival Evolved | SteamCMD `376030` | 21241282 | 7777–7779 UDP | Load The Island on Survival Evolved. Verify separate game, peer and query ports and writes to the chosen alternate save directory. | Ctrl+C |
| `ArkSurvivalAscended` ARK: Survival Ascended | SteamCMD `2430930` | 27643206 | 7777–7778 UDP | Start the stock Ascended build on `TheIsland_WP`. Confirm the selected save directory and check public visibility. Keep the Server API trial separate. | Ctrl+C |
| `ArkSAwithServerAPI` ARK: Survival Ascended (Server API) | Folder `ShooterGame/Binaries/Win64/ArkAscendedServer.exe` | 27643206 | 7777–7778 UDP | Verify the trusted `Version.dll` and `ArkApi/AsaApi.dll` pair, a single foreground process and plugin loading on `TheIsland_WP`. Confirm the intended saves. | Ctrl+C |
| `CE` Conan Exiles | SteamCMD `443030` | 27518758 | 7777–7779 UDP | Check loopback, pinger +1 and query +2. Verify database writes under the installation. Use one database per instance. | Ctrl+C |
| `ConanExilesLegacy` Conan Exiles (Legacy) | Folder `ConanSandbox/Binaries/Win64/ConanSandboxServer-Win64-Shipping.exe` | 27518758 | 7777–7779 UDP | Import the original `conan-exiles-legacy` UE4 files. Check loopback with query +2 and recover the legacy database without opening the current-edition world. | Ctrl+C |
| `SE` Space Engineers | SteamCMD `298740` | 26815074 | 27016–27017 UDP | Verify dedicated console mode and loopback. Resolve configured and last-session world paths inside the chosen private Saves directory. Confirm the session reloads. | Ctrl+C |

## Prepared platforms and licensed servers

Require an authorized operator to complete first-run prompts, activation and platform authentication. Do not copy account stores or activation files into test reports. Check updater and web-panel settings for competing processes.

| Profile | Acquire | Steam build | Ports | Specific checks | Stop |
| --- | --- | --- | --- | --- | --- |
| `JediAcademy` Star Wars Jedi Knight: Jedi Academy | Folder `openjkded.x86_64.exe` | — | 29070–29071 UDP | Require licensed GameData and OpenJK x64. Confirm loopback free-for-all on `mp/ffa1` and verify the game console receives the stop request. | quit |
| `GTA5` Grand Theft Auto V (FiveM) | Folder `server/FXServer.exe` | — | 30120–30121 TCP + UDP | Use licensed vanilla FiveM data. Require matching loopback TCP and UDP endpoints and configured capacity in `server.cfg`. Confirm resources load. Cfx.re still receives metadata. | quit |
| `REDM` Red Dead Redemption 2 (RedM) | Folder `server/FXServer.exe` | — | 30120–30121 TCP + UDP | Require licensed RedM data, `gamename rdr3`, matched capacity and loopback endpoints. Check the RedM resource set and Cfx.re disclosure before launch. | quit |
| `Hytale` Hytale | Folder `jre/bin/java.exe` | — | 5520–5521 UDP | Use Java 25, authenticated server assets and `Assets.zip`. Verify loopback and the configured player cap. Protect authentication material in backups. | /stop |
| `FarmingSimulator22` Farming Simulator 22 | Folder `x64/FarmingSimulator2022Game.exe` | — | 10823–10824 TCP + UDP | Use activated standalone FS22 with its ServerProfile. Match XML port and farm capacity. Disable web autostart. Confirm only the game process runs and the farm saves. | Ctrl+C |
| `FarmingSimulator25` Farming Simulator 25 | Folder `x64/FarmingSimulator2025Game.exe` | — | 10823–10824 TCP + UDP | Verify a separate activated FS25 profile, matching XML and capacity. Disable web autostart. Confirm the FS25 farm reopens after recovery. | Ctrl+C |
| `SCPSL` SCP: Secret Laboratory | Folder `LocalAdmin.exe` | 26443947 | 7777–7778 TCP + UDP | Complete the first run and prepare port-specific gameplay and LocalAdmin files under the private app data folder. Confirm both LocalAdmin and its child exit. | exit |

## Operator-assisted sessions

Keep an operator at the desktop. Disable schedules, automatic startup and restart. Save and exit with the native controls. The manager must observe the whole process tree exit before recovery. **External** requires a dedicated Windows account and independently verified backups outside manager recovery.

| Profile | Acquire | Steam build | Ports | Specific checks | Stop |
| --- | --- | --- | --- | --- | --- |
| `HEAT` Heat | Folder `Server.exe` | 6929872 | 7450–7451 TCP + UDP | Check `Server.exe` controls Heat alone. Match the configured port. Disable updates, restart hooks, scripts and remote control. Verify both controller and child exit. | Operator |
| `ROK` Reign of Kings | Folder `Server.exe` | 4088734 | 7350–7351 TCP + UDP | Verify the controller selects Reign of Kings alone, with matching port and all automation and remote controls disabled. Check the save before closing the native game. | Operator |
| `ASKA` ASKA | Folder `AskaServer.exe` | 25834493 | 27015–27016 TCP + UDP | **External**. Require the original server properties and a unique save ID. Check native network settings and verify a separate restore of the account-owned world. | Operator |
| `Riftbreaker` The Riftbreaker | Folder `bin/DedicatedServer.exe` | 22623747 | 27015–27016 TCP + UDP | **External**. Prepare `bin/config.cfg`. Host and save from the game window. Discover actual listeners instead of assuming the reserved range. Test external recovery. | Operator |
| `Dragonhold` Dragonhold | Folder `Dragonhold/Binaries/Win64/DragonholdServer-Win64-Shipping.exe` | 27641945 | 7777–7778 TCP + UDP | **External**. Complete EOS device authentication first. Check the extraction lobby, game and query listeners and a separately restored profile. | Operator |
| `RunescapeDragonwilds` RuneScape: Dragonwilds | Folder `RSDragonwilds/Binaries/Win64/RSDragonwildsServer-Win64-Shipping.exe` | 27442398 | 7777–7778 UDP | Prepare owner ID, distinct administrator and world credentials and matching names in `DedicatedServer.ini`. Public search may apply. Confirm six slots and newest-save selection. | Operator |
| `EchoesofElysium` Echoes of Elysium | Folder `ElysiumServer.exe` | 26414991 | 27015–27016 UDP | Match the protected loopback JSON, local world and log folders, autosave period and capacity up to six. Verify the native exit control before committing a world. | Operator |

## Worlds and survival

Confirm that a recent save exists before sending a close request or interrupt. Never assume that stopping the process flushes a world. Recover the save in a separate disposable environment.

| Profile | Acquire | Steam build | Ports | Specific checks | Stop |
| --- | --- | --- | --- | --- | --- |
| `CoreKeeper` Core Keeper | Folder `CoreKeeperServer.exe` | 27381648 | 27015–27016 UDP | Prepare `keeper/` and slot zero. Test the direct loopback listener and possible Steam Game ID relay separately. Verify the world change and the supervised batch-mode stop. | PID-only close |
| `EGS` Empyrion – Galactic Survival | Folder `DedicatedServer/EmpyrionDedicated.exe` | 27413867 | 30000–30004 TCP + UDP | The passworded, unlisted trial created a world. Isolate wildcard TCP and UDP. Verify a clean save and exit of the server and all playfields before testing recovery. | Ctrl+C timed out. Forced shutdown was required. |
| `SW` Stormworks: Build and Rescue | Folder `server64.exe` | 14768962 | 25564–25566 UDP | Require a licensed Stormworks installation with a named save in `server_data`. Confirm the save opens and perform an in-game save before shutdown. | Ctrl+C |
| `VoyagersOfNera` Voyagers of Nera | Folder `BoatGame/Binaries/Win64/BoatGameServer-Win64-Shipping.exe` | 27490480 | 7777–7778 UDP | Match the private host INI, password, display name, capacity and autosave timer. Wait for a fresh island save before the interrupt. | Ctrl+C |
| `PlanesOfPain` Plains of Pain | Folder `PlainsOfPain.exe` | 26641755 | 7777–7778 UDP | Check protected JSON, game and query ports, world identifiers and the selected save namespace. Confirm autosave lands in the named folder. | Ctrl+C |
| `CubicOdyssey` Cubic Odyssey | SteamCMD `3858450` | 27574003 | 27001–27015 UDP | The private lobby opened and saved on quit. Verify the 15-port range during a client connection. Keep the lobby key private. | quit |
| `Nightingale` Nightingale | SteamCMD `3796810` | 22204011 | 7777–7778 UDP | Require a loopback realm. Restrict the first join, which may import a realm. Verify the expected realm is the one recovered. | Ctrl+C |
| `RisingWorld` Rising World | SteamCMD `339010` | 27483588 | 4254–4255 TCP + UDP | Require the Unity edition, hidden server, RCON off and loopback. Review the external network permission first. Use the base query port and check gameplay at +1. Confirm the named world. | quit |
| `SCUM` SCUM | Folder `SCUM/Binaries/Win64/SCUMServer.exe` | 27055135 | 7777–7779 UDP | Prepare protected `ServerSettings.ini` with matching name and slots. Isolate the network listener. Keep query +2 outside 27020–27050. | Ctrl+C |
| `Shatterline` Shatterline | Folder `Bin.Release.Dedicated/Shatterline_Server.exe` | 21296018 | 30090–30091 UDP | Prepare the protected playlist JSON. Match name, game port and limits, then verify the chosen playlist. Bans expire on restart. | quit |
| `Soulmask` Soulmask | SteamCMD `3017310` | 27775439 | 8777–8779 TCP + UDP | Load `Level01_Main` on loopback. Verify the query port at +1 and separately check access to the maintenance port at +2. | Ctrl+C |
| `Windrose` Windrose | Folder `R5/Binaries/Win64/WindroseServer-Win64-Shipping.exe` | 24913903 | 7777–7778 TCP + UDP | Match protected direct settings in `ServerDescription.json`. Require loopback proxy, correct capacity and a single server process. Verify actual endpoints. | Ctrl+C |

## Tactical shooters and rotations

Check the requested interface on every game, query, beacon and discovery socket. Record a loaded scenario or active rotation. The World field is a label except where a map is explicitly selected.

| Profile | Acquire | Steam build | Ports | Specific checks | Stop |
| --- | --- | --- | --- | --- | --- |
| `CSGO` Counter-Strike: Global Offensive | Folder `srcds.exe` | 12426148 | 27015–27016 TCP + UDP | Import the original CS:GO SRCDS with compatible legacy assets. Confirm `de_dust2`, LAN mode, loopback and a private join password. | quit |
| `SDK2013` Source SDK Base 2013 | Folder `srcds.exe` | 27428179 | 27015–27016 TCP + UDP | The base tool download lacked the required mod. Prepare 32-bit `mod_hl2mp` with its DLL and maps. Use the installed BSP basename as World. Confirm that exact map, LAN mode and loopback. | quit |
| `INSS` Insurgency: Sandstorm | SteamCMD `581330` | 27218373 | 27102–27103 UDP | Retest private console shutdown on Farmhouse Checkpoint. Restrict the wildcard query and auxiliary UDP sockets. | Ctrl+C |
| `MORDHAU` Mordhau | SteamCMD `629800` | 16147292 | 7777–7779 UDP | Load `FFA_ThePit` on loopback. Verify query +1, beacon +2 and native `Game.ini` capacity. The slot field is a label. | Ctrl+C |
| `PS` Post Scriptum (Squad 44) | SteamCMD `746200` | 21989442 | 10027–10029 TCP + UDP | Check the Squad 44 rotation and loopback game plus both query sockets. Verify configured capacity against the native result. | Ctrl+C |
| `SQ` Squad | SteamCMD `403240` | 27578323 | 7787–7791 TCP + UDP | Require a custom loopback server. Verify the selected rotation, game pair, query pair starting at +2 and beacon +4. | Ctrl+C |
| `GroundBranch` Ground Branch | SteamCMD `476400` | 27070758 | 7777–7778 UDP | Verify the installed map rotation opens on loopback. Check the separate query port and the actual player limit. | Ctrl+C |
| `AstroColony` Astro Colony | SteamCMD `2662210` | 27698463 | 7777–7778 UDP | Keep port 7777 and a short ASCII server name. Verify the query listener and possible browser listing despite the local bind. Check capacity in native settings. | Ctrl+C |
| `OLOW` Outlaws of the Old West | SteamCMD `915070` | 5113531 | 27016–27018 UDP | Use a unique join password. Verify PvE on MainMap and query +2. Public advertising is possible. Check the actual player port at +1. | Ctrl+C |
| `UT2004` Unreal Tournament 2004 | Folder `System/UCC.exe` | 252075 | 7777–7787 UDP | Import an authorized complete Windows game. Check local Rankin deathmatch with a private password, the entire reserved range and separate LAN discovery at 10777. | Ctrl+C |
| `ROR2` Risk of Rain 2 | SteamCMD `1180760` | 20243729 | 27015–27017 UDP | Use a fresh `server.cfg` or an exact match. Limit to four slots. Check loopback, disabled Steam heartbeat and the game, query and Steam ports. Test configuration recovery between rounds. | quit |
| `Hurtworld` Hurtworld | Folder `Hurtworld.exe` | 10796707 | 12871–12872 UDP | Require trusted Oxide and its local console. Isolate the network because passwordless public listing is possible. Verify the host and query ports and a current autosave. | quit |

## Strategy and simulation

Verify matching native settings before starting. Treat a pinned configuration mismatch as a failed prerequisite. Check session persistence separately from the server lobby.

| Profile | Acquire | Steam build | Ports | Specific checks | Stop |
| --- | --- | --- | --- | --- | --- |
| `AVORION` Avorion | SteamCMD `565060` | 27407071 | 27000–27003 TCP + UDP | Confirm unlisted mode with Steam authentication. Restrict inbound traffic and check all four ports. Confirm the named galaxy reloads. | /stop |
| `ArmaReforger` Arma Reforger | SteamCMD `1874900` | 26634883 | 2001–2002 UDP | Verify the pinned config, loopback and Conflict on Everon. Check game and query endpoints and whether local session storage resumes the same scenario. | Ctrl+C |
| `ONSET` Onset | Folder `OnsetServer.exe` | 8141104 | 7775–7777 TCP + UDP | Verify the trusted local quit hook before starting. Select 127.0.0.1 and restrict inbound traffic on the wildcard query port. Check file port, query +1 and game +2. | quit |
| `ARMA3` Arma 3 | Folder `arma3server_x64.exe` | 25600558 | 2302–2306 UDP | Use a licensed vanilla installation and private profile. Check pinned name and slots, loopback lobby, BattlEye and a visible close target. | Window |
| `DAYZ` DayZ | Folder `DayZServer_x64.exe` | 27258642 | 2302–2306 UDP | Verify protected Chernarus configuration, BattlEye and private profile. Restrict inbound traffic. Check query +3 and wait for persistence before closing. | Window |
| `BT` Barotrauma | Folder `DedicatedServer.exe` | 27568457 | 27015–27016 TCP + UDP | Use vanilla Barotrauma, private XML and local save path. Finish the round, save and verify that the campaign reopens. | quit |
| `BoB` Beasts of Bermuda | SteamCMD `882430` | 27636487 | 7777–7778 TCP + UDP | Require Forest Island and Life Cycle mode. Check loopback game and query ports, normalized server name and native player limit. | Ctrl+C |
| `HumanitZ` HumanitZ | Folder `HumanitZServer/Binaries/Win64/HumanitZServer-Win64-Shipping.exe` | 26604244 | 7777–7778 TCP + UDP | Prepare `GameServerSettings.ini` with restricted access and reviewed RCON. Match slots. Verify distinct game and query listeners and a current save. | Ctrl+C |
| `NoOneSurvived` No One Survived | Folder `WRSH/Binaries/Win64/WRSHServer.exe` | 25595893 | 7777–7778 TCP + UDP | Use the direct WRSH dedicated build with private `Game.ini`. Check native capacity and both game and query ports before testing world recovery. | Ctrl+C |
| `Longvinter` Longvinter | Folder `Longvinter/Binaries/Win64/LongvinterServer-Win64-Shipping.exe` | 27764265 | 7777–7779 TCP + UDP | Review `Game.ini`, Steam access, visibility and capacity. Verify all additional query listeners and save location. | Ctrl+C |
| `Automobilista2` Automobilista 2 | Folder `DedicatedServerCmd.exe` | 27532689 | 27015–27017 TCP + UDP | Match consecutive host, query and Steam ports in `server.cfg`. Keep HTTP off. Verify a private race lobby and restored settings. | Ctrl+C |

## Games with native window controls

Use the native application window and confirm it is associated with the exact launched executable. If no verified main window exists, keep supervising until the operator exits normally. No forced termination belongs in this test.

| Profile | Acquire | Steam build | Ports | Specific checks | Stop |
| --- | --- | --- | --- | --- | --- |
| `BW` Blackwake | Folder `BlackwakeServer.exe` | 5059939 | 25001–25002 TCP + UDP | Isolate the host. Use passworded hidden team deathmatch and 16 or 32 slots. Both gameplay and Steam query bound on all interfaces. Retest a clean stop after startup. | PID-only close |
| `Brink` Brink | Folder `brink.exe` | 66398 | 27015–27017 TCP + UDP | Import the 32-bit dedicated server and `base/nodegsc-private.cfg`. Load Aquarium Objective. Check for public listing and isolate before launch. | Window |
| `CodBo3` Call of Duty: Black Ops III | Folder `BlackOps3_UnrankedDedicatedServer.exe` | 4500243 | 27017–27018 TCP + UDP | Import only the prepared UnrankedServer tree. Confirm private team deathmatch on playlist 1 and check listing exposure. | Window |
| `TF` The Forest | Folder `TheForestDedicatedServer.exe` | 3488796 | 27015–27017 TCP + UDP | Require the local configuration and continue slot 1. Save in game and wait for writes to finish before requesting close. Verify the slot after recovery. | Window |
| `OverTheTopWW2` Over The Top: WWI | Folder `Over_The_Top_WWI.exe` | 26214872 | 7386–7387 TCP + UDP | Match `PortID` and `SteamQueryPortID` in `ServerInfo.ini`. Review visibility and rules and check the game and query sockets. | Window |
| `TABG` Totally Accurate Battlegrounds | Folder `TABG.exe` | 13599124 | 27015–27016 TCP + UDP | Require Relay enabled and a protected session in `game_settings.txt`. Verify the relay and native capacity. Port reservations are planning values. | Window |
