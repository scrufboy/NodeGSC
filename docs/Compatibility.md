# Game compatibility

The catalogue includes **99 profiles**. A profile can represent a game, edition, mod loader or server variant. Five profiles map to four game adapters. The remaining 94 profiles appear for reference and have no server controls.

## What the tests cover

- **Tested locally** covers Valheim Steam, Valheim Crossplay and Unturned LAN on Windows. An unlisted Valheim world started, saved, shut down cleanly and relaunched after backup and restore. Unturned loaded PEI, answered a query with zero players, accepted Shutdown through a private Windows console and produced a verified backup and restore. The test used a loopback bind for gameplay. Its query port listened on all interfaces. Valheim Crossplay registered a PlayFab lobby and received an active session code on Windows. Open **Join details** in the running manager to see it. Use the code and password from a client with crossplay enabled. No multiplayer client has joined during these tests.
- **Experimental** covers two Project Zomboid profiles that share the Build 42 adapter. [An isolated 42.23.0 server](Zomboid-verification.md) passed startup, save, clean shutdown and a 74-file backup and restore on Windows using a loopback-only test configuration. The Steam-enabled launch, multiplayer joins and production installer still need separate verification.
- **Metadata only** means the catalogue can identify the profile. A listing alone does not establish installation, access or compatibility.

## Steam builds

84 catalogue profiles have a bundled Steam application ID, representing 72 different IDs. With a verified SteamCMD selected, choose **Check public branches** on a profile to inspect its available public builds. This reads Steam metadata without installing a game. A shared client or server ID does not guarantee a download or a usable dedicated server. Entries imported from a plugin must match the bundled code and application ID. Private branches are omitted.

## Included profiles

Use the profile code to distinguish variants. The table excludes optional plugin imports and additional Discover listings.

