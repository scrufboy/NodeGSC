# Windows dedicated hosting profiles

These five experimental profiles have synthetic launch tests only. No live server, successful login, clean save or recovery has been verified. Use a separate, authorized stock Windows installation per instance. Check publisher requirements and applicable terms before starting. The manager neither accepts terms nor supplies client entitlements.

| Profile and Steam tool | Launch and ports | Persistent state |
| --- | --- | --- |
| ARK: Survival Evolved (`ARKSE`, 376030) | The Island. The game port, peer port and Steam query port occupy three consecutive UDP ports. The travel URL sets `Port`, `QueryPort` and `MaxPlayers`. | Full installation including `ShooterGame/Saved`. World selects `AltSaveDirectoryName`. |
| ARK: Survival Ascended (`ArkSurvivalAscended`, 2430930) | The Island WP. Separate `-Port` and `-WinLiveMaxPlayers` switches. Two UDP ports reserved. No Steam query promised. | Full installation including `ShooterGame/Saved`. The game adds a map directory beneath the chosen save ID. |
| ARK Ascended Server API (APPID 2430930) | Import an already configured [single-process server](https://github.com/gabomarin/yark/blob/main/docs/asa-api.md) with the expected Version.dll and ArkApi/AsaApi.dll files. Uses the same settings as Ascended. | Includes plugins. Only import trusted builds. Confirm successful plugin load in the server logs. The separate launcher is unsupported. |
| Conan Exiles (`CE`, 443030) | Current Windows shipping server directly, with `-MULTIHOME=127.0.0.1`. Three consecutive UDP ports for game, pinger and query. | Full installation including `ConanSandbox/Saved` and configuration. One default database per instance. Changing a label does not switch databases. |
| Space Engineers (`SE`, 298740) | Foreground `-console`, loopback IP, game port and player limit. | Full installation including stock defaults. `-path` places each world's configuration and `Saves` under `game/NodeGSCData/<world>/`. The separate instance `data/` directory is still validated and receives no saves. |

ARK may advertise publicly. Use a distinct join password because local process inspection can reveal arguments. Protect snapshots and logs. Conan and Space Engineers request loopback binding without a managed password. Verify the actual listener, backend visibility and local access before trusting isolation. Keep remote administration, mods, port forwarding and firewall changes outside these tests. Use the third port for direct Steam queries on Evolved and Conan. The adapters leave automated roster queries disabled.

## Evidence

- The ARK community maintains [dedicated setup](https://ark.wiki.gg/wiki/Dedicated_Server_Setup) and [server configuration](https://ark.wiki.gg/wiki/Server_configuration). Public file lists identify [Evolved’s island map](https://steamdb.info/patchnotes/5120773/) and [Ascended’s Windows layout](https://steamdb.info/patchnotes/25924272/). Operator guides describe console interruption for [Evolved](https://steamcommunity.com/sharedfiles/filedetails/?id=833890869) and [Ascended](https://wuldi.com/en/news/how-to-create-ark-asa-server). Verify save completion separately.
- Funcom documents [ports and settings](https://www.conanexiles.com/dedicated-servers/), [multihome and player arguments](https://forums.funcom.com/t/conan-exiles-dedicated-server-launcher-official-version-1-10-0-beta/21699/1) and [Ctrl+C shutdown](https://forums.funcom.com/t/conan-exiles-dedicated-server-launcher-official-version-1-10-0-beta/21699?page=100). The [Windows package listing](https://steamdb.info/patchnotes/27042000/) identifies the shipping executable and content files. The [operator guide](https://gamesomg.com/conan-exiles-dedicated-server-setup/) explains why tracking only the root launcher can orphan the server.
- Keen covers [installation, licensing and command arguments](https://www.spaceengineersgame.com/dedicated-servers/). The [Keen forum](https://forum.keenswh.com/threads/attention-dedicated-server-auto-save-problems.7039388/) discusses console shutdown. Public file lists identify the [server library](https://steamdb.info/patchnotes/23247352/) and [content](https://steamdb.info/patchnotes/23126696/).

## Acceptance checks

Run `node --test tests/hosting-games.test.js` for isolated fixtures. These check identity, required files, Windows headers, links, input limits, launch arguments and stop requests. File checks cannot establish package authenticity or full installation integrity.

Before promoting any profile, use an isolated authorized Windows test host.

1. Verify the current package layout, default world creation, actual foreground PID and listening ports. Check a second instance on a disjoint range and a collision on the third port where applicable.
2. Join with a compatible client, check slot limits and reject the wrong ARK password. Check that loopback profiles reject an external join.
3. Make a distinct world change, send Ctrl+C through the private console and wait for a saved world, process exit and released ports. A sent key alone proves none of these. On timeout, keep ownership and investigate without forcing termination.
4. Restart, verify persistence, then restore a stopped snapshot into another isolated test instance. Verify configuration, world changes and that the original instance remains untouched. Review any absolute Space Engineers save references before starting the restored copy.
5. For Space Engineers, confirm the full installation backup contains stock text defaults, the world configuration and its saves. Check a fresh distribution for the required defaults and the absence of private world data.
