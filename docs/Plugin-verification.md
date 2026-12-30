# Plugin verification

Windows startup checks cover all 99 bundled profiles and all 190 Windows plugin entries. Each route rejected a start without game files, rejected a second instance on the same port and detected an occupied loopback socket. The Linux-only Pavlov entry has separate file and argument checks. These checks do not start game binaries.

This snapshot covers 191 converted recipes. Each archive matched its published byte count and SHA-256. The native tests rendered every argument template and checked its adapter association. Use **Game profiles → Game plugins** to check real server files.

On 2026-12-30 UTC, anonymous Steam metadata supplied public build IDs for **155 of 160** entries with a Steam ID. The other 31 use folder-based setups without an application ID. A listed build is evidence of a published version. Download permission, executable compatibility and server readiness are separate checks.

The 94 mapped entries use existing server profiles. See the [live Windows results](Compatibility.md). For the other Windows entries, the test suite stages inert fixtures through 76 simulated Steam downloads and 20 folder imports. The Linux runner has file and argument checks. See [hosting instructions](Game-plugins.md) for limits and required files.

## Windows server trials

28 of 191 plugin entries have passed a local start and normal shutdown through their mapped server. These overlap the 99 bundled profiles. Both Project Zomboid entries select the same runtime. The client join path is untested. In the desktop app, select **Plugin details → Plugin tested locally** to find these entries.

| Plugin | Observed locally |
| --- | --- |
| Arma Reforger | Build 26634883 accepted the absolute configuration path, created the game and registered the server. Game and query sockets used loopback UDP. Ctrl+C released the lock and sockets with exit code zero. The engine logged resource warnings. Session recovery and client joins remain unverified. |
| Avorion | Build 27407071 connected to Steam and completed startup with listing disabled and four slots. UDP ports +2 and +3 used all interfaces. A repeat launch with the same galaxy ended with /stop, exit code zero and no held sockets. No client joined. |
| Barotrauma | Build 27568457 started with a password, authentication required, listing off and UPnP off. UDP used all interfaces and TCP used loopback on the game port. One quit released the process and sockets. Campaign saves, client joins and the query port remain unverified. |
| Bedrock Dedicated Server | Bedrock 1.26.66.1 initialized a world, signed in to NetherNet, accepted a loopback TCP connection and saved on stop with exit code zero. UDP 7551 bound on all interfaces. Gameplay UDP, client joins and recovery remain unverified. |
| Core Keeper | Build 27381648 reopened a verified test world in slot zero and wrote a fresh save. Direct UDP used loopback. Query and dynamic UDP used all interfaces. One managed stop exited with code zero and freed the lock and ports. The previous save matched its in-game backup. No client joined. |
| Nuclear Dawn | The dedicated import loaded downtown with 0 of 16 players via console status. Disabling SourceTV removed UDP 27020. Game TCP and UDP and a dynamic TCP listener stayed on loopback. One quit freed all ports. SteamCMD alone was incomplete. No client joined. |
| Onset | The server rejected localhost. With 127.0.0.1 and the shipped dotnet folder it reached listening state without startup errors. Game UDP, file TCP and a dynamic TCP socket used loopback. Query UDP used all interfaces. The managed quit hook exited with code zero and released the ports. Client joins, scripting and transfers were not tested. |
| Rising World | Build 27483588 reached dedicated readiness and created a named world. UDP gameplay used loopback at base + 1. Steam initialization opened UDP sockets on all interfaces. One quit released the lock and listeners. All 15 world databases matched after restore. No client joined. |
| Automobilista2 | Sports Play build 27532689 used only the loopback UDP game port. The restored settings matched the backup byte for byte. Both starts ended with Ctrl+C and exit code 0. |
| Counter-Strike: 1.6 | de_dust2 loaded on loopback. The console reported 0 of 2 players. One quit released the game process, lock and ports. |
| Counter-Strike: Condition Zero | de_dust2_cz loaded on loopback. The private console reported 0 of 2 players. One quit released the process, lock and port. The UDP query did not return a player count. |
| Deathmatch Classic | A fresh SteamCMD download of build 15961496 loaded dmc_dm2 on loopback. The console reported 0 of 2 players and one normal quit released the server. The UDP query did not respond. |
| Day of Defeat | dod_anzio loaded on loopback. The private console reported 0 of 2 players. One quit released the process, lock and port. The UDP query did not return a player count. |
| Garry's Mod | Build 27128718 loaded gm_construct with 0 of 2 players. Five TCP and UDP sockets stayed on loopback. One normal quit released the server. |
| Project Zomboid Server B42 | Both plugins resolved to the same Build 42.23.0 server. It saved, quit, restored 78 files, relaunched on loopback and saved and quit again. Steam hosting was disabled. |
| Half-Life 2: Deathmatch | Build 27426654 loaded dm_lockdown with 0 of 2 players. Five TCP and UDP sockets stayed on loopback. One normal quit released the server. |
| Half-Life: Opposing Force | op4_bootcamp loaded on loopback. The private console reported 0 of 2 players. One quit released the process, lock and port. The UDP query did not return a player count. |
| Insurgency | Insurgency build 20000984 confirmed market.bsp via host_map and 0 of 16 humans via the private console. Two UDP sockets and one TCP listener stayed on loopback. A normal quit released the lock, sockets and TCP reservation. The UDP query did not answer. No client joined. |
| Left 4 Dead 2 | Build 26770943 loaded c1m1_hotel on loopback. Console and manager agreed on 0 of 4 players. One quit released all ports and the lock. |
| No More Room in Hell | Broadway loaded with the matched Valve runtime. Console reported 0 of 8 players. All five sockets stayed on loopback and one quit released them. |
| Project Zomboid | Both plugins resolved to the same Build 42.23.0 server. It saved, quit, restored 78 files, relaunched on loopback and saved and quit again. Steam hosting was disabled. |
| Ricochet | rc_arena loaded on loopback. The private console reported 0 of 2 players. One quit released the process, lock and port. The UDP query did not return a player count. |
| Terraria | Windows 1.4.6.2 loaded a restored world with -nogns. Ten follow-up checks found only one TCP listener on loopback. One exit saved the world and released the process, port and lock. |
| Team Fortress 2 | The 32-bit server loaded ctf_2fort with 0 of 24 players on build 27630350. Only loopback sockets opened and one quit stopped the server cleanly. |
| Team Fortress 2 64bit | The first quit timed out and a separate normal stop recovered the server. On repeat, build 27630350 loaded ctf_2fort on loopback at 0 of 24 players. A single quit released all sockets and the lock in 7.6 seconds. |
| Team Fortress Classic | 2fort loaded on loopback. The console reported 0 of 2 players. One quit released the game process, lock and ports. |
| Vintage Story | Vintage Story 1.22.8 loaded the restored test world and announced readiness. TCP and UDP listeners were loopback only. The database changed, settings stayed intact and /stop exited cleanly. |
| Zombie Panic Source | Build 26335118 started on four loopback sockets and stopped with one normal quit. The trial requested zps_cinema with active polling disabled. The loaded map and player count were not independently confirmed. |

