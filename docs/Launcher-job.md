# Windows launcher job watcher

`spawnLauncher(file, cwd, env)` in `engine/launcher-job.js` synchronously returns the actual Node `ChildProcess` for a hidden Windows PowerShell watcher. Its PID, pipes and `spawn`, `exit` and `close` events belong to the watcher. A successful spawn only establishes that PowerShell started. It says nothing about game readiness.

## Ownership

1. The supervisor must hold the instance lock before calling the watcher. The game adapter is responsible for the approved edition, trusted publisher, controller settings, disabled service attachment, update and restart behavior, and absence of external command hooks. The common launcher checks the complete instance tree.
2. The watcher accepts only a canonical local `game/Server.exe` beside exactly one of `Heat.exe` and `ROK.exe`. It checks both PE files, parent directories, links and file identity. It compares SHA-256 digests again after PowerShell startup while holding the files open for reading. These checks detect substitution during handoff. The digests do not establish publisher authenticity.
3. Node invokes the fully qualified system Windows PowerShell with a fixed command, no profile, no shell expansion and a restricted environment. The watcher checks the running image against the Windows system directory and verifies its [Microsoft signature](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.security/get-authenticodesignature) before compiling the fixed .NET helper. No operator data enters script text. Private handoff variables are removed before starting the controller.
4. The helper [creates an unnamed job](https://learn.microsoft.com/en-us/windows/win32/api/jobapi2/nf-jobapi2-createjobobjectw) and [assigns itself](https://learn.microsoft.com/en-us/windows/win32/api/jobapi2/nf-jobapi2-assignprocesstojobobject) before starting the controller. It checks for exactly one active member. If an enclosing job prevents [nested membership](https://learn.microsoft.com/en-us/windows/win32/procthread/nested-jobs), startup fails without launching the controller. No breakaway, termination policy, limits or privilege changes are requested.
5. The helper [detaches its own console](https://learn.microsoft.com/en-us/windows/console/freeconsole) and starts only the local controller through `Process.Start` with no arguments, [shell execution disabled](https://learn.microsoft.com/en-us/dotnet/api/system.diagnostics.processstartinfo.useshellexecute) and normal window creation. The operator uses the visible controller for a manual clean shutdown. Watcher stdin is never forwarded. The watcher sends no stop signal and never kills a process.
6. After the controller exits, the helper [queries its own job](https://learn.microsoft.com/en-us/windows/win32/api/jobapi2/nf-jobapi2-queryinformationjobobject) every 200 ms until [ActiveProcesses](https://learn.microsoft.com/en-us/windows/win32/api/winnt/ns-winnt-jobobject_basic_accounting_information) equals one, the watcher itself. It waits even if the controller failed. There is no grace deadline that converts uncertainty into success.

## Supervisor contract

Record the watcher PID. Release the instance lock only after confirmed normal watcher closure with exit code zero. Treat exceptions after spawn, nonzero or missing exit codes, lost watchers and signals as uncertain. Retain the lock and block restart, backup, restore and distribution until ownership is reviewed. No kill-on-close setting is enabled. Loss of the watcher can leave the controller or game running.

Zero requires a successful controller exit, at least two job members over its lifetime, no reported job-limit terminations and only the watcher remaining. Job accounting does not report each descendant's exit status or prove a world save. [Default child inheritance](https://learn.microsoft.com/en-us/windows/win32/procthread/job-objects) covers ordinary child processes. Existing services, external brokers and launches outside that process tree are outside the guarantee.

## Checks

Run `node --test tests/launcher-job.test.js` on Windows x64. The tests compile a small, self-contained .NET fixture in a temporary directory under the test folder. Its GUI-subsystem image has no UI. It writes local markers and starts only copies of itself. No game image is used.

The tests cover invalid paths, links, malformed files, ambiguous editions, caller environment overrides, ordinary Node process events and both successful and failed controller exits. They keep the child and grandchild alive separately and check the watcher before releasing each. A real controller window, game startup, player connections and save recovery still require separate operator testing.
