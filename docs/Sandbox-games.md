# Windows folder imports

These four experimental profiles use operator-supplied Windows x64 server files. Prepare and stop the original server first. Complete the publisher’s licensing, runtime setup and authentication yourself. Create a new instance, choose the corresponding profile and import the prepared folder. The manager copies the entire folder and starts the fixed executable directly. No launcher script, downloaded game or credential is included in this project.

**Keep snapshots and ZIPs private.** They include the whole installed game tree, including custom scripts, private settings, saved worlds, the FXServer licence configuration and any Hytale authentication files. Someone with both Hytale authentication files may gain access to the server account. Restrict access to the instance and backup storage. Use encrypted storage for any additional copies. Never attach a full archive to an issue or publish it. Rotate credentials with the publisher if an archive is exposed. Restoring an older copy can also restore expired credentials. Check authentication again before starting.

Only use trusted files. The checks inspect headers and expected files without running them. They cannot establish publisher authenticity or constrain the scripts and plugins a game runs. The local bind settings cover the documented game endpoints. Additional listeners, third-party code, telemetry and publisher connections require separate review. Keep enough space for staging, snapshots, ZIPs and a pre-restore safety copy.

## Jedi Academy

Select the prepared GameData folder containing the OpenJK console server `openjkded.x86_64.exe`, `base/jampgamex86_64.dll` and your own `base/assets0.pk3` through `base/assets3.pk3`. Use a clean base without a loose `autoexec.cfg`. The server uses the installation as both its base and home, starts a free-for-all on `mp/ffa1`, requests local dedicated mode and binds IPv4 loopback. The default UDP port is 29070. The name and 1–32 slots come from this instance. Stop sends `quit` to the private console.

The [OpenJK installation guide](https://github.com/JACoders/OpenJK/wiki/Installing-OpenJK) documents the Windows layout. The [dedicated server manual](https://manpages.debian.org/experimental/openjk-academy-server/openjkded.6.en.html) covers console options. The [Jedi Academy server guide](https://taysta.github.io/TaystJK/server-hosting/run-a-server/) describes local mode and the separate game library. The [OpenJK server template](https://github.com/CubeCoders/AMPTemplates/blob/main/jedi-academy.kvp) corroborates the x64 executable, home path and quit command.

## FiveM and RedM

Select the data folder itself. Place the trusted Windows server artifacts under `server/` so the data folder contains `server/FXServer.exe`, `server/citizen-server-impl.dll`, `server/citizen/`, `server.cfg` and `resources/`. The working directory is the data folder. The only launch arguments are `+exec server.cfg`. Stop sends `quit`. The [vanilla server setup guide](https://docs.fivem.net/docs/server-manual/setting-up-a-server-vanilla/) explains the data folder and key registration.

Prepare a minimal UTF-8 configuration using these rules. The parser never edits your file.

- Bind one `endpoint_add_tcp` and one `endpoint_add_udp` to the same `127.0.0.1` address and instance port, normally 30120. Match `sv_maxclients` to 1–48 slots. Use `set onesync on` for 32 or more and respect your subscription limit.
- Supply your own `sv_licenseKey` in the private file. Set `sv_master1 ""`. Cfx.re [documents this setting](https://docs.fivem.net/docs/server-manual/server-commands/#sv_master1-newvalue) as disabling browser joins. The server can still register with Cfx.re. The adapter rejects `sv_lan` and alternate authentication modes.
- Use `set gamename rdr3` for RedM. FiveM accepts `set gamename gta5` or the default. Add individual `ensure` lines for mapmanager, spawnmanager and sessionmanager or sessionmanager-rdr3. Additional accepted names are chat, basic-gamemode, hardcap, baseevents, rconlog, redm-map-one, fivem-map-skater and fivem-map-hipster. Each needs its own [resource manifest](https://docs.fivem.net/docs/scripting-manual/introduction/introduction-to-resources/) directly under its resource folder, either at the top level or in one bracketed category.
- Optional fields include `sv_hostname`, `sets sv_projectName`, `sets sv_projectDesc`, `sets locale`, `sets tags`, `sv_scriptHookAllowed 0` and `sv_endpointPrivacy true`. Quote multiword values. Use full-line # comments. Omit other directives, nested configuration files, command separators and remote administration. See the [Cfx.re console reference](https://docs.fivem.net/docs/server-manual/server-commands/#quit) for quit behavior.

## Hytale

Use the [Hytale server manual](https://support.hytale.com/hc/en-us/articles/45326769420827-Hytale-Server-Manual) to prepare and authenticate the server outside the manager. Stop the server cleanly. Select the folder containing `HytaleServer.jar`, `Assets.zip`, `config.json`, `auth.enc`, `auth.key` and any existing `universe/`. This profile expects a flat layout, with a complete x64 Java 25 runtime under `jre/` including `bin/java.exe`, `bin/server/jvm.dll`, `lib/modules` and `release`. If the official launcher keeps the assets one directory above the server, prepare a separate copy with the assets alongside the JAR. Keep the original installation intact.

Match the instance slots to `MaxPlayers` in the [server configuration](https://docs.hytale.com/api/com/hypixel/hytale/server/core/HytaleServerConfig). The local game uses authenticated mode and QUIC over UDP, normally `127.0.0.1:5520`. The manager starts Java directly and never performs an interactive login. A file check cannot verify that a login remains valid. Stop sends [`/stop`](https://hytl.dev/wiki/server/commands) and allows three minutes for the [server stop command](https://docs.hytale.com/api/com/hypixel/hytale/server/core/command/commands/server/StopCommand) to finish.

## Verification

Run `node --test tests/sandbox-games.test.js` with Node 24. The fixtures check the game layouts, profile identities, launch arguments, shutdown commands, config limits, missing or duplicate resources, redirected paths and error privacy. No real servers or accounts are used. Validate each game on a disposable installation before using a live world. Confirm the address, actual slot limit, player connection, successful stop and readable saved state after restart. A shutdown timeout leaves the server under supervision. A backup requires a confirmed clean exit.