## Complete catalogue

| Plugin | Code | Launch path | Acquisition | Steam ID | Public build |
|---|---|---|---|---:|---:|
| 7 Days to Die | `7dtd` | `SDTD` | SteamCMD | 294420 | 27247313 |
| Abiotic Factor | `abioticfactor` | Attended | SteamCMD | 2857200 | 27221851 |
| Age of Chivalry | `ageofchivalry` | Attended | SteamCMD | 17515 | Unresolved |
| Alien Swarm | `alienswarm` | Attended | SteamCMD | 635 | Unresolved |
| Alien vs Predator | `alienvspredator` | Attended | SteamCMD | 34120 | 52290 |
| American Truck Simulator | `americantrucksimulator` | Attended | SteamCMD | 2239530 | 26228040 |
| Americas Army Proving Grounds | `americasarmyprovinggrounds` | Attended | SteamCMD | 203300 | 8671920 |
| Ancestors Legacy | `ancestorslegacy` | Attended | SteamCMD | 983360 | 5593797 |
| Angels Fall First | `angelsfallfirst` | Attended | SteamCMD | 407480 | 27623885 |
| ARK: Survival Evolved | `arkse` | `ARKSE` | SteamCMD | 376030 | 21241282 |
| ARK:SA™ Dedicated Server with ServerAPI | `arksawithserverapi` | `ArkSAwithServerAPI` | Folder | 2430930 | 27643206 |
| ArkSurvivalAscended | `arksurvivalascended` | `ArkSurvivalAscended` | SteamCMD | 2430930 | 27643206 |
| Arma 2 | `arma2` | Attended | SteamCMD | 33905 | 15469 |
| Arma 3 | `arma3` | `ARMA3` | Folder | 233780 | 25600558 |
| ArmaReforger | `armareforger` | `ArmaReforger` | SteamCMD | 1874900 | 26634883 |
| ASKA | `aska` | `ASKA` | Folder | 3246670 | 25834493 |
| Assetto Corsa | `assettocorsa` | Attended | SteamCMD | 302550 | 2429760 |
| Assetto Corsa Competizione | `assettocorsacompetizione` | Attended | SteamCMD | 1430110 | 14255706 |
| AstroColony | `astrocolony` | `AstroColony` | SteamCMD | 2662210 | 27698463 |
| ATLAS | `atlas` | Attended | SteamCMD | 1006030 | 11353410 |
| Automobilista2 | `automobilista2` | `Automobilista2` | Folder | 1338040 | 27532689 |
| Avorion | `avorion` | `AVORION` | SteamCMD | 565060 | 27407071 |
| Barotrauma | `bt` | `BT` | Folder | 1026340 | 27568457 |
| BattleBit Server | `battlebit` | Attended | SteamCMD | 671860 | 20285232 |
| BeamMP Server | `beammp` | Attended | Folder | — | — |
| Beasts of Bermuda | `bob` | `BoB` | SteamCMD | 882430 | 27636487 |
| Beyond The Wire | `btw` | Attended | SteamCMD | 1064780 | 11224335 |
| Black Mesa | `bms` | Attended | SteamCMD | 346680 | 26690627 |
| BlackWake | `bw` | `BW` | Folder | 423410 | 5059939 |
| BRINK | `brink` | `Brink` | Folder | 72780 | 66398 |
| Caïssa Board | `caissa` | Attended | SteamCMD | 2998560 | 14850523 |
| CallOfDuty:BlackOps3 | `codbo3` | `CodBo3` | Folder | 545990 | 4500243 |
| Citadel | `citadel` | Attended | SteamCMD | 489650 | 6394339 |
| Cobalt | `cobalt` | Attended | SteamCMD | 549990 | 6038083 |
| Conan Exiles | `ce` | `CE` | SteamCMD | 443030 | 27518758 |
| Conan Exiles Legacy | `conanexileslegacy` | `ConanExilesLegacy` | Folder | 443030 | 27518758 |
| CoreKeeper | `corekeeper` | `CoreKeeper` | Folder | 1963720 | 27381648 |
| Counter Strike 2 | `cs2` | Attended | SteamCMD | 730 | 27459479 |
| Counter-Strike: 1.6 | `cs` | `CS` | SteamCMD | 90 | 15961496 |
| Counter-Strike: Condition Zero | `cscz` | `CSCZ` | SteamCMD | 90 | 15961496 |
| Counter-Strike: Global Offensive | `csgo` | `CSGO` | Folder | 740 | 12426148 |
| Counter-Strike: Source | `css` | `CSS` | SteamCMD | 232330 | 27426644 |
| Craftopia | `craftopia` | Attended | SteamCMD | 1670340 | 24921505 |
| CryoFall | `cryofall` | Attended | Folder | 1061710 | 9211472 |
| Cubic Odyssey | `cubicodyssey` | `CubicOdyssey` | SteamCMD | 3858450 | 27574003 |
| Dark & Light | `darkandlight` | Attended | SteamCMD | 630230 | 4376452 |
| Dark Messiah of Might and Magic | `darkmessiahofmightandmagic` | Attended | SteamCMD | 2145 | 66085 |
| Day of Defeat | `dod` | `DOD` | SteamCMD | 90 | 15961496 |
| Day of Defeat: Source | `dods` | `DODS` | SteamCMD | 232290 | 27426658 |
| Day of Infamy | `doi` | Attended | SteamCMD | 462310 | 21311212 |
| DayZ | `dayz` | `DAYZ` | Folder | 223350 | 27258642 |
| Deadmatter | `deadmatter` | Attended | SteamCMD | 1110990 | Unresolved |
| DeadPoly | `deadpoly` | Attended | SteamCMD | 2208380 | 27302904 |
| Deathmatch Classic | `dmc` | `DMC` | SteamCMD | 90 | 15961496 |
| Don't Starve Together | `dontstarvetogether` | Attended | SteamCMD | 343050 | 27741555 |
| Dragonhold | `dragonhold` | `Dragonhold` | Folder | 3555820 | 27641945 |
| Dysterra Dedicated Server WGSM | `dysterra` | Attended | SteamCMD | 2214780 | 23610198 |
| Dystopia | `dystopia` | Attended | SteamCMD | 17585 | 27317830 |
| EchoesofElysium | `echoesofelysium` | `EchoesofElysium` | Folder | 2915100 | 26414991 |
| Eco | `eco` | `ECO` | SteamCMD | 739590 | 27573072 |
| Empyrion - Galactic Survival | `egs` | `EGS` | Folder | 530870 | 27413867 |
| Enshrouded | `enshrouded` | `Enshrouded` | SteamCMD | 2278520 | 27410843 |
| Euro Truck Simulator 2 | `eurotrucksimulator2` | Attended | SteamCMD | 1948160 | 26232480 |
| Factorio | `factorio` | `Factorio` | Folder | 427520 | 27438880 |
| Farming Simulator 22 | `farmingsimulator22` | `FarmingSimulator22` | Folder | — | — |
| Farming Simulator 25 | `farmingsimulator25` | `FarmingSimulator25` | Folder | — | — |
| Foundry | `foundry` | Attended | SteamCMD | 2915550 | 23077596 |
| FrozenFlame | `frozenflame` | Attended | SteamCMD | 1348640 | 27709206 |
| Garry's Mod | `gmod` | `GMOD` | SteamCMD | 4020 | 27128718 |
| Grand Theft Auto V Dedicated Server (FiveM) | `gta5` | `GTA5` | Folder | — | — |
| Ground Branch | `groundbranch` | `GroundBranch` | SteamCMD | 476400 | 27070758 |
| Guardians of the Gridiron | `gotg` | Attended | SteamCMD | 1688010 | 12092595 |
| Half-Life 2: Deathmatch | `hl2dm` | `HL2DM` | SteamCMD | 232370 | 27426654 |
| Half-Life: Deathmatch | `hldm` | Attended | Folder | 90 | 15961496 |
| Half-Life: Opposing Force | `hlof` | `HLOF` | SteamCMD | 90 | 15961496 |
| Heat | `heat` | `HEAT` | Folder | 996600 | 6929872 |
| HumanitZ | `humanitz` | `HumanitZ` | Folder | 2728330 | 26604244 |
| Hurtworld | `hurtworld` | `Hurtworld` | Folder | 405100 | 10796707 |
| Hytale | `hytale` | `Hytale` | Folder | — | — |
| Icarus | `icarus` | Attended | SteamCMD | 2089300 | 27490109 |
| Impostor: AmongUS Server | `imposter` | Attended | Folder | — | — |
| Insurgency | `ins` | `INS` | SteamCMD | 237410 | 20000984 |
| Insurgency Mod | `insmod` | Attended | SteamCMD | 17705 | Unresolved |
| Insurgency: Sandstorm | `inss` | `INSS` | SteamCMD | 581330 | 27218373 |
| interstellar_rift | `interstellar_rift` | Attended | SteamCMD | 363360 | 8021128 |
| IOSoccer | `iosoccer` | Attended | SteamCMD | 673990 | 27721822 |
| JediAcademy | `jediacademy` | `JediAcademy` | Folder | — | — |
| Killing Floor 2 | `killingfloor2` | Attended | SteamCMD | 232130 | 14007421 |
| KingdomOfAtham | `kingdomofatham` | Attended | SteamCMD | 1736750 | 14718172 |
| LastOasis | `lastoasis` | Attended | SteamCMD | 920720 | 27775069 |
| Left 4 Dead | `l4d` | Attended | SteamCMD | 222840 | 26742533 |
| Left 4 Dead 2 | `l4d2` | `L4D2` | SteamCMD | 222860 | 26770943 |
| Life Is Feudal | `lifeisfeudal` | Attended | SteamCMD | 320850 | 11261643 |
| Longvinter | `longvinter` | `Longvinter` | Folder | 1639880 | 27764265 |
| LOTR: Return to Moria | `returntomoria` | Attended | SteamCMD | 3349480 | 21872765 |
| Memories of Mars | `memoriesofmars` | Attended | SteamCMD | 897590 | 5021879 |
| Military Conflict: Vietnam Server | `mcv` | Attended | SteamCMD | 1136190 | 27622629 |
| Mindustry | `mindustry` | Attended | Folder | — | — |
| Minecraft: All the Mods 10 (ATM10) | `atm10` | `ATM10` | Folder | — | — |
| Minecraft: Bedrock Edition Server | `mcbe` | `MCBE` | Folder | — | — |
| Minecraft: Fabric Server | `fabricmc` | Attended | Folder | — | — |
| Minecraft: Forge Server | `forgemc` | `ForgeMC` | Folder | — | — |
| Minecraft: Java Edition Server | `mc` | `MC` | Folder | — | — |
| Minecraft: Paper Server | `papermc` | `PaperMC` | Folder | — | — |
| Minecraft: Pocket Edition Server (PocketMine-MP) | `mcpe` | `MCPE` | Folder | — | — |
| Minecraft: Spigot Server | `spigot` | Attended | Folder | — | — |
| Minecraft: Waterfall | `waterfall` | Attended | Folder | — | — |
| Mordhau | `mordhau` | `MORDHAU` | SteamCMD | 629800 | 16147292 |
| MotorTownBTW | `motortownbtw` | Attended | Folder | — | — |
| Myth of Empires | `mythofempires` | Attended | SteamCMD | 1794810 | 27622012 |
| Natural Selection 2 | `ns2` | Attended | SteamCMD | 4940 | 27574652 |
| Necesse | `necesse` | Attended | Folder | 1169370 | 27470436 |
| NeoForgeRuntime | `neoforgeruntime` | `NeoForge` | Folder | — | — |
| Night of the Dead | `notd` | Attended | SteamCMD | 1420710 | 20201504 |
| Nightingale | `nightingale` | `Nightingale` | SteamCMD | 3796810 | 22204011 |
| No More Room in Hell | `nmrih` | `NMRIH` | SteamCMD | 317670 | 24996675 |
| NoOneSurvived | `noonesurvived` | `NoOneSurvived` | Folder | 2329680 | 25595893 |
| Nuclear Option | `nuclearoption` | Attended | SteamCMD | 3930080 | 27636054 |
| NuclearDawn | `nucleardawn` | `NuclearDawn` | SteamCMD | 111710 | 3212411 |
| Onset | `onset` | `ONSET` | Folder | 1204170 | 8141104 |
| Operation: Harsh Doorstop | `harshdoorstop` | Attended | SteamCMD | 950900 | 26092802 |
| Outlaws of the Old West | `olow` | `OLOW` | SteamCMD | 915070 | 5113531 |
| Outworld | `outworlder` | Attended | SteamCMD | 1738800 | Unresolved |
| OverTheTopWW2 | `overthetopww2` | `OverTheTopWW2` | Folder | 3052620 | 26214872 |
| Palworld | `palworld` | Attended | SteamCMD | 2394010 | 27406539 |
| Pavlov VR | `pavlov` | Linux runner | SteamCMD | 622970 | 27518692 |
| Pirates, Vikings and Knights II | `pvkii` | Attended | SteamCMD | 17575 | 24661910 |
| PixArk | `pixark` | Attended | SteamCMD | 824360 | 27776636 |
| Planes Of Pain | `plainsofpain` | `PlanesOfPain` | Folder | 2227360 | 26641755 |
| Post Scriptum | `ps` | `PS` | SteamCMD | 746200 | 21989442 |
| Primal Carnage: Extinction | `primalcarnage` | Attended | SteamCMD | 336400 | 27581397 |
| Project Zomboid | `projectzomboid` | `ProjectZomboid` | SteamCMD | 380870 | 27379959 |
| Project Zomboid Server B42 | `hivepzbeta` | `ProjectZomboid42` | SteamCMD | 380870 | 27379959 |
| RCT2 | `rct2` | Attended | Folder | — | — |
| Red Dead Redemption 2 Server | `redm` | `REDM` | Folder | — | — |
| Reign Of Kings | `rok` | `ROK` | Folder | 381690 | 4088734 |
| REM | `rem` | Attended | Folder | — | — |
| Repoly | `repoly` | Attended | SteamCMD | 1189160 | 27153545 |
| Ricochet | `rcc` | `RCC` | SteamCMD | 90 | 15961496 |
| Riftbreaker | `riftbreaker` | `Riftbreaker` | Folder | 4114030 | 22623747 |
| Rising Storm 2: Vietnam | `rs2` | Attended | SteamCMD | 418480 | 24940393 |
| RisingWorld | `risingworld` | `RisingWorld` | SteamCMD | 339010 | 27483588 |
| Risk of Rain 2 | `ror2` | `ROR2` | SteamCMD | 1180760 | 20243729 |
| RuneScape: Dragonwilds | `dragonwilds` | `RunescapeDragonwilds` | Folder | 4019830 | 27442398 |
| Rust | `rust` | `RUST` | SteamCMD | 258550 | 27502668 |
| S&Box | `sbox` | Attended | Folder | — | — |
| SAMP | `samp` | Attended | Folder | — | — |
| Satisfactory | `satisfactoryexperimentalserver` | Attended | Folder | — | — |
| Schedule I Dedicated Server (S1DS) | `schedule1` | Attended | SteamCMD | 3164500 | 27661134 |
| SCP: CB Multiplayer | `scpcb` | Attended | SteamCMD | 1801280 | 27712206 |
| SCP: Secret Laboratory | `scpsl` | `SCPSL` | Folder | 996560 | 26443947 |
| Serious Sam 3 | `sam3` | Attended | SteamCMD | 41080 | 1094577 |
| Shatterline | `shatterline` | `Shatterline` | Folder | 4167970 | 21296018 |
| Smalland | `smalland` | Attended | SteamCMD | 808040 | 22695080 |
| Soldat | `soldat` | Attended | SteamCMD | 638500 | 5004116 |
| Sons Of The Forest | `sonsoftheforest` | Attended | SteamCMD | 2465200 | 20228410 |
| Soulmask | `soulmaskdlc` | `Soulmask` | SteamCMD | 3017310 | 27775439 |
| Space Engineers | `se` | `SE` | SteamCMD | 298740 | 26815074 |
| Squad | `sq` | `SQ` | SteamCMD | 403240 | 27578323 |
| StarMade | `starmade` | Attended | Folder | 244770 | 23896204 |
| StarRupture | `starrupture` | Attended | SteamCMD | 3809400 | 27247824 |
| Stationeers | `stationeers` | Attended | Folder | — | — |
| STN | `stn` | Attended | SteamCMD | 1502300 | 26403762 |
| Stormworks | `sw` | `SW` | Folder | 1247090 | 14768962 |
| Sunkenland | `sunkenland` | Attended | SteamCMD | 2667530 | 27561309 |
| Sven Co-op | `svencoop` | Attended | SteamCMD | 276060 | 16648738 |
| TABG | `tabg` | `TABG` | Folder | 2311970 | 13599124 |
| Team Fortress 2 | `tf2` | `TF2` | SteamCMD | 232250 | 27630350 |
| Team Fortress 2 64bit | `tf2_64bit` | `TF2_64bit` | SteamCMD | 232250 | 27630350 |
| Team Fortress 2 VR MOD | `tf2_vr` | Attended | SteamCMD | 4957840 | 27671888 |
| Team Fortress Classic | `tfc` | `TFC` | SteamCMD | 90 | 15961496 |
| Terraria | `terraria` | `Terraria` | Folder | — | — |
| TerraTechWorlds | `terratechworlds` | Attended | SteamCMD | 2533070 | 23014252 |
| The Cenozoic Era | `thecenozoicera` | Attended | SteamCMD | 2241720 | 17575314 |
| The Forest | `tf` | `TF` | Folder | 556450 | 3488796 |
| The Front | `thefront` | Attended | SteamCMD | 2612550 | 21612269 |
| The Isle Evrima | `theisle` | Attended | Folder | — | — |
| The Isle Evrima | `theisle-2` | Attended | Folder | — | — |
| The Isle Legacy | `theislelegacy` | Attended | SteamCMD | 412680 | 8170223 |
| Tower Unite | `tower` | Attended | SteamCMD | 439660 | 27286393 |
| Unturned | `unt` | `UNT` | SteamCMD | 1110390 | 27634423 |
| V Rising | `vrising` | Attended | SteamCMD | 1829350 | 27503232 |
| Valheim | `valheim` | `Valheim` | SteamCMD | 896660 | 27032955 |
| Vein | `vein` | Attended | SteamCMD | 2131400 | 27632664 |
| Vintage Story | `vts` | `VTS` | Folder | — | — |
| VoyagersOfNera | `voyagersofnera` | `VoyagersOfNera` | Folder | 3937860 | 27490480 |
| Windrose | `windrose` | `Windrose` | Folder | 4129620 | 24913903 |
| Wreckfest | `wreckfest` | Attended | SteamCMD | 361580 | 17145474 |
| Wreckfest2 | `wreckfest2` | Attended | SteamCMD | 3519390 | 27480574 |
| Xonotic | `xonotic` | Attended | Folder | — | — |
| Zombie Panic Source | `zps` | `ZPS` | SteamCMD | 17505 | 26335118 |