| Profile | Code | Adapter | Status |
| --- | --- | --- | --- |
| 7 Days to Die | `SDTD` | — | Metadata only |
| 7 Days to Die (Experimental Beta) | `SDTD_ExperimentalBeta` | — | Metadata only |
| ARK: Survival Ascended | `ArkSurvivalAscended` | — | Metadata only |
| ARK: Survival Ascended (Server API) | `ArkSAwithServerAPI` | — | Metadata only |
| ARK: Survival Evolved | `ARKSE` | — | Metadata only |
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
| Conan Exiles | `CE` | — | Metadata only |
| Conan Exiles (Legacy) | `ConanExilesLegacy` | — | Metadata only |
| Core Keeper | `CoreKeeper` | — | Metadata only |
| Counter-Strike 1.6 | `CS` | — | Metadata only |
| Counter-Strike: Condition Zero | `CSCZ` | — | Metadata only |
| Counter-Strike: Global Offensive | `CSGO` | — | Metadata only |
| Counter-Strike: Source | `CSS` | — | Metadata only |
| Cubic Odyssey | `CubicOdyssey` | — | Metadata only |
| Day of Defeat | `DOD` | — | Metadata only |
| Day of Defeat: Source | `DODS` | — | Metadata only |
| DayZ | `DAYZ` | — | Metadata only |
| Deathmatch Classic | `DMC` | — | Metadata only |
| Dragonhold | `Dragonhold` | — | Metadata only |
| Echoes of Elysium | `EchoesofElysium` | — | Metadata only |
| Eco | `ECO` | — | Metadata only |
| Empyrion – Galactic Survival | `EGS` | — | Metadata only |
| Enshrouded | `Enshrouded` | — | Metadata only |
| Factorio | `Factorio` | — | Metadata only |
| Farming Simulator 22 | `FarmingSimulator22` | — | Metadata only |
| Farming Simulator 25 | `FarmingSimulator25` | — | Metadata only |
| Garry's Mod | `GMOD` | — | Metadata only |
| Grand Theft Auto V (FiveM) | `GTA5` | — | Metadata only |
| Ground Branch | `GroundBranch` | — | Metadata only |
| Half-Life 2: Deathmatch | `HL2DM` | — | Metadata only |
| Half-Life: Opposing Force | `HLOF` | — | Metadata only |
| Heat | `HEAT` | — | Metadata only |
| HumanitZ | `HumanitZ` | — | Metadata only |
| Hurtworld | `Hurtworld` | — | Metadata only |
| Hytale | `Hytale` | — | Metadata only |
| Insurgency | `INS` | — | Metadata only |
| Insurgency: Sandstorm | `INSS` | — | Metadata only |
| Left 4 Dead 2 | `L4D2` | — | Metadata only |
| Longvinter | `Longvinter` | — | Metadata only |
| Minecraft: All the Mods 10 | `ATM10` | — | Metadata only |
| Minecraft: Bedrock Edition | `MCBE` | — | Metadata only |
| Minecraft: Forge | `ForgeMC` | — | Metadata only |
| Minecraft: Java Edition | `MC` | — | Metadata only |
| Minecraft: NeoForge | `NeoForge` | — | Metadata only |
| Minecraft: Paper | `PaperMC` | — | Metadata only |
| Minecraft: Pocket Edition (PocketMine-MP) | `MCPE` | — | Metadata only |
| Mordhau | `MORDHAU` | — | Metadata only |
| Nightingale | `Nightingale` | — | Metadata only |
| No More Room in Hell | `NMRIH` | — | Metadata only |
| No One Survived | `NoOneSurvived` | — | Metadata only |
| Nuclear Dawn | `NuclearDawn` | — | Metadata only |
| Onset | `ONSET` | — | Metadata only |
| Outlaws of the Old West | `OLOW` | — | Metadata only |
| Over The Top: WWI | `OverTheTopWW2` | — | Metadata only |
| Plains of Pain | `PlanesOfPain` | — | Metadata only |
| Post Scriptum (Squad 44) | `PS` | — | Metadata only |
| Project Zomboid | `ProjectZomboid` | Project Zomboid Build 42 | Experimental |
| Project Zomboid (Build 42) | `ProjectZomboid42` | Project Zomboid Build 42 | Experimental |
| Red Dead Redemption 2 (RedM) | `REDM` | — | Metadata only |
| Reign of Kings | `ROK` | — | Metadata only |
| Ricochet | `RCC` | — | Metadata only |
| Rising World | `RisingWorld` | — | Metadata only |
| Risk of Rain 2 | `ROR2` | — | Metadata only |
| RuneScape: Dragonwilds | `RunescapeDragonwilds` | — | Metadata only |
| Rust | `RUST` | — | Metadata only |
| SCP: Secret Laboratory | `SCPSL` | — | Metadata only |
| SCUM | `SCUM` | — | Metadata only |
| Shatterline | `Shatterline` | — | Metadata only |
| Soulmask | `Soulmask` | — | Metadata only |
| Source SDK Base 2013 | `SDK2013` | — | Metadata only |
| Space Engineers | `SE` | — | Metadata only |
| Squad | `SQ` | — | Metadata only |
| Star Wars Jedi Knight: Jedi Academy | `JediAcademy` | — | Metadata only |
| Stormworks: Build and Rescue | `SW` | — | Metadata only |
| Team Fortress 2 | `TF2` | — | Metadata only |
| Team Fortress 2 (64-bit) | `TF2_64bit` | — | Metadata only |
| Team Fortress Classic | `TFC` | — | Metadata only |
| Terraria | `Terraria` | — | Metadata only |
| The Forest | `TF` | — | Metadata only |
| The Riftbreaker | `Riftbreaker` | — | Metadata only |
| Totally Accurate Battlegrounds | `TABG` | — | Metadata only |
| Unreal Tournament 2004 | `UT2004` | — | Metadata only |
| Unturned | `UNT` | Unturned LAN | Tested locally |
| Valheim | `Valheim` | Valheim Steam | Tested locally |
| Valheim (Crossplay) | `ValheimCrossplay` | Valheim PlayFab | Tested locally |
| Vintage Story | `VTS` | — | Metadata only |
| Voyagers of Nera | `VoyagersOfNera` | — | Metadata only |
| Windrose | `Windrose` | — | Metadata only |
| Zombie Panic! Source | `ZPS` | — | Metadata only |
