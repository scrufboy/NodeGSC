# Windows Source and GoldSrc servers

[GoldSrc on Windows](HLDS.md) uses a separate console close request. All seven GoldSrc profiles passed a local map load and clean shutdown. [GoldSrc trial results](HLDS.md) show which first launches passed after preparing the correct Steam game ID.

Node GSC has experimental launch definitions for 18 games and variants. Each selects a Windows executable, game directory and stock map. The manager requests loopback hosting. Use a separate instance per game and architecture, and a distinct port and password for each instance.

**Verification status** · All 18 definitions passed offline tests with inert files. The Garry’s Mod profile also passed a local Windows launch, stop, backup, restore and relaunch. Deathmatch Classic also passed a [Windows launch and shutdown](HLDS.md). See the [per-game results](Compatibility.md) for additional trials. A valid file layout cannot establish playable content, successful networking or reliable shutdown.

## Garry’s Mod recovery test

The Windows x64 test used Steam dedicated server build 27128718 from the [earlier pilot](Source-verification.md). It verified the recorded digest for all 2,366 original files, then staged a separate installation with a fresh inventory. Only the test instance was started. It used a generated password, a hidden LAN listing, the Sandbox game mode and gm_construct.

| Check | Before restore | After restore |
| --- | ---: | ---: |
| Time to verify status and ownership | 9.76 s | 10.75 s |
| Loopback UDP endpoints | 3 | 3 |
| Loopback TCP listeners | 2 | 2 |
| Clean exit after one quit | 3.48 s | 4.68 s |

The test sent a fixed status request through the private console. The replies matched the name, map, address and requested port, with zero players and two slots. A separate UDP server query produced no usable count. Earlier observations of external TCP traffic involved established connections. The measured listeners were local. These results cover a single machine and no clients joined.

The stopped installation snapshot contained 2,382 files totaling 6,964,598,340 bytes. The 20,480-byte server database matched its original digest after restore. A disposable data file returned to its saved contents, and the automatic safety snapshot preserved the intervening change. The file survived relaunch. Both shutdowns released the process, lock and ports. The full snapshot took about 149 seconds and recovery including the safety copy took 284 seconds. The live test used the native snapshot format. ZIP compression was tested separately with fixtures.

### Manager player count

A follow-up run used only the manager’s normal polling and private console transport. The manager reported a responding server with zero players after 31.5 seconds while an independent UDP query still returned no count. All three UDP endpoints and both TCP listeners were on loopback. One quit closed the server in 2.62 seconds. The manager cleared the player count and process status on exit.

This verifies the empty-server display for Garry’s Mod. A nonzero count, multiplayer joins and modded servers still need testing. The console fallback applies to the status display. Scheduled maintenance that requires an empty server still defers when its separate query cannot confirm a count.

## Source profiles

The game directory follows `-game`. The stock map loads after the LAN settings. The default launcher is `srcds.exe`. Exceptions are listed below. Linked depot records identify the files to check. SteamDB is an independent inventory, and publishers can change access or content.

