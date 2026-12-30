# Game compatibility

The 99 catalogue entries have 98 launch adapters. Two Project Zomboid entries share one Build 42 adapter. **Five profiles have passed isolated Windows server tests.** The remaining 94 are experimental. Multiplayer joins have not been verified. There are 52 prepared-folder imports and 47 SteamCMD profiles, counting editions separately.

## Using the catalogue with WindowsGSM plugins

**Bundled** and **Mapped** keep all 99 original profiles available. **Installed** shows your plugin declarations. Select **View bundled profile** to see the shipped launcher for a matching code. Imported C# never runs. The manager does not transfer a plugin’s executable, credentials or custom hooks to the bundled launcher.

The **Capability to review** filter distinguishes launch failures, partial tests and profiles awaiting their first live test. A successful download only verifies installation. Check the trial notes before relying on automatic startup.

## What the tests cover

- **Tested locally** covers Valheim Steam, Valheim Crossplay, Unturned LAN, Garry’s Mod and Deathmatch Classic on Windows. An unlisted Valheim world started, saved, shut down cleanly and relaunched after backup and restore. Unturned loaded PEI, answered a query with zero players, accepted Shutdown through a private Windows console and produced a verified backup and restore. The test used a loopback bind for gameplay. Its query port listened on all interfaces. Valheim Crossplay registered a PlayFab lobby and received an active session code on Windows. Open **Join details** in the running manager to see it. Use the code and password from a client with crossplay enabled. No multiplayer client has joined during these tests.
- [Garry’s Mod](Source-games.md) passed two launches, shutdown, a 2,382-file backup and restore, and a separate console player-count test. Its UDP query did not answer.
- **Experimental** means that live testing is incomplete. This includes two Project Zomboid profiles that share the Build 42 adapter. [An isolated 42.23.0 server](Zomboid-verification.md) passed startup, save, clean shutdown and a 74-file backup and restore on Windows using a loopback-only test configuration. The Steam-enabled launch, multiplayer joins and production installer still need separate verification.
- [Deathmatch Classic](HLDS.md) loaded dmc_dm2 and exited cleanly from its native Windows console. The UDP player query did not respond. See [the other six GoldSrc trials](HLDS.md) for installation and launch results.
- [Terraria](Dedicated-games.md) generated two worlds, stopped cleanly and recovered a test world. The Windows server opened wildcard sockets despite its IP setting. Relaunch and private networking remain unverified.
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
| 7 Days to Die | `SDTD` | SteamCMD | Experimental |
| 7 Days to Die (Experimental Beta) | `SDTD_ExperimentalBeta` | SteamCMD | Experimental |
| ARK: Survival Ascended | `ArkSurvivalAscended` | SteamCMD | Experimental |
| ARK: Survival Ascended (Server API) | `ArkSAwithServerAPI` | Local import | Experimental |
| ARK: Survival Evolved | `ARKSE` | SteamCMD | Experimental |
| Arma 3 | `ARMA3` | Local import | Experimental |
| Arma Reforger | `ArmaReforger` | SteamCMD | Experimental |
| ASKA | `ASKA` | Local import | Experimental, operator, external saves |
| Astro Colony | `AstroColony` | SteamCMD | Experimental |
| Automobilista 2 | `Automobilista2` | Local import | Experimental |
| Avorion | `AVORION` | SteamCMD | Experimental |
| Barotrauma | `BT` | Local import | Experimental |
| Beasts of Bermuda | `BoB` | SteamCMD | Experimental |
| Blackwake | `BW` | Local import | Experimental |
| Brink | `Brink` | Local import | Experimental |
| Call of Duty: Black Ops III | `CodBo3` | Local import | Experimental |
| Conan Exiles | `CE` | SteamCMD | Experimental |
| Conan Exiles (Legacy) | `ConanExilesLegacy` | Local import | Experimental |
| Core Keeper | `CoreKeeper` | Local import | Experimental |
| Counter-Strike 1.6 | `CS` | SteamCMD | Experimental, launch failed |
| Counter-Strike: Condition Zero | `CSCZ` | SteamCMD | Experimental, launch failed |
| Counter-Strike: Global Offensive | `CSGO` | Local import | Experimental |
| Counter-Strike: Source | `CSS` | SteamCMD | Experimental |
| Cubic Odyssey | `CubicOdyssey` | SteamCMD | Experimental |
| Day of Defeat | `DOD` | SteamCMD | Experimental, launch failed |
| Day of Defeat: Source | `DODS` | SteamCMD | Experimental |
| DayZ | `DAYZ` | Local import | Experimental |
| Deathmatch Classic | `DMC` | SteamCMD | Tested locally |
| Dragonhold | `Dragonhold` | Local import | Experimental, operator, external saves |
| Echoes of Elysium | `EchoesofElysium` | Local import | Experimental, operator |
| Eco | `ECO` | SteamCMD | Experimental |
| Empyrion – Galactic Survival | `EGS` | Local import | Experimental |
| Enshrouded | `Enshrouded` | SteamCMD | Experimental |
| Factorio | `Factorio` | Local import | Experimental |
| Farming Simulator 22 | `FarmingSimulator22` | Local import | Experimental |
| Farming Simulator 25 | `FarmingSimulator25` | Local import | Experimental |
| Garry's Mod | `GMOD` | SteamCMD | Tested locally |
| Grand Theft Auto V (FiveM) | `GTA5` | Local import | Experimental |
| Ground Branch | `GroundBranch` | SteamCMD | Experimental |
| Half-Life 2: Deathmatch | `HL2DM` | SteamCMD | Experimental |
| Half-Life: Opposing Force | `HLOF` | SteamCMD | Experimental, launch failed |
| Heat | `HEAT` | Local import | Experimental, operator |
| HumanitZ | `HumanitZ` | Local import | Experimental |
| Hurtworld | `Hurtworld` | Local import | Experimental |
| Hytale | `Hytale` | Local import | Experimental |
| Insurgency | `INS` | SteamCMD | Experimental |
| Insurgency: Sandstorm | `INSS` | SteamCMD | Experimental |
| Left 4 Dead 2 | `L4D2` | SteamCMD | Experimental |
| Longvinter | `Longvinter` | Local import | Experimental |
| Minecraft: All the Mods 10 | `ATM10` | Local import | Experimental |
| Minecraft: Bedrock Edition | `MCBE` | Local import | Experimental |
| Minecraft: Forge | `ForgeMC` | Local import | Experimental |
| Minecraft: Java Edition | `MC` | Local import | Experimental |
| Minecraft: NeoForge | `NeoForge` | Local import | Experimental |
| Minecraft: Paper | `PaperMC` | Local import | Experimental |
| Minecraft: Pocket Edition (PocketMine-MP) | `MCPE` | Local import | Experimental |
| Mordhau | `MORDHAU` | SteamCMD | Experimental |
| Nightingale | `Nightingale` | SteamCMD | Experimental |
| No More Room in Hell | `NMRIH` | SteamCMD | Experimental |
| No One Survived | `NoOneSurvived` | Local import | Experimental |
| Nuclear Dawn | `NuclearDawn` | SteamCMD | Experimental |
| Onset | `ONSET` | Local import | Experimental |
| Outlaws of the Old West | `OLOW` | SteamCMD | Experimental |
| Over The Top: WWI | `OverTheTopWW2` | Local import | Experimental |
| Plains of Pain | `PlanesOfPain` | Local import | Experimental |
| Post Scriptum (Squad 44) | `PS` | SteamCMD | Experimental |
| Project Zomboid | `ProjectZomboid` | Project Zomboid Build 42 | Experimental |
| Project Zomboid (Build 42) | `ProjectZomboid42` | Project Zomboid Build 42 | Experimental |
| Red Dead Redemption 2 (RedM) | `REDM` | Local import | Experimental |
| Reign of Kings | `ROK` | Local import | Experimental, operator |
| Ricochet | `RCC` | SteamCMD | Experimental, launch failed |
| Rising World | `RisingWorld` | SteamCMD | Experimental |
| Risk of Rain 2 | `ROR2` | SteamCMD | Experimental |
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
| Team Fortress 2 | `TF2` | SteamCMD | Experimental |
| Team Fortress 2 (64-bit) | `TF2_64bit` | SteamCMD | Experimental |
| Team Fortress Classic | `TFC` | SteamCMD | Experimental, launch failed |
| Terraria | `Terraria` | Local import | Experimental, partial test, check firewall |
| The Forest | `TF` | Local import | Experimental |
| The Riftbreaker | `Riftbreaker` | Local import | Experimental, operator, external saves |
| Totally Accurate Battlegrounds | `TABG` | Local import | Experimental |
| Unreal Tournament 2004 | `UT2004` | Local import | Experimental |
| Unturned | `UNT` | Unturned LAN | Tested locally |
| Valheim | `Valheim` | Valheim Steam | Tested locally |
| Valheim (Crossplay) | `ValheimCrossplay` | Valheim PlayFab | Tested locally |
| Vintage Story | `VTS` | Local import | Experimental |
| Voyagers of Nera | `VoyagersOfNera` | Local import | Experimental |
| Windrose | `Windrose` | Local import | Experimental |
| Zombie Panic! Source | `ZPS` | SteamCMD | Experimental |
