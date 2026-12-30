# Game compatibility

The 99 catalogue entries have 98 launch adapters. Two Project Zomboid entries share one Build 42 adapter. **33 profiles passed isolated Windows tests on 32 distinct adapters.** The remaining 66 are experimental. Multiplayer joins have not been verified. There are 52 folder-only profiles and 47 SteamCMD profiles, counting editions separately. Nuclear Dawn also supports a dedicated folder when the anonymous download is incomplete.

The [live-test queue](Live-test-queue.md) lists required files, ports, launch checks and shutdown steps for each of the 99 profiles.

The separate [Game plugins tab](Game-plugins.md) adds 191 converted recipes. The 96 additional attended Windows profiles and the Linux runner are experimental. Recipe and file checks do not count as a live launch.

## Using the catalogue with WindowsGSM plugins

**Bundled** and **Mapped** keep all 99 original profiles available. **Installed** shows your plugin declarations. Select **View bundled profile** to see the shipped launcher for a matching code. Imported C# never runs. The manager does not transfer a plugin’s executable, credentials or custom hooks to the bundled launcher.

The **Capability to review** filter distinguishes launch failures, partial tests and profiles awaiting their first live test. A successful download only verifies installation. Check the trial notes before relying on automatic startup.

## What the tests cover

- **Tested locally** means the specific Windows server mode was observed loading and stopping. See the table for each result. An unlisted Valheim world started, saved, shut down cleanly and relaunched after backup and restore. Unturned loaded PEI, answered a query with zero players, accepted Shutdown through a private Windows console and produced a verified backup and restore. The test used a loopback bind for gameplay. Its query port listened on all interfaces. Valheim Crossplay registered a PlayFab lobby and received an active session code on Windows. Open **Join details** in the running manager to see it. Use the code and password from a client with crossplay enabled. No multiplayer client has joined during these tests.
- [Source console tests](Source-games.md#private-source-consoles) verified HL2DM, DODS, CSS. Each loaded its own map with the requested host name, confirmed zero players via the private console and released its lock and loopback ports after one quit.
- [Garry’s Mod](Source-games.md) passed two launches, shutdown, a 2,382-file backup and restore, and a separate console player-count test. Its UDP query did not answer.
- [Project Zomboid](Zomboid-verification.md) passed two starts on Build 42.23.0 with **Local only · this PC** selected. The 78-file backup restored the test world and both sessions saved and quit cleanly. Both entries use one runtime. Steam hosting and player joins remain experimental.
- [All seven GoldSrc profiles](HLDS.md) loaded their assigned maps on loopback and stopped cleanly. The six failed first launches were retested on fresh installations. The private Windows console reader also returned the correct empty count on Condition Zero. The network query did not answer.
- [Vintage Story](Dedicated-games.md) passed local TCP and UDP checks, a 9,846-file backup and recovery, and a second launch from the restored world. Authentication and client joins remain untested.
- [Zombie Panic! Source](Source-games.md#zombie-panic-source) loaded the map and stopped on loopback. Player polling is disabled. Counts, password enforcement and client joins remain unverified.
- [Team Fortress 2](Source-games.md#additional-windows-trials) passed separate 32-bit and 64-bit tests. Each server loaded ctf_2fort with 24 slots and quit cleanly.
- [Left 4 Dead 2](Source-games.md#additional-windows-trials) passed the four-slot co-op launch, private console check and clean shutdown on loopback.
- [Additional Source trials](Source-games.md#additional-windows-trials) confirmed Broadway and a clean quit in No More Room in Hell after aligning Steam runtime libraries. The Insurgency console confirmed `market.bsp` and 0 of 16 humans. Its three listeners stayed on loopback and a normal quit released the TCP reservation.
- [Automobilista 2](Arena-games.md) loaded a private Sports Play configuration, bound the UDP game port on loopback and accepted Ctrl+C. The configuration was restored byte for byte and loaded again. A race and player joins remain untested.
- [Rising World](Frontier-games.md#rising-world-trial) reached readiness and restored all 15 world databases. Explicit permission is required because Steam can open UDP sockets on every interface.
- **Empyrion** created a world and started a playfield in a password-protected, unlisted trial. Its TCP and UDP game sockets listened on all interfaces. Ctrl+C timed out. The dedicated server and its playfield both required forced shutdown. The processes, lock and ports cleared. Clean saves, recovery and client joins remain unverified.
- [Avorion and Barotrauma](Strategy-games.md) passed unlisted startup and shutdown tests. [Bedrock](Minecraft-games.md) signed in to NetherNet and accepted a TCP connection. All three used wildcard UDP sockets.
- [Terraria](Dedicated-games.md#terraria-on-windows) loaded the restored world with `-nogns` on direct TCP. Only a loopback listener was present. A single exit saved the world and released the port.
- Synthetic storage tests cover every catalogue row. They recover the selected scope for 91 whole installations, four data folders and one Unturned Servers folder. Three games with external saves explicitly refuse managed recovery.
- [Seven profiles require an operator](Attended-games.md). Save and exit in the game window. These profiles have no scheduled restart or unattended startup. Three have external saves and require independent backups.

## Installation and data

- Setup guides cover [additional dedicated games](Arena-games.md), [classic games](Classic-games.md), [frontier games](Frontier-games.md), [legacy games](Legacy-games.md), [licensed installations](Licensed-games.md), [strategy games](Strategy-games.md), [survival games](Survival-games.md), [tactical games](Tactical-games.md) and [world servers](World-games.md).
- [Source and GoldSrc](Source-games.md) use fixed Windows launchers and maps.
- [Minecraft variants](Minecraft-games.md) require prepared, trusted server folders and applicable license acceptance by the operator.
- [ARK, Conan and Space Engineers](Hosting-games.md), [additional dedicated games](Dedicated-games.md) and [OpenJK, FXServer and Hytale](Sandbox-games.md) have separate setup and shutdown requirements.
- New full-install backups include software, configuration, saved games, plugins and potentially private credentials. Keep them private. Plan for space for both a snapshot and a ZIP, plus a safety snapshot during restore. Existing full-install instances cannot use stock sync or in-place Steam updates. Stage a different version as a fresh instance.

## Steam builds

84 catalogue profiles have a bundled Steam application ID, representing 72 different IDs. With a verified SteamCMD selected, choose **Check public branches** on a profile to inspect its available public builds. This reads Steam metadata without installing a game. A shared client or server ID does not guarantee a download or a usable dedicated server. Entries imported from a plugin must match the bundled code and application ID. Private branches are omitted.

## Included profiles

Use the profile code to distinguish variants. The table excludes optional plugin imports and additional Discover listings.

| Profile | Code | Adapter | Status |
| --- | --- | --- | --- |
| 7 Days to Die | `SDTD` | SteamCMD | Experimental, launch failed, platform sign-in stopped world startup |
| 7 Days to Die (Experimental Beta) | `SDTD_ExperimentalBeta` | SteamCMD | Experimental |
| ARK: Survival Ascended | `ArkSurvivalAscended` | SteamCMD | Experimental |
| ARK: Survival Ascended (Server API) | `ArkSAwithServerAPI` | Local import | Experimental |
| ARK: Survival Evolved | `ARKSE` | SteamCMD | Experimental |
| Arma 3 | `ARMA3` | Local import | Experimental |
| Arma Reforger | `ArmaReforger` | SteamCMD | Tested locally, loopback registration |
| ASKA | `ASKA` | Local import | Experimental, operator, external saves |
| Astro Colony | `AstroColony` | SteamCMD | Experimental |
| Automobilista 2 | `Automobilista2` | Local import | Tested locally, Sports Play |
| Avorion | `AVORION` | SteamCMD | Tested locally, unlisted galaxy |
| Barotrauma | `BT` | Local import | Tested locally, private lobby only |
| Beasts of Bermuda | `BoB` | SteamCMD | Experimental |
| Blackwake | `BW` | Local import | Experimental, partial test, game and query bound on all interfaces and Unity crashed during shutdown |
| Brink | `Brink` | Local import | Experimental |
| Call of Duty: Black Ops III | `CodBo3` | Local import | Experimental |
| Conan Exiles | `CE` | SteamCMD | Experimental |
| Conan Exiles (Legacy) | `ConanExilesLegacy` | Local import | Experimental |
| Core Keeper | `CoreKeeper` | Local import | Tested locally, protected direct session |
| Counter-Strike 1.6 | `CS` | SteamCMD | Tested locally |
| Counter-Strike: Condition Zero | `CSCZ` | SteamCMD | Tested locally |
| Counter-Strike: Global Offensive | `CSGO` | Local import | Experimental |
| Counter-Strike: Source | `CSS` | SteamCMD | Tested locally |
| Cubic Odyssey | `CubicOdyssey` | SteamCMD | Experimental, partial test, private lobby and clean exit confirmed, game port and client join unverified |
| Day of Defeat | `DOD` | SteamCMD | Tested locally |
| Day of Defeat: Source | `DODS` | SteamCMD | Tested locally |
| DayZ | `DAYZ` | Local import | Experimental |
| Deathmatch Classic | `DMC` | SteamCMD | Tested locally |
| Dragonhold | `Dragonhold` | Local import | Experimental, operator, external saves |
| Echoes of Elysium | `EchoesofElysium` | Local import | Experimental, operator |
| Eco | `ECO` | SteamCMD | Experimental, launch failed, authentication |
| Empyrion – Galactic Survival | `EGS` | Local import | Experimental, partial test, world created but server and playfield required forced shutdown |
| Enshrouded | `Enshrouded` | SteamCMD | Experimental |
| Factorio | `Factorio` | Local import | Experimental |
| Farming Simulator 22 | `FarmingSimulator22` | Local import | Experimental |
| Farming Simulator 25 | `FarmingSimulator25` | Local import | Experimental |
| Garry's Mod | `GMOD` | SteamCMD | Tested locally |
| Grand Theft Auto V (FiveM) | `GTA5` | Local import | Experimental |
| Ground Branch | `GroundBranch` | SteamCMD | Experimental |
| Half-Life 2: Deathmatch | `HL2DM` | SteamCMD | Tested locally |
| Half-Life: Opposing Force | `HLOF` | SteamCMD | Tested locally |
| Heat | `HEAT` | Local import | Experimental, operator |
| HumanitZ | `HumanitZ` | Local import | Experimental |
| Hurtworld | `Hurtworld` | Local import | Experimental |
| Hytale | `Hytale` | Local import | Experimental |
| Insurgency | `INS` | SteamCMD | Tested locally, protected TCP port |
| Insurgency: Sandstorm | `INSS` | SteamCMD | Experimental, partial test, managed shutdown pending |
| Left 4 Dead 2 | `L4D2` | SteamCMD | Tested locally |
| Longvinter | `Longvinter` | Local import | Experimental |
| Minecraft: All the Mods 10 | `ATM10` | Local import | Experimental |
| Minecraft: Bedrock Edition | `MCBE` | Local import | Tested locally, NetherNet signaling only |
| Minecraft: Forge | `ForgeMC` | Local import | Experimental |
| Minecraft: Java Edition | `MC` | Local import | Experimental |
| Minecraft: NeoForge | `NeoForge` | Local import | Experimental |
| Minecraft: Paper | `PaperMC` | Local import | Experimental |
| Minecraft: Pocket Edition (PocketMine-MP) | `MCPE` | Local import | Experimental |
| Mordhau | `MORDHAU` | SteamCMD | Experimental |
| Nightingale | `Nightingale` | SteamCMD | Experimental |
| No More Room in Hell | `NMRIH` | SteamCMD | Tested locally, Broadway with matched Steam libraries |
| No One Survived | `NoOneSurvived` | Local import | Experimental |
| Nuclear Dawn | `NuclearDawn` | SteamCMD or dedicated folder | Tested locally, dedicated folder, downtown |
| Onset | `ONSET` | Local import | Tested locally, unlisted local startup |
| Outlaws of the Old West | `OLOW` | SteamCMD | Experimental |
| Over The Top: WWI | `OverTheTopWW2` | Local import | Experimental |
| Plains of Pain | `PlanesOfPain` | Local import | Experimental |
| Post Scriptum (Squad 44) | `PS` | SteamCMD | Experimental |
| Project Zomboid | `ProjectZomboid` | Project Zomboid Build 42 | Tested locally, local-only mode |
| Project Zomboid (Build 42) | `ProjectZomboid42` | Project Zomboid Build 42 | Tested locally, local-only mode |
| Red Dead Redemption 2 (RedM) | `REDM` | Local import | Experimental |
| Reign of Kings | `ROK` | Local import | Experimental, operator |
| Ricochet | `RCC` | SteamCMD | Tested locally |
| Rising World | `RisingWorld` | SteamCMD | Tested locally, external networking requires permission |
| Risk of Rain 2 | `ROR2` | SteamCMD | Experimental, empty public depot |
| RuneScape: Dragonwilds | `RunescapeDragonwilds` | Local import | Experimental, operator |
| Rust | `RUST` | SteamCMD | Experimental |
| SCP: Secret Laboratory | `SCPSL` | Local import | Experimental |
| SCUM | `SCUM` | Local import | Experimental |
| Shatterline | `Shatterline` | Local import | Experimental |
| Soulmask | `Soulmask` | SteamCMD | Experimental |
| Source SDK Base 2013 | `SDK2013` | Local import | Experimental |
| Space Engineers | `SE` | SteamCMD | Experimental |
| Squad | `SQ` | SteamCMD | Experimental |
| Star Wars Jedi Knight: Jedi Academy | `JediAcademy` | Local import | Experimental |
| Stormworks: Build and Rescue | `SW` | Local import | Experimental |
| Team Fortress 2 | `TF2` | SteamCMD | Tested locally |
| Team Fortress 2 (64-bit) | `TF2_64bit` | SteamCMD | Tested locally |
| Team Fortress Classic | `TFC` | SteamCMD | Tested locally |
| Terraria | `Terraria` | Local import | Tested locally, loopback |
| The Forest | `TF` | Local import | Experimental |
| The Riftbreaker | `Riftbreaker` | Local import | Experimental, operator, external saves |
| Totally Accurate Battlegrounds | `TABG` | Local import | Experimental |
| Unreal Tournament 2004 | `UT2004` | Local import | Experimental |
| Unturned | `UNT` | Unturned LAN | Tested locally |
| Valheim | `Valheim` | Valheim Steam | Tested locally |
| Valheim (Crossplay) | `ValheimCrossplay` | Valheim PlayFab | Tested locally |
| Vintage Story | `VTS` | Local import | Tested locally |
| Voyagers of Nera | `VoyagersOfNera` | Local import | Experimental |
| Windrose | `Windrose` | Local import | Experimental |
| Zombie Panic! Source | `ZPS` | SteamCMD | Tested locally |