| Code | Server app | Game directory | Map | Windows launcher or mode |
| --- | ---: | --- | --- | --- |
| GMOD | [4020](https://steamdb.info/depot/4021/) | garrysmod | gm_construct | [srcds_console_win64.exe](https://steamdb.info/depot/4022/), Sandbox |
| CSS | [232330](https://steamdb.info/depot/232330/) | cstrike | de_dust2 | [Default](https://steamdb.info/depot/232335/) |
| DODS | [232290](https://steamdb.info/depot/232290/) | dod | dod_anzio | [Default](https://steamdb.info/depot/232295/) |
| HL2DM | [232370](https://steamdb.info/depot/232370/) | hl2mp | dm_lockdown | [Default](https://steamdb.info/depot/232375/) |
| TF2 | [232250](https://steamdb.info/depot/232250/) | tf | ctf_2fort | [32-bit](https://steamdb.info/depot/232255/) |
| TF2_64bit | [232250](https://steamdb.info/depot/232250/) | tf | ctf_2fort | [srcds_win64.exe](https://steamdb.info/depot/232255/) |
| L4D2 | [222860](https://steamdb.info/depot/222861/) | left4dead2 | c1m1_hotel | [Default](https://steamdb.info/depot/222862/), four-player co-op |
| INS | [237410](https://steamdb.info/depot/237411/) | insurgency | market | [Skirmish](https://steamcommunity.com/sharedfiles/filedetails/?id=345661185) |
| NMRIH | [317670](https://steamdb.info/depot/317673/) | nmrih | nmo_broadway | [Default](https://steamdb.info/depot/317671/) with [game binary](https://steamdb.info/depot/317674/) |
| NuclearDawn | [111710](https://steamdb.info/depot/17711/) | nucleardawn | downtown | [ndsrv.exe](https://steamdb.info/depot/17712/) |
| ZPS | [17505](https://steamdb.info/depot/686473/) | zps | zps_cinema | [Default](https://steamdb.info/depot/686471/) |

The installer checks the launcher, architecture, engine and dedicated libraries, game-specific server library, `gameinfo.txt` and the named map’s Source BSP header. Garry’s Mod additionally requires the Sandbox initialization script. Its launch disables Workshop and local addons. See [Facepunch’s hosting guide](https://wiki.facepunch.com/gmod/Downloading_a_Dedicated_Server), [launch options](https://wiki.facepunch.com/gmod/Command_Line_Parameters) and [Windows console change](https://commits.facepunch.com/598794).

The two Team Fortress 2 options use different binaries and library directories. Left 4 Dead 2 requests [direct local connections](https://dedicatedgaming.co.uk/news/left-4-dead-2-dedicated-server-setup/) and the stock co-op mode. Its slots field is informational.

Source SDK Base 2013 uses a [separate manually prepared mod_hl2mp profile](Strategy-games.md). Its [base server depot](https://steamdb.info/depot/244311/) alone lacks a verified playable stock map. That profile is separate from the 18 fixed Windows definitions above.

## Private Source consoles

Fresh Windows trials passed with a private password. Each run confirmed the requested host name, map and port, zero of two slots in use, three loopback UDP endpoints and two loopback TCP listeners. One quit exited with code zero and released the lock and ports. No client joined. The private status reader supplied the count when the UDP query did not answer.

| Profile | SteamCMD app | Windows build | Loaded map |
| --- | ---: | ---: | --- |
| HL2DM | 232370 | 27426654 | dm_lockdown |
| DODS | 232290 | 27426658 | dod_anzio |
| CSS | 232330 | 27426644 | de_dust2 |

Half-Life 2 Deathmatch, Day of Defeat Source and Counter-Strike Source can move their console after launch. A command sent to the initial terminal may never reach the server. Node GSC verifies the attached process, instance lock and Windows console before asking that console to quit. If verification fails, the server stays under supervision. A process ID or a successful SteamCMD install alone does not establish readiness.

On first launch Node GSC creates a missing `cfg/server.cfg` under the selected game folder for these three servers and Nuclear Dawn. It contains the host name and `sv_lan 1`. The game can reset a command-line host name to the stock name during map load. Existing settings that differ from the generated file are preserved and block startup. If you rename the instance, match the host name in this file before starting again.

Zombie Panic! Source ships a separate server.cfg. Its launch requests `+servercfgfile node-gsc.cfg` and keeps that stock file intact. Check the map and LAN settings after loading. Nuclear Dawn runs `ndsrv.exe` under its own process check. Neither launcher accepts the other game's executable as its own. Installation and a matching file layout alone do not earn a local test badge.

The dashboard uses private status responses only for display. Empty-only scheduled restarts still require a fresh matching network query. A reply for a different map or game, or a capacity or port mismatch, cannot establish that the server is empty.

## Additional Windows trials

**Insurgency on Windows.** Reserve three consecutive ports. The game uses UDP at the base. Node GSC requests the next port for the client and the third for Steam, disables SourceTV and requests loopback for both engine IP settings. Even with these flags, the first trial opened TCP on all interfaces at the game port.

Node GSC now reserves that TCP port without listening, using a private Windows PowerShell helper. This prevents the all-interface TCP listener while leaving the UDP game port available. TCP administration on that port is unavailable during the session. Startup stops if the reservation fails. If the helper exits unexpectedly, the supervisor requests a normal quit and records the result in the console. Check the process before retrying. No firewall changes are needed for the reservation.

Insurgency, Left 4 Dead 2, No More Room in Hell and both Team Fortress 2 profiles select a separate `cfg/node-gsc.cfg` for their first map. The manager leaves the vendor configuration intact. It verifies the expected map and executable when selecting the Windows console for shutdown. The two Team Fortress 2 profiles share a map but use different executables.

- Team Fortress 2 build 27630350 supplied both Windows architectures in one download. Before launch, the 32-bit trial received a separate copy with a matching inventory of 1,176 files. Both executables independently loaded `ctf_2fort` and confirmed the host, port and zero of 24 players in the private console. Each used three loopback UDP endpoints and two loopback TCP listeners. Each exited with code zero after a single quit, releasing the lock and all endpoints. The 64-bit trial took 37.5 seconds to confirm readiness and 7.3 seconds to quit. The 32-bit trial took 37.4 and 7.4 seconds respectively. Neither returned a UDP count. No client joined.
- Left 4 Dead 2 build 26770943 loaded `c1m1_hotel` in co-op mode. The private console matched the configured name, map and endpoint, including the extra public address field and the empty lobby markers. The manager confirmed zero of four players in about 24.5 seconds. One quit exited with code zero in 6.8 seconds and released the lock, one UDP endpoint and two TCP listeners. All three were on loopback. The UDP query did not return a count. No client joined.
- Insurgency build 20000984 loaded `market` with `skirmish` requested. The retest used the production TCP reservation alone. Two UDP sockets and one dynamic TCP listener stayed on loopback. The live console reported `on map market` and confirmed the expected host, endpoint, zero humans and zero bots. A separate run of the production status reader showed 0 of 16 humans after confirming `host_map` returned `market.bsp` in that same console. The UDP query did not return a count. One `quit` returned code zero in 9.877 seconds and released the process, lock, sockets and reservation. No client joined.
- For a fresh No More Room in Hell installation, the installer checks for the exact affected set of Steam DLLs. It verifies the replacement set from your local SteamCMD before changing the new staging folder. The package does not contain Valve software. Existing instances are left alone. Install into a new instance to use this fix.
- No More Room in Hell build 24996675 shipped incompatible x86 Steam libraries. The stock copy exited before the map loaded. A separate installation with the matching Valve-signed SteamCMD set (11.36.18.21) loaded `nmo_broadway` in about 31 seconds with normal Steam settings. The native console reported 0 of 8 players. Three UDP and two TCP sockets stayed on loopback. One quit exited with code 0 in about six seconds and released all five sockets and the instance lock. A2S and client joins remain unverified.

## Zombie Panic! Source

Build 26335118 exited during trials with active player checks. Node GSC skips both UDP player queries and the console status command for this profile. Player count stays unknown and cannot authorize an empty-only restart. A private trial with normal dashboard timers loaded `zps_cinema`, executed `node-gsc.cfg`, bound three UDP sockets and a TCP listener to loopback, and exited with code zero after one quit. The original vendor configuration retained its checksum. Password enforcement, recovery, player joins and public hosting remain unverified.

## Nuclear Dawn

The anonymous Windows download of app 111710 reported success while providing only support files. Node GSC rejected the incomplete installation. For a new instance with SteamCMD configured and the default branch selected, **Import server folder** accepts an independently prepared, trusted, dedicated-only Windows installation. It must have `ndsrv.exe` as its only root executable, the x86 engine, game server DLL and `downtown` map. A retail client directory is ineligible.

On 2026-12-30 a direct anonymous Steam request for the dedicated app recovered the shared Windows engine (17712), content (17711) and Steam runtime (1004). The engine supplied `ndsrv.exe`, `bin/engine.dll` and `nucleardawn/bin/server.dll`. The content supplied `nucleardawn/maps/downtown.bsp`. All eight Steam runtime files carried valid Valve signatures. Keep the client executables and `nucleardawn/bin/client.dll` out of the dedicated folder. These files stay on the host. Node GSC does not redistribute them.

The desktop importer verified a 2,338-file dedicated subset. Starting it on a fresh instance loaded `downtown`. A private console query returned the expected hostname and loopback address with 0 of 16 players. The manager displayed that count even though the A2S network query was unavailable. The initial run opened two TCP and two UDP listeners, including UDP 27020, on loopback. One `quit` returned code zero in 9.6 seconds and released the process, lock and sockets. A second trial with `-nohltv` disabled SourceTV and eliminated the UDP 27020 listener. Only game TCP, game UDP and a dynamic TCP listener remained, all on loopback. The manager again displayed 0 of 16 on `downtown` and one normal quit released all three sockets. Other maps and client connections were not tested.

| Dedicated app 111710 | Depot | Manifest used for this trial |
| --- | ---: | ---: |
| Windows engine | 17712 | 5738657871174258722 |
| Shared content | 17711 | 3912602819829299444 |
| Steam runtime | 1004 | 7604377918839582995 |

The test requested those depots anonymously through DepotDownloader with Windows selected and validation enabled. Keep separate download directories. Select the dedicated components only, including the four Valve-signed x86 runtime libraries. Do not import a game client, downloader cache or an entire Steam library.

## GoldSrc profiles

All seven use [App 90](https://steamdb.info/app/90/depots/) and [hlds.exe](https://steamdb.info/depot/5/). Select the mod before updating. For example, Valve’s [Condition Zero guidance](https://www.mail-archive.com/hlds%40list.valvesoftware.com/msg51475.html) uses `+app_set_config 90 mod czero`. SteamCMD must use the selected directory token again on updates. The same app ID alone cannot identify the game.

| Code | Mod directory | Required DLL under dlls | Map |
| --- | --- | --- | --- |
| CS | [cstrike](https://steamdb.info/depot/11/) | mp.dll | de_dust2 |
| CSCZ | [czero](https://steamdb.info/depot/81/) | mp.dll | de_dust2_cz |
| DOD | [dod](https://steamdb.info/depot/31/) | dod.dll | dod_anzio |
| DMC | [dmc](https://steamdb.info/depot/41/) | dmc.dll | dmc_dm2 |
| HLOF | [gearbox](https://steamdb.info/depot/51/) | opfor.dll | op4_bootcamp |
| RCC | [ricochet](https://steamdb.info/depot/61/) | mp.dll | rc_arena |
| TFC | [tfc](https://steamdb.info/depot/21/) | tfc.dll | 2fort |

A launch also requires `swds.dll`, the base Half-Life library, the selected `liblist.gam` and a GoldSrc version 30 BSP. If SteamCMD reports success but misses a required mod file, verify the selected content in an isolated staging directory. Keep the existing installation untouched.

## Before using a world you care about

1. Choose a short server name starting with an ASCII letter or number. Spaces, periods, underscores and hyphens are allowed. The world label cannot select a custom map, load a script or pass console commands.
2. Use a unique private password. These launchers pass it with `+sv_password` before map load. Local process inspection can reveal it. The adapter requests log redaction and writes no password file. Treat engine logs, dumps and whole-instance backups as private.
3. Confirm the expected map, game and local address. Check owned UDP bindings and TCP listeners separately from outgoing connections. The requested bind is `127.0.0.1` with `sv_lan 1`. Custom configuration, engine behavior or extra sockets can change what is reachable. [Steam documents separate gameplay and remote console traffic](https://help.steampowered.com/en/faqs/view/2EA8-4D75-DA21-31EB). Public listing, remote administration and cross-machine access remain unverified.
4. Stop through the manager. It sends `quit` to the private Windows console. Wait for confirmed process exit and lock release. A timeout requires review. Do not force a restart or restore while the server is active.
5. Verify a complete offline backup and a disposable restore before relying on schedules. These games keep mutable data within the installation. Include configuration, databases, ban lists and any addon data. Check free space for the full install, snapshot, ZIP and recovery staging. Confirm a saved change survives a second launch.

Run `node --test tests/source-games.test.js` from the desktop source directory for the isolated fixture suite. It checks file selection, architecture, map format, link rejection, launch options, password handling and shutdown requests without installing or running a game.
