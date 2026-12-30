# Game compatibility

The catalogue contains **99 profiles**, including editions and variants. **46** have game-specific controls. The remaining **53** have catalogue information only. A working launch definition does not prove that a client can join or a specific game build can save and restart.

## What the tests cover

- **Tested locally** covers Valheim Steam, Valheim Crossplay and Unturned LAN on Windows. An unlisted Valheim world started, saved, shut down cleanly and relaunched after backup and restore. Unturned loaded PEI, answered a query with zero players, accepted Shutdown through a private Windows console and produced a verified backup and restore. The test used a loopback bind for gameplay. Its query port listened on all interfaces. Valheim Crossplay registered a PlayFab lobby and received an active session code on Windows. Open **Join details** in the running manager to see it. Use the code and password from a client with crossplay enabled. No multiplayer client has joined during these tests.
- **Experimental** means that live testing is incomplete. This includes two Project Zomboid profiles that share the Build 42 adapter. [An isolated 42.23.0 server](Zomboid-verification.md) passed startup, save, clean shutdown and a 74-file backup and restore on Windows using a loopback-only test configuration. The Steam-enabled launch, multiplayer joins and production installer still need separate verification.
- **Metadata only** means the catalogue can identify the profile. A listing alone does not establish installation, access or compatibility.

