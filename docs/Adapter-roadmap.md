# Node GSC adapter research history

This is the original Beta 2 research queue. Use [current game compatibility](Compatibility.md) for the live status of each edition. The original groups below record the priorities and evidence behind the work.

Start with Garry's Mod to prove the Source console and query workflow. Follow with Counter-Strike 1.6 to test installation of game-specific content under a shared Steam ID. Together the two families cover 18 profiles. Test each profile independently.

## Scope

[Game compatibility](Compatibility.md) lists all 99 profiles and the results of server tests. At the start of Beta 2, five profiles had adapters, including Valheim Crossplay, Steam Valheim, Unturned LAN and both Project Zomboid variants.

The queue covers **94 profiles** from the [bundled catalogue](../engine/builtins.json). Of those, **79** have **69 distinct Steam IDs** and **15** have no bundled Steam ID. Optional imports and Discover listings fall outside these counts. The codes below match the catalogue, including historical spellings.

| Order | Profiles | First deliverable |
| --- | ---: | --- |
| 1. Reusable runtimes | 25 | A tested example per family, then independent checks for each variant |
| 2. Game-specific storage and control | 14 | A repeatable save, clean shutdown and restore for each storage layout |
| 3. Hosting research | 42 | Evidence of Windows access, launch, persistence and shutdown for each title |
| 4. Access and product checks | 13 | Resolve entitlement, edition or dependency questions before enabling installation |

