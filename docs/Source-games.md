# Windows Source and GoldSrc servers

Node GSC has experimental launch definitions for 18 games and variants. Each selects a Windows executable, game directory and stock map. The manager requests loopback hosting. Use a separate instance per game and architecture, and a distinct port and password for each instance.

**Verification status** · All 18 definitions passed offline tests with inert files. The earlier [Garry’s Mod pilot](Source-verification.md) demonstrated a real Windows console start and clean exit. Both isolated copies from that pilot passed the new file checks. The remaining profiles need individual Windows runs. A valid file layout cannot establish playable content, successful networking or reliable shutdown.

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
| NMRIH | [317670](https://steamdb.info/depot/317673/) | nmrih | nmo_chinatown | [Default](https://steamdb.info/depot/317671/) with [game binary](https://steamdb.info/depot/317674/) |
| NuclearDawn | [111710](https://steamdb.info/depot/17711/) | nucleardawn | downtown | [ndsrv.exe](https://steamdb.info/depot/17712/) |
| ZPS | [17505](https://steamdb.info/depot/686473/) | zps | zps_cinema | [Default](https://steamdb.info/depot/686471/) |

The installer checks the launcher, architecture, engine and dedicated libraries, game-specific server library, `gameinfo.txt` and the named map’s Source BSP header. Garry’s Mod additionally requires the Sandbox initialization script. Its launch disables Workshop and local addons. See [Facepunch’s hosting guide](https://wiki.facepunch.com/gmod/Downloading_a_Dedicated_Server), [launch options](https://wiki.facepunch.com/gmod/Command_Line_Parameters) and [Windows console change](https://commits.facepunch.com/598794).

The two Team Fortress 2 options use different binaries and library directories. Left 4 Dead 2 requests [direct local connections](https://dedicatedgaming.co.uk/news/left-4-dead-2-dedicated-server-setup/) and the stock co-op mode. Its slots field is informational. The Source SDK Base 2013 [server depot](https://steamdb.info/depot/244311/) lacks a verified playable stock map. It needs a specific compatible mod before a launcher can be defined.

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
