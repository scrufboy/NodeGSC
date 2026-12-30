# Node GSC | Project Zomboid Build 42 verification

## Choosing a hosting mode

Both Project Zomboid profiles use one Build 42 launcher. Select **Hosting mode** while creating the instance. Existing servers and records without a mode keep Steam enabled. Create a new instance to change modes.

**Local only · this PC** runs one local slot on Windows x64. It sets the JVM's Steam switch to zero, passes the [dedicated server options](https://theindiestone.com/forums/topic/19587-dedicated-server-command-line-options/) `-nosteam -ip 127.0.0.1`, and reserves the game port and the next UDP port. This mode requires the server's non-Steam native library and either a new private data folder or a matching local-only backup. It has a 2 GiB maximum Java heap and uses two logical processors. Leave extra memory for native allocations and the operating system.

The launcher creates a closed, unlisted world with automatic router mapping, RCON, Discord integration, workshop items and mods disabled. On subsequent starts it checks the generated INI and refuses conflicting values without replacing it. The local-only marker travels with backups. Its presence blocks Steam launches, including after a restore. Uptime and player counts require separate checks. Steam clients, LAN and Internet connections are outside this test.

The JVM receives the initial administrator password as a process argument. Use a unique secret on a trusted computer. Anyone able to inspect process arguments might see it. Keep the instance and backups private.

## Windows x64 local-only verification

**Both launches passed with the production local-only settings.** The test compared both bundled catalogue entries against one isolated Build 42.23.0 installation (public build `27379959`). Each produced the same launch plan. The supervisor ran that plan directly on a new one-slot world, then on its restored copy. The test made no changes to the arguments, environment or generated INI.

| Check | Fresh world | After restore |
| --- | --- | --- |
| Game readiness message plus loopback UDP listener | 229.37 s | 161.37 s |
| Explicit save followed by updated, nonempty world file | Passed | Passed |
| Elapsed time from preparation through clean exit | 247.33 s | 180.81 s |
| Console quit, exit code zero, lock and ports released | Passed | Passed |

The monitor verified each JVM's identity and ownership. It observed only IPv4 loopback sockets for the server. After the first stop, the manager backed up 78 files and restored the world. The SHA-256 digest of `map_t.bin` matched the saved copy. A separate safety snapshot retained the test file added after backup.

This test covered the production launcher, supervisor and storage operations on Windows. It did not test a remote connection, an actual player joining, Steam hosting, the desktop interface or performance under load.

## Earlier Windows x64 development probe, 29 December 2026

The bundled `ProjectZomboid` and `ProjectZomboid42` entries both resolved to the `zomboid` adapter for dedicated server app `380870`. The harness compared their complete launch plans for the same fresh world before applying any test overrides. This covers one shared implementation.

[The Indie Stone released Build 42.23 on 14 December](https://projectzomboid.com/blog/news/2026/12/build-42-23-released/). Anonymous SteamCMD discovery returned `public` build `27379959` and `pre-release` build `27293642`. The test downloaded only the public Windows server. SteamCMD completed validation, and the new local manifest reported the expected app, state 4 and build `27379959`. The server shipped with a bundled 64-bit Java runtime and a no-Steam launcher. The harness checks the launcher as text and runs the JVM directly through the existing supervisor.

### Observed outcome

**Passed on the second fresh world.** The first JVM took longer than the initial three-minute startup deadline. It processed the queued `quit` and exited cleanly. I verified the process and lock were gone, kept that synthetic session separate under the ignored test root, and prepared empty folders for a second world in the same depot. The final harness allows seven minutes for startup.

| Check | Observed result |
| --- | --- |
| Version and ownership | The running server reported 42.23.0. The supervisor PID, lock record, owner and JVM executable agreed. |
| Network | The non-Steam server was ready on IPv4 loopback. The harness observed no wildcard or non-loopback endpoint on its PID. |
| Save and quit | The explicit `save` command was followed by a fresh, non-empty `map_t.bin`. Console `quit` returned exit code 0 with no signal. The lock cleared and both candidate ports were free. |
| Recovery | A 74-file snapshot restored successfully. The restored world file matched its SHA-256 digest. The automatic safety snapshot retained the file added after backup. |
| Regression | 18 focused tests passed, including five fixtures inside the private harness. |

The stock server reported an unrecognised `-statistic` argument and script or asset diagnostics on startup. The flag also appears in the supplied launcher. These did not prevent the observed save and recovery. A follow-up can examine the flag and the depot's asset diagnostics separately.

## Test boundaries

- The private probe uses the bundled adapter and a fresh single-slot world. Its launch overrides disable Steam, select IPv4 loopback and keep the Java home, temporary files and game cache inside the test directory. See the [developer's dedicated server options](https://theindiestone.com/forums/topic/19587-dedicated-server-command-line-options/).
- The earlier probe used a 2 GiB maximum heap and two active processors for an empty world. The local-only mode now uses those limits. Steam mode retains its 8 GiB ceiling. Both probes check for 5 GiB available memory, 6 GiB free commit capacity and 24 GiB free disk space. These are local safety thresholds.
- It checks for an occupied port pair, verifies the child image and lock, inspects sockets by process ID, sends `save` over stdin, checks a fresh world timestamp, then sends `quit`. It requires a clean exit, released ownership and free ports before snapshotting. The restore check compares the saved file digest and locates a new test-only file in the automatic safety snapshot.
- Scope excludes Steam-enabled hosting, remote clients, player counts, performance, the packaged desktop and the production installer. All generated files remain local to the ignored development area. The scripts and evidence contain no live configuration or game data.