**Crossplay remains a separate test.** Keep the Steam and PlayFab instances on distinct port pairs and save paths. Confirm a real join from each intended platform, change the world, stop with Ctrl+C, restore and rejoin. A loopback connection cannot verify Crossplay. Repeat with the intended mods and record client requirements separately. [Iron Gate hosting guide](https://www.valheimgame.com/support/a-guide-to-dedicated-servers/) · [Mod support](https://www.valheimgame.com/news/regarding-mods/)

## 1. Reusable runtimes · 25 profiles

### Source · 11

| Profiles in test order | Steam IDs in order | First check |
| --- | --- | --- |
| `GMOD`, `CSS`, `DODS`, `HL2DM` | 4020, 232330, 232290, 232370 | Start a stock map in console mode. Confirm that the query reports the correct game and map. |
| `TF2`, `TF2_64bit` | 232250 for both | Confirm which executable actually starts and verify the process architecture for each choice. |
| `L4D2`, `INS`, `NMRIH`, `NuclearDawn`, `ZPS` | 222860, 237410, 317670, 111710, 17505 | Check each game's launcher, content directory, map syntax and query response before reusing controls. |

[Facepunch documents anonymous installation](https://wiki.facepunch.com/gmod/Downloading_a_Dedicated_Server) and console launch for Garry's Mod. Test the server console's `quit` path, wait for exit and restore configuration, ban lists, custom maps and persistent addon data. Check public listing separately under the [server token rules](https://wiki.facepunch.com/gmod/Steam_Game_Server_Accounts). Valve documents the [engine families](https://help.steampowered.com/en/faqs/view/2B50-8743-E760-1955) and [TF2 64-bit support](https://www.teamfortress.com/post.php?id=220436). The [Windows depot listing](https://steamdb.info/depot/232255/) shows both TF2 launchers.

### GoldSrc · 7

| Profiles | Proposed game directories in order |
| --- | --- |
| `CS`, `CSCZ`, `DOD`, `DMC`, `HLOF`, `RCC`, `TFC` | `cstrike`, `czero`, `dod`, `dmc`, `gearbox`, `ricochet`, `tfc` |

All seven use [App 90](https://steamdb.info/app/90/depots/). Include the selected game in the install identity. Verify the Windows server, game library and a stock map before starting `hlds.exe` with the selected game. Test console shutdown and restore each game's configuration, maps and plugins. A missing Condition Zero content file must fail that check without changing the Counter-Strike instance.

### Minecraft Java · 5

| Profiles | Launch and recovery work |
| --- | --- |
| `MC`, `PaperMC` | Start with the [official Java server](https://www.minecraft.net/en-us/download/server). Select Java by [Paper version](https://docs.papermc.io/paper/getting-started/). Discover the actual world and dimension paths before backup. [Paper migration guide](https://docs.papermc.io/paper/migration/) |
| `NeoForge`, `ForgeMC`, `ATM10` | Verify each loader's generated arguments, libraries and working directory. Pin the pack version, server mods and configs. Test a missing mod and an incompatible Java runtime. [NeoForge](https://docs.neoforged.net/user/docs/server/) · [All the Mods](https://allthemods.github.io/alltheguides/help/server/) |

Require the operator's EULA decision. Send `stop` through the server console and wait for the JVM to exit. Restore inventory and a distinct change in each of the Overworld, Nether and End. Test format conversion separately from ordinary restore.

### 7 Days to Die · 2

| Profiles | Steam ID | Branches |
| --- | --- | --- |
| `SDTD`, `SDTD_ExperimentalBeta` | 294420 | `public`, `latest_experimental` |

The [branch listing](https://steamdb.info/app/294420/depots/) showed build 27247313 for both labels during the dev.5 review. Record the selected branch and resolved build separately. Test an actual build change when they diverge. Use separate configurations and data roots. Verify the dedicated server's resolved save and generated map locations against the selected world. Preserve mods and version-specific XML settings. Test `saveworld` followed by `shutdown` and confirm the last change after recovery. [Vendor save guide](https://support.7daystodie.com/hc/en-us/articles/48520694260628-Locating-or-moving-your-save-file) · [SandboxCode changes](https://support.7daystodie.com/hc/en-us/articles/50318172509972-V3-0-Dead-Hot-Summer-Release-Note) · [Community command reference](https://wiki.7d2d.net/guides/scheduling-automated-restarts.html)

## 2. Game-specific storage and control · 14 profiles

| Profiles | Access and launch | Acceptance test |
| --- | --- | --- |
| `RUST` | [Facepunch](https://wiki.facepunch.com/rust/Creating-a-server) documents anonymous 258550 and batch mode. Set a unique server identity and distinct game and query ports. | Verify [save and exit](https://wiki.facepunch.com/rust/useful_commands) through the chosen admin channel. Restore the identity directory and confirm map, player and blueprint state. |
| `ArmaReforger` | [Bohemia](https://community.bohemia.net/wiki/Arma_Reforger%3AServer_Hosting) documents anonymous 1874900. Pin the scenario, JSON configuration, profile and addons. | Exercise [authorized shutdown](https://community.bohemia.net/wiki/Arma_Reforger%3AServer_Management) and verify persistence with a scenario that supports it. |
| `ECO` | [Eco setup](https://wiki.play.eco/en/Setting_Up_a_Server) documents anonymous 739590. Resolve the configured storage folder. | Verify [Ctrl+C](https://wiki.play.eco/en/Server_Management) on Windows. Restore the matching database and world files together. |
| `Enshrouded` | Verify access to 2278520. Resolve [saveDirectory](https://enshrouded.zendesk.com/hc/en-us/articles/16055441447709-Dedicated-Server-Configuration) after initial configuration. | Prove clean exit before scheduling. Restore the full save directory and check the latest world change. |
| `MCBE`, `MCPE` | Use distinct [Bedrock native](https://learn.microsoft.com/en-us/minecraft/creator/documents/bedrockserver/getting-started) and [PocketMine PHP](https://doc.pmmp.io/en/rtfd/installation/installing-manually.html) runtimes. | Test console stop for each. Restore Bedrock's configured world and packs or PocketMine's worlds and plugins using the original runtime. |
| `Terraria`, `VTS` | Select a [Terraria world file](https://terraria.wiki.gg/wiki/Server) or an isolated [Vintage Story data path](https://wiki.vintagestory.at/Guide%3ADedicated_Server). | Test Terraria `save` and `exit`, then Vintage Story `/stop`. Relaunch each with the selected world and original settings. |
| `CE`, `ConanExilesLegacy` | [Funcom's installer](https://www.conanexiles.com/dedicated-servers/) uses 443030. Verify [public and legacy branches](https://steamdb.info/app/443030/depots/) independently. | Identify the running edition and prove clean database closure. Restore each map database, configuration and mod list on its original branch. Block silent conversion. |
| `ARKSE`, `ArkSurvivalAscended`, `ArkSAwithServerAPI` | Separate [Evolved 376030 and Ascended 2430930](https://ark.wiki.gg/wiki/Dedicated_Server_Setup). Verify stock Ascended before evaluating the optional API's origin, terms and build compatibility. | Confirm save and exit for each edition. Restore map, characters, tribes and any transfer data together. Test a missing or incompatible API without modifying stock files. |
| `SCPSL` | [Northwood](https://techwiki.scpslgame.com/books/server-guides/page/1-how-to-create-a-dedicated-server) documents anonymous 996560 and LocalAdmin. | Track both launcher and game process. Check shutdown leaves neither running. Restore configuration and permissions. Verify public listing separately. |

## 3. Hosting research · 42 profiles

These groups share a first investigation. Their save formats, access rights and shutdown commands still need individual confirmation. Start at the left of each row.

| Profiles | Evidence needed before writing controls |
| --- | --- |
| `CoreKeeper`, `ASKA`, `AstroColony`, `AVORION`, `BT`, `EGS`, `RisingWorld`, `SW`, `TF` | Identify the authoritative world, campaign or scenario path, including user-profile storage. Prove two instances can use different roots, save cleanly and reload independently. |
| `SQ`, `PS`, `GroundBranch`, `INSS`, `MORDHAU`, `OverTheTopWW2` | Verify the Windows launcher, map rotation, admin channel, query response and stop command. Restore maps, permissions and bans. Check [Squad's licensing rules](https://www.joinsquad.com/server-licensing-and-administration-policies) before testing public listing. Confirm the [Sandstorm Windows depot](https://steamdb.info/app/581330/depots/) starts. |
| `HumanitZ`, `Nightingale`, `NoOneSurvived`, `SCUM`, `Soulmask`, `RunescapeDragonwilds`, `Longvinter`, `VoyagersOfNera`, `Windrose` | Determine which state belongs to the host or client. Locate world files, databases, ownership records and external dependencies. Verify recovery with a returning character and a changed structure. |
| `CubicOdyssey`, `Dragonhold`, `EchoesofElysium`, `HEAT`, `Hurtworld`, `OLOW`, `PlanesOfPain`, `ROK`, `Riftbreaker` | Confirm current server distribution, branch and executable. Check [Cubic Odyssey's beta designation](https://steamdb.info/app/3858450/depots/) and the [Echoes Windows depot](https://steamdb.info/app/2915100/depots/). Identify the save root and clean shutdown signal before automating updates. |
| `Automobilista2`, `BoB`, `BW`, `Brink`, `CodBo3`, `ONSET`, `ROR2`, `Shatterline`, `TABG` | Prove private hosting and compatible clients still work. Record any required backend, supported match type, restart behavior and persistent settings. Test a full session and server exit. |

## 4. Access and product checks · 13 profiles

| Profiles | Prerequisite and first test |
| --- | --- |
| `Factorio` | 427520 identifies the game. The [free headless package](https://factorio.com/download) targets Linux. Verify an authorized Windows build, start an explicit [save archive](https://wiki.factorio.com/Multiplayer) and confirm shutdown saves the intended world. |
| `ARMA3`, `DAYZ` | [Arma 3](https://community.bohemia.net/wiki/Arma_3_Dedicated_Server) documents Steam login without requiring game ownership for the server. Verify DayZ access separately. Isolate profiles and mission data, then validate each admin shutdown path and persistence store. |
| `FarmingSimulator22`, `FarmingSimulator25` | Confirm per-edition server activation, simultaneous hosting and play, and DLC rights with the publisher. Test controller and child shutdown, then restore the selected career slot and mods. |
| `GTA5`, `REDM` | Verify [Cfx registration](https://docs.fivem.net/docs/server-manual/setting-up-a-server-vanilla/) and the correct [FXServer game selection and quit command](https://docs.fivem.net/docs/server-manual/server-commands/). Verify resource state and any external database can be recovered consistently. |
| `SE` | [Keen](https://www.spaceengineersgame.com/dedicated-servers/) describes anonymous 298740 and a licensed account prerequisite for obtaining files. Confirm the authorized acquisition path. Test local console mode, world selection and graceful exit before considering services. |
| `Hytale` | Confirm [Java 25, server assets and device authorization](https://support.hytale.com/hc/en-us/articles/45326769420827-Hytale-Server-Manual). Test expired authorization and recovery of the universe directory with credentials kept separate. |
| `CSGO`, `SDK2013` | Verify a compatible legacy client for [740](https://steamdb.info/app/740/) and identify playable mod content for [244310](https://steamdb.info/app/244310/). Require a successful map load, query and clean exit for each. Keep Counter-Strike 2 separate. |
| `JediAcademy`, `UT2004` | Establish lawful media and server executable availability. [13230](https://steamdb.info/app/13230/) identifies the retail game. Verify local join, map rotation, saved configuration and console shutdown before promising discovery. |

## When to change a profile's status

1. **Record access.** Identify the Windows distribution, entitlement, application ID where applicable, branch, resolved build, executable and runtime. [Valve](https://partner.steamgames.com/doc/sdk/uploading/distributing_gs) makes anonymous access publisher-controlled. Treat SteamDB listings as secondary evidence. Verify installation independently from public registration and client ownership.
2. **Isolate instances.** Use two disposable instances with different ports, settings and save locations. Restrict shared files to verified stock content for the same game, branch, build, architecture and content selection. Update one instance and check that the other stays unchanged.
3. **Confirm readiness.** Check the expected map or world and a game-specific readiness signal. Distinguish zero players from a failed or stale query. Skip empty-server maintenance when the count is unknown.
4. **Stop and recover.** Change persistent state, request a supported save and shutdown, confirm all owned processes exit and ports are released, then verify the offline archive. Restore to an isolated destination and confirm the change survives a second launch.
5. **Exercise failures.** Test denied access, a locked file, missing content, a stop timeout and a corrupt archive. Report the failed step, preserve the working instance and halt the dependent update or restart. Keep credentials out of logs and shared artifacts.
6. **Report the evidence.** Record simulated tests, local server runs, multiplayer joins and modded-client checks separately. A passing sibling profile never promotes another variant automatically.
