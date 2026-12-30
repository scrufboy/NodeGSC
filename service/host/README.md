# Node GSC Windows service host

This Windows x64 executable adapts the Service Control Manager (SCM) to the Node GSC daemon. It never installs a service, edits the registry, restarts a failed daemon or terminates games.

## Offline build

From this folder run `./Build-Host.ps1 -Test` in PowerShell. Use the .NET 10 x64 SDK and Node.js 24. The script finds dotnet.exe on PATH. For a separate SDK, pass its directory with `-SdkRoot` and use the same directory for `-RuntimeRoot` when staging. The build uses no external package sources. Build output goes to `../obj/service-host` relative to the project root.

The fixture launches the actual host with synthetic scripts and a private copy of the local Node executable. It verifies protocol ordering, failure reporting, redaction, omitted environment overrides and each shutdown signal. It does not exercise SCM registration, service account permissions, real power loss, game shutdown or backup restoration.

## Fixed layout

Keep all four published host files together. The executable resolves siblings relative to its own location and rejects linked target paths. The signed Node runtime, daemon and its dependencies must come from the approved package. The host does not establish package provenance. Restrict write access to the host, runtime and program trees to trusted deployment administrators. Keep writable server data separate.

```text
host/
  NodeGSC.ServiceHost.exe
  NodeGSC.ServiceHost.dll
  NodeGSC.ServiceHost.deps.json
  NodeGSC.ServiceHost.runtimeconfig.json
program/
  node.exe
  service/daemon.cjs
  engine/
  node_modules/
```

The host requires the x64 .NET 10 runtime. With a private runtime, set [DOTNET_ROOT_X64](https://learn.microsoft.com/en-us/dotnet/core/tools/dotnet-environment-variables#dotnet_root-dotnet_rootx86-dotnet_root_x86-dotnet_root_x64) in the **host process environment** before launch, pointing to the protected directory containing the runtime's `host` and `shared` folders. A service account may lack access to a developer's build SDK. The Node child gets a limited environment with system directories, ProgramData and temporary directories. It receives no inherited Node options, alternate module path, secrets or runtime overrides.

## Operation

SCM service name `NodeGSC` uses a dedicated process with no arguments. The child runs with `program` as its working directory and one fixed invocation of `node.exe` with the absolute daemon path and `--service`. The host's sole alternate mode, `--console-test`, passes `--console-test` to the same daemon. Use that mode with an isolated test layout.

* The host waits up to 120 seconds for the exact line `READY` before reporting running.
* STOP sends `STOP`. SHUTDOWN and PRESHUTDOWN send `PRESHUTDOWN`. Only the first request is sent. Console input closure also requests STOP. The daemon should drain on parent pipe closure.
* The host expects `STOPPING`, then `STOPPED`, then process exit 0. The exit deadline is 270 seconds after sending the request. The host closes its handles on timeout. An unresolved child can remain active. Verify process ownership and locks before any restart.
* Pending waits have a 15-second wait hint and a bounded five-second checkpoint interval. Configure a [preshutdown timeout](https://learn.microsoft.com/en-us/windows/win32/api/winsvc/ns-winsvc-service_preshutdown_info) of at least 300,000 milliseconds for service use. Windows can cut off shutdown early, especially under the shorter default budget.

The test console emits only `READY`, `STOPPING`, then `STOPPED` on success or `ERROR` on failure. The host consumes both child streams without forwarding free text. On a service failure it uses a [nonzero SCM status](https://learn.microsoft.com/en-us/windows/win32/api/winsvc/nf-winsvc-setservicestatus) with a numeric service-specific code.

| Code | Meaning |
| --- | --- |
| 1–4 | Host failure, invalid arguments, dispatcher unavailable or status reporting failure |
| 10 | Child path or launch failed |
| 11–12 | Startup deadline, status failure during startup or early daemon failure |
| 13 | Unexpected failure while running |
| 14–15 | Stop request write failure or exit timeout |
| 16 | Missing, duplicated, out-of-order or truncated shutdown acknowledgement |
| 17 | Nonzero child exit after a stop request |