## Installation and data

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
| ARK: Survival Ascended (Server API) | `ArkSAwithServerAPI` | — | Metadata only |
| ARK: Survival Evolved | `ARKSE` | SteamCMD | Experimental |
| Arma 3 | `ARMA3` | — | Metadata only |
| Arma Reforger | `ArmaReforger` | — | Metadata only |
| ASKA | `ASKA` | — | Metadata only |
| Astro Colony | `AstroColony` | — | Metadata only |
| Automobilista 2 | `Automobilista2` | — | Metadata only |
| Avorion | `AVORION` | — | Metadata only |
| Barotrauma | `BT` | — | Metadata only |
| Beasts of Bermuda | `BoB` | — | Metadata only |
| Blackwake | `BW` | — | Metadata only |
| Brink | `Brink` | — | Metadata only |
| Call of Duty: Black Ops III | `CodBo3` | — | Metadata only |
| Conan Exiles | `CE` | SteamCMD | Experimental |
| Conan Exiles (Legacy) | `ConanExilesLegacy` | — | Metadata only |
| Core Keeper | `CoreKeeper` | — | Metadata only |
| Counter-Strike 1.6 | `CS` | SteamCMD | Experimental |
| Counter-Strike: Condition Zero | `CSCZ` | SteamCMD | Experimental |
| Counter-Strike: Global Offensive | `CSGO` | — | Metadata only |
| Counter-Strike: Source | `CSS` | SteamCMD | Experimental |
| Cubic Odyssey | `CubicOdyssey` | — | Metadata only |
| Day of Defeat | `DOD` | SteamCMD | Experimental |
| Day of Defeat: Source | `DODS` | SteamCMD | Experimental |
| DayZ | `DAYZ` | — | Metadata only |
| Deathmatch Classic | `DMC` | SteamCMD | Experimental |
| Dragonhold | `Dragonhold` | — | Metadata only |
| Echoes of Elysium | `EchoesofElysium` | — | Metadata only |
| Eco | `ECO` | SteamCMD | Experimental |
| Empyrion – Galactic Survival | `EGS` | — | Metadata only |
| Enshrouded | `Enshrouded` | SteamCMD | Experimental |
| Factorio | `Factorio` | Local import | Experimental |
| Farming Simulator 22 | `FarmingSimulator22` | — | Metadata only |
| Farming Simulator 25 | `FarmingSimulator25` | — | Metadata only |
| Garry's Mod | `GMOD` | SteamCMD | Experimental |
| Grand Theft Auto V (FiveM) | `GTA5` | Local import | Experimental |
| Ground Branch | `GroundBranch` | — | Metadata only |
| Half-Life 2: Deathmatch | `HL2DM` | SteamCMD | Experimental |
| Half-Life: Opposing Force | `HLOF` | SteamCMD | Experimental |
| Heat | `HEAT` | — | Metadata only |
| HumanitZ | `HumanitZ` | — | Metadata only |
| Hurtworld | `Hurtworld` | — | Metadata only |
| Hytale | `Hytale` | Local import | Experimental |
| Insurgency | `INS` | SteamCMD | Experimental |
| Insurgency: Sandstorm | `INSS` | — | Metadata only |
| Left 4 Dead 2 | `L4D2` | SteamCMD | Experimental |
| Longvinter | `Longvinter` | — | Metadata only |
| Minecraft: All the Mods 10 | `ATM10` | Local import | Experimental |
| Minecraft: Bedrock Edition | `MCBE` | Local import | Experimental |
| Minecraft: Forge | `ForgeMC` | Local import | Experimental |
| Minecraft: Java Edition | `MC` | Local import | Experimental |
| Minecraft: NeoForge | `NeoForge` | Local import | Experimental |
| Minecraft: Paper | `PaperMC` | Local import | Experimental |
| Minecraft: Pocket Edition (PocketMine-MP) | `MCPE` | Local import | Experimental |
| Mordhau | `MORDHAU` | — | Metadata only |
| Nightingale | `Nightingale` | — | Metadata only |
| No More Room in Hell | `NMRIH` | SteamCMD | Experimental |
| No One Survived | `NoOneSurvived` | — | Metadata only |
| Nuclear Dawn | `NuclearDawn` | SteamCMD | Experimental |
| Onset | `ONSET` | — | Metadata only |
| Outlaws of the Old West | `OLOW` | — | Metadata only |
| Over The Top: WWI | `OverTheTopWW2` | — | Metadata only |
| Plains of Pain | `PlanesOfPain` | — | Metadata only |
| Post Scriptum (Squad 44) | `PS` | — | Metadata only |
| Project Zomboid | `ProjectZomboid` | Project Zomboid Build 42 | Experimental |
| Project Zomboid (Build 42) | `ProjectZomboid42` | Project Zomboid Build 42 | Experimental |
| Red Dead Redemption 2 (RedM) | `REDM` | Local import | Experimental |
| Reign of Kings | `ROK` | — | Metadata only |
| Ricochet | `RCC` | SteamCMD | Experimental |
| Rising World | `RisingWorld` | — | Metadata only |
| Risk of Rain 2 | `ROR2` | — | Metadata only |
| RuneScape: Dragonwilds | `RunescapeDragonwilds` | — | Metadata only |
| Rust | `RUST` | SteamCMD | Experimental |
| SCP: Secret Laboratory | `SCPSL` | — | Metadata only |
| SCUM | `SCUM` | — | Metadata only |
| Shatterline | `Shatterline` | — | Metadata only |
| Soulmask | `Soulmask` | — | Metadata only |
| Source SDK Base 2013 | `SDK2013` | — | Metadata only |
| Space Engineers | `SE` | SteamCMD | Experimental |
| Squad | `SQ` | — | Metadata only |
| Star Wars Jedi Knight: Jedi Academy | `JediAcademy` | Local import | Experimental |
| Stormworks: Build and Rescue | `SW` | — | Metadata only |
| Team Fortress 2 | `TF2` | SteamCMD | Experimental |
| Team Fortress 2 (64-bit) | `TF2_64bit` | SteamCMD | Experimental |
| Team Fortress Classic | `TFC` | SteamCMD | Experimental |
| Terraria | `Terraria` | Local import | Experimental |
| The Forest | `TF` | — | Metadata only |
| The Riftbreaker | `Riftbreaker` | — | Metadata only |
| Totally Accurate Battlegrounds | `TABG` | — | Metadata only |
| Unreal Tournament 2004 | `UT2004` | — | Metadata only |
| Unturned | `UNT` | Unturned LAN | Tested locally |
| Valheim | `Valheim` | Valheim Steam | Tested locally |
| Valheim (Crossplay) | `ValheimCrossplay` | Valheim PlayFab | Tested locally |
| Vintage Story | `VTS` | Local import | Experimental |
| Voyagers of Nera | `VoyagersOfNera` | — | Metadata only |
| Windrose | `Windrose` | — | Metadata only |
| Zombie Panic! Source | `ZPS` | SteamCMD | Experimental |
