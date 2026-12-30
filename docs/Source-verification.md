# Serves-U-Right | Garry’s Mod dedicated server verification contract

## Windows pilot results

Garry’s Mod launch controls remain disabled. The Windows console accepted a private quit command. Network isolation and save recovery still need verification.

| Check | Result |
| --- | --- |
| Install | Anonymous app 4020, public build 27128718. SteamCMD validated the depot. The pilot checked 50 VPK archives and verified all 2,366 working files before launch. |
| Start | The 64-bit console started a stock Sandbox instance. The process and instance lock matched. Initial sockets were on loopback. |
| Network | Additional TCP activity outside loopback caused the pilot to stop before a valid local status reply. The sample lacked the TCP state needed to distinguish outbound connections from listeners. Public reachability remains unknown. |
| Stop | One fixed ConPTY `quit` ended the process in 5.754 seconds with exit code 0. All owned locks and sockets cleared. |
| Recovery | The test created `garrysmod/sv.db` and configuration files under the game directory. A synthetic test reproduced a zero-file generic backup that omitted the database. The generic restore left a changed database unchanged. |
| Distribution | The generic stock list omitted `gameinfo.txt` and game mode definitions. A fresh install must supply those files before testing redistribution. |

The next pilot needs per-socket state, a verified offline save layout and a successful restore followed by a second start. The original test design follows.

### Offline recovery prototype

[Source state snapshots](../next/source-state.js) are isolated from the released adapter list. [Fixture tests](../next/source-state.test.js) use a synthetic SQLite database and verify the recovered data, file hashes, sidecar handling and rollback. The prototype preserves the previous state before switching selected files. If rollback cannot finish, it keeps the locks and recovery files in place. A stopped game and exclusive access to the directory are essential. Backup hashes detect changes and cannot authenticate a snapshot from an untrusted party.

This test covers the database, recognized sidecars, configuration, data, saves and ban lists. It leaves addons and maps in place. A real game restore, addon-specific storage and a second launch remain unverified.

## Original decision on 29 December 2026

Keep Garry’s Mod controls disabled pending a Windows test. The first candidate is the console build of the Source Dedicated Server (SRCDS) in a private Windows pseudoconsole. The critical question is whether the same process accepts `status` and `quit` through that console and exits cleanly. The initial design used public documentation. The pilot above records the later Windows test.

## What the publisher documents

