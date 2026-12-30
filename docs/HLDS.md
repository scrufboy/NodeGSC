# GoldSrc on Windows

Half-Life Dedicated Server (HLDS) can open its own native console after the manager starts it. On the Deathmatch Classic trial, the original 4096-column terminal ended with Windows status `0x80000003`. Launching with an 80-column, 25-row terminal kept the process running. Sending `quit` to the original pseudoconsole still timed out.

## How the manager stops HLDS

1. The manager starts the exact GoldSrc server executable with the selected game directory, a loopback address, LAN mode, disabled master registration and a private join password. Use a unique password. Local process inspection can expose launch arguments.
2. The supervisor verifies its attached child and ownership lock. A hidden Windows PowerShell helper checks the executable, process start time and Windows session again. It requires the instance ID and both PIDs to match the live lock.
3. The helper [attaches to the game’s console](https://learn.microsoft.com/en-us/windows/console/attachconsole). It verifies the window, rereads the lock, and checks the [console process list](https://learn.microsoft.com/en-us/windows/console/getconsoleprocesslist). Only HLDS and the helper may be attached. It writes [key input records](https://learn.microsoft.com/en-us/windows/console/writeconsoleinput) for `quit` and Enter, then detaches. It cannot send a caller-supplied command.
4. The supervisor waits for a clean process exit and lock release. If ownership, access or exit cannot be confirmed, the operation fails. Inspect the server’s own console before retrying. The manager does not send global keystrokes or force termination.

Windows PowerShell must support compiling the small local console helper. Restricted PowerShell environments may prevent shutdown. Verify a normal stop before enabling automated restarts. If a separate game console is visible, keep it open while the server is running.

## Deathmatch Classic trial

The isolated Windows trial used Valve’s anonymous [dedicated server distribution](https://partner.steamgames.com/doc/sdk/uploading/distributing_gs). The manager verified the signed SteamCMD installation, requested only [HLDS app 90](https://steamdb.info/app/90/depots/) with the DMC selector and validated the engine, game library and map. No game client was installed. No firewall rule was changed.

The updated manager passed these checks on Windows.

- Both starts used the manager’s production launch settings. The checks confirmed process identity, the ownership lock and loopback-only game listeners. The native console displayed `dmc_dm2` on each start. HLDS also made outbound Steam connections.
- Each stop required one request and returned exit code zero. The manager released the lock and the game port. Neither stop required a forced exit.
- The offline snapshot contained 6,029 files totaling 953,461,575 bytes. The manager verified a 502,547,651-byte ZIP. The temporary join password was absent from the files checked before backup.
- The first restore encountered a directory lock. The original tree and both recovery points remained intact. A retry in a fresh manager process succeeded. The restored map matched the original checksum, the test file recovered its initial value, and the safety snapshot retained the later change. The second start and stop ran from the restored installation.

Deathmatch Classic has no persistent world save. A disposable file inside the private game directory provided the recovery check. The trial restored the native snapshot. It did not import the ZIP. The A2S player query did not produce a usable response. Player counts, client joins and public hosting remain unverified. See below for the additional Windows trials.

## Additional app 90 trials

The initial failures occurred before the game map was confirmed. A diagnostic Ricochet launch created `steam_appid.txt` and then exited. The next launch on the same installation loaded the expected map. A separate run on a pristine copy confirmed the fix on the first launch.

SteamCMD still installs app 90. After checking files and ports, the manager writes the selected game’s ID into a missing `steam_appid.txt` in its own instance. A matching file stays untouched. A conflicting ID, link or invalid file stops startup without being replaced. Each passing retest below used a fresh game directory, a private loopback server, a map check in its own console and one stop request. The process exited with code zero and released its lock and ports. No multiplayer clients joined.

| Profile | Result |
| --- | --- |
| Counter-Strike 1.6 | Passed on first start with ID 10. Confirmed `de_dust2` and a clean quit. |
| Counter-Strike Condition Zero | Passed on first start with ID 80. Confirmed `de_dust2_cz` and a clean quit. |
| Ricochet | Passed on first start with ID 60. Confirmed `rc_arena` and a clean quit. |
| Team Fortress Classic | Passed on first start with ID 20. Confirmed `2fort` and a clean quit. |
| Day of Defeat | Passed on first start with ID 30. Confirmed `dod_anzio` and a clean quit. |
| Opposing Force | Passed on first start with ID 50. Confirmed `op4_bootcamp` and a clean quit. |

The network query returned no usable count. The decoder accepts matching, single-packet GoldSrc replies. It checks map, mod, capacity, port when present, dedicated Windows mode and password protection. An unanswered or inconsistent query cannot authorize a restart when waiting for an empty server.

For the dashboard, Node GSC can read the first status row of its own HLDS console when the network query is unavailable. The helper verifies process identity, the live ownership lock and console membership before reading. Only a count matching the map and slot limit is returned. The display reuses a sample for up to 30 seconds. A real Condition Zero server reported 0 of 2 players, including when Windows padded the row with null characters and spaces. Occupied sessions remain untested.