| Subject | Evidence and implementation consequence |
| --- | --- |
| Installer and identity | [Facepunch’s hosting guide](https://wiki.facepunch.com/gmod/Downloading_a_Dedicated_Server) lists anonymous SteamCMD installation of dedicated server app `4020`. Use a fresh directory and the public branch for the first trial. Record the installed manifest’s app ID, build ID and complete state. The [Steam game server account guide](https://wiki.facepunch.com/gmod/Steam_Game_Server_Accounts) uses base game ID `4000` for registration. Keep these roles separate. |
| Windows executable | [The September 2026 update](https://gmod.facepunch.com/news/september-2026-update/) added 64-bit Windows dedicated server builds and `srcds_console.exe`, which reuses its console. The hosting guide also documents `srcds.exe`. Inspect the selected depot’s actual paths and PE architecture before choosing a binary. The name alone does not establish architecture, foreground ownership or support for redirected stdin. |
| Content | The [hosting guide](https://wiki.facepunch.com/gmod/Downloading_a_Dedicated_Server) documents the Sandbox gamemode, `gm_construct`, and player limits. Use only stock content. [Facepunch’s launch options](https://wiki.facepunch.com/gmod/Command_Line_Parameters) include switches to disable local addons, Workshop content and console colours. |
| Visibility | [Facepunch’s launch options](https://wiki.facepunch.com/gmod/Command_Line_Parameters) require setting `sv_lan` before startup. The normal server configuration file runs too late. [The console variable list](https://wiki.facepunch.com/gmod/ConVars_In_Garrysmod) documents `hide_server`, `ip`, `ip_steam` and `hostport`. Hiding a listing cannot guarantee a loopback bind. |
| Ports | [Steam Support](https://help.steampowered.com/en/faqs/view/2EA8-4D75-DA21-31EB) identifies UDP 27015 for gameplay and TCP 27015 for SRCDS remote console by default. Inventory both protocols and any additional sockets by process ID. Do not assume a second consecutive UDP port is sufficient. |
| Stop | [Facepunch’s console reference](https://wiki.facepunch.com/gmod/ConVars_In_Garrysmod) documents `status` for map and connection state and `quit` for engine exit. [The Lua helper](https://wiki.facepunch.com/gmod/engine.CloseServer) has its own enabling options and player-retention behavior. Leave `-allowquit`, Lua shutdown scripts and `-systemtest` out of the first trial. |

## Proposed first trial

This is a specification for a separately authorised, attended test. Every item below is unverified on the current Windows depot.

1. **Reserve a clean instance.** Confirm the approved development branch, a verified Valve tool, adequate resources, an unused directory, no active installer or conflicting server and no unresolved lock or switch marker. Use one public installation of app `4020`. Fail on an unexpected beta, unverified build, login or agreement prompt, missing executable, redirected path or missing stock content. Keep the desktop and game services untouched.
2. **Establish isolation first.** Require an environment that can prevent public exposure before launch. Do not change host firewall, routing or forwarding. Require explicit loopback binding and no master-server advertisement. Treat actual Windows binding and the behavior of any proposed master-server suppression switch as open questions. If isolation cannot be established, stop at fixture tests.
3. **Build fixed arguments.** Use the verified console executable from the instance root, a private working directory, filtered environment and no shell. Proposed tokens in order are `-console`, `-noconclr`, `-noaddons`, `-noworkshop`, `-disablehttp`, `+ip 127.0.0.1`, `+ip_steam 127.0.0.1`, `+hostport <reserved-port>`, `+sv_lan 1`, `+hide_server 1`, `+maxplayers 1`, `+gamemode sandbox` and finally `+map gm_construct`. Verify the effective bind options and timing on the selected build before relying on them. Supply no GSLT, remote console password, peer-to-peer flag, Workshop collection, mount path or arbitrary startup command. If a token is required for the isolated trial, stop. Public hosting requires a separate owner decision and a unique token per server under [Facepunch’s account rules](https://wiki.facepunch.com/gmod/Steam_Game_Server_Accounts).
4. **Prove the control channel.** Acquire the process lock before spawn. Create a dedicated ConPTY session and drain its output continuously, following [Microsoft’s pseudoconsole guidance](https://learn.microsoft.com/en-us/windows/console/creating-a-pseudoconsole-session). Verify the child image, PID, start time and lock. Check for a detached engine or launcher handoff. A console banner alone is insufficient. Require a fresh reply to an operator-style `status` line showing the expected map and an empty server, plus an owned loopback UDP endpoint on the reserved port. Reject wildcard or external binds, unexpected listeners and missing responses. Keep raw status text, identifiers and network addresses out of reports.
5. **Verify shutdown.** Send one console line containing `quit` followed by Enter to the owned session. Keep draining output. Require process closure with exit code zero, no signal, no surviving game child, no remaining listener, and release of only the original lock. Never infer shutdown from a closed pipe, disappearing window or missing query response. On timeout, preserve ownership and keep supervising. No forced termination, broadcast interrupt or automatic restart.
6. **Verify persistence separately.** [Garry’s Mod file writes](https://wiki.facepunch.com/gmod/file.Write) use the data directory. [Server SQLite](https://wiki.facepunch.com/gmod/sql) uses `sv.db`. [The shutdown hook](https://wiki.facepunch.com/gmod/GM:ShutDown) also runs on map changes, and [Facepunch warns against relying on last-moment saves](https://wiki.facepunch.com/gmod/File_Based_Storage). Inventory the actual instance’s `garrysmod/data`, `garrysmod/sv.db`, any SQLite sidecars, configuration, ban lists and map-specific persistence. Verify the exact paths before enabling backup. Keep private data out of stock distribution. Take a verified offline snapshot, change a disposable sentinel, restore with a safety snapshot, then start again and verify the restored state. Sandbox gameplay objects and third-party addon databases require independent evidence.

## Required regression cases

| Fixture | Passing result |
| --- | --- |
| Wrong app, mismatched branch, missing console build, missing stock map | No launch and no fallback to another binary. |
| Busy TCP or UDP port, missing bind confirmation, wildcard address, unexpected Steam listener | No ready state. Request a graceful stop if a test child exists. |
| Startup banner without a fresh status response, echoed command only, wrong map | Remain unconfirmed. Never report an unknown player count as zero. |
| Concurrent stops, ignored quit, console disconnect, delayed crash, replaced lock | Send one stop per pending request. Preserve ownership on uncertainty, classify a late crash independently and leave foreign locks intact. |
| Map change, stalled save, corrupt snapshot, failed restore switch | Require confirmed exit before backup. Block restart after failed verification. Preserve the previous state and any recovery marker. |
| Clean stop, offline backup, restore and second start | Verify file digests, the safety snapshot, new process ownership, expected map and released ports after the final quit. |

## Acceptance record

Record the exact public build, executable and architecture, console transport, map, observed protocol and bind scope, status response, exit code, stop duration, ownership release, snapshot and restore results, and second-start outcome. Track multiplayer joins and public hosting separately. A Garry’s Mod result applies only to the verified game, branch and platform.
