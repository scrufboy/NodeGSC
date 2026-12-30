'use strict';

// Only a verified local launch may receive a tested badge. Never read these
// results from imported plugin data or a server's stored configuration.
const windows = new Map([
  ['egs', [530870, 'partial', 'A password-protected, unlisted trial created a world and started a playfield. Game TCP and UDP listened on all interfaces. Ctrl+C timed out. The dedicated server and playfield required forced shutdown. The lock and ports cleared. No client joined.']],
  ['bt', [1026340, 'tested', 'Build 27568457 started with a password, authentication required, listing off and UPnP off. UDP used all interfaces and TCP used loopback on the game port. One quit released the process and sockets. Campaign saves, client joins and the query port remain unverified.']],
  ['mcbe', [null, 'tested', 'Bedrock 1.26.66.1 initialized a world, signed in to NetherNet, accepted a loopback TCP connection and saved on stop with exit code zero. UDP 7551 bound on all interfaces. Gameplay UDP, client joins and recovery remain unverified.']],
  ['sdtd', [294420, 'failed', 'Stable build 27247313 reached Navezgane startup and loopback control on two attempts. Epic device registration returned NoLoginTicket before gameplay both times. Exit code zero preceded any save or manager stop. The process, sockets and lock cleared. No client joined.']],
  ['eco', [739590, 'failed', 'Build 27573072 installed but the server exited with code 1000 before it was ready. The local log recorded an authentication cancellation. No client joined.']],
  ['avorion', [565060, 'tested', 'Build 27407071 connected to Steam and completed startup with listing disabled and four slots. UDP ports +2 and +3 used all interfaces. A repeat launch with the same galaxy ended with /stop, exit code zero and no held sockets. No client joined.']],
  ['nucleardawn', [111710, 'tested', 'The dedicated import loaded downtown with 0 of 16 players via console status. Disabling SourceTV removed UDP 27020. Game TCP and UDP and a dynamic TCP listener stayed on loopback. One quit freed all ports. SteamCMD alone was incomplete. No client joined.']],
  ['armareforger', [1874900, 'tested', 'Build 26634883 accepted the absolute configuration path, created the game and registered the server. Game and query sockets used loopback UDP. Ctrl+C released the lock and sockets with exit code zero. The engine logged resource warnings. Session recovery and client joins remain unverified.']],
  ['corekeeper', [1963720, 'tested', 'Build 27381648 reopened a verified test world in slot zero and wrote a fresh save. Direct UDP used loopback. Query and dynamic UDP used all interfaces. One managed stop exited with code zero and freed the lock and ports. The previous save matched its in-game backup. No client joined.']],
  ['cubicodyssey', [3858450, 'partial', 'Build 27574003 created a private lobby, wrote three save files and exited cleanly after one quit. Eleven temporary UDP sockets on all interfaces cleared, but no listener appeared on ports 27001–27015 during observation. Client connectivity remains unverified.']],
  ['bw', [423410, 'partial', 'Build 5059939 passed access file initialization. During an early stop the game reported startup and opened both game and query UDP on all interfaces despite the loopback setting. Unity then crashed. The process, lock and sockets cleared. No match or join was verified.']],
  ['inss', [581330, 'partial', 'Build 27218373 loaded Farmhouse Checkpoint. Gameplay UDP used loopback. The query port and other UDP sockets used all interfaces. An early manager stop timed out. A separately verified console interrupt closed the server. The revised stop needs a live retest. No client joined.']],
  ['onset', [1204170, 'tested', 'The server rejected localhost. With 127.0.0.1 and the shipped dotnet folder it reached listening state without startup errors. Game UDP, file TCP and a dynamic TCP socket used loopback. Query UDP used all interfaces. The managed quit hook exited with code zero and released the ports. Client joins, scripting and transfers were not tested.']],
  ['automobilista2', [1338040, 'tested', 'Sports Play on build 27532689 opened only the loopback UDP game port. Backup, settings restore, relaunch and clean Ctrl+C shutdown passed. No client joined a race.']],
  ['tf2', [232250, 'tested', 'Team Fortress 2 x86 build 27630350 loaded ctf_2fort. Private console status confirmed 0 of 24 slots. One quit released the lock and all loopback ports. UDP counts and client joins are unverified.']],
  ['tf2_64bit', [232250, 'tested', 'Team Fortress 2 x64 build 27630350 loaded ctf_2fort. Private console status confirmed 0 of 24 slots. One quit released the lock and all loopback ports. UDP counts and client joins are unverified.']],
  ['l4d2', [222860, 'tested', 'Left 4 Dead 2 build 26770943 loaded c1m1_hotel. The private Windows console confirmed 0 of 4 co-op slots. One quit released its lock and loopback ports. UDP queries and client joins remain unverified.']],
  ['ins', [237410, 'tested', 'Insurgency build 20000984 confirmed market.bsp via host_map and 0 of 16 humans via the private console. Two UDP sockets and one TCP listener stayed on loopback. A normal quit released the lock, sockets and TCP reservation. The UDP query did not answer. No client joined.']],
  ['nmrih', [317670, 'tested', 'Build 24996675 loaded nmo_broadway using matching signed Steam libraries. Console status confirmed 0 of 8 players and loopback only. One quit released all five sockets and the lock. Client joins and UDP player counts are unverified.']],
  ['risingworld', [339010, 'tested', 'Build 27483588 reached dedicated readiness and created a named world. UDP gameplay used loopback at base + 1. Steam initialization opened UDP sockets on all interfaces. One quit released the lock and listeners. All 15 world databases matched after restore. No client joined.']],
  ['zps', [17505, 'tested', 'Zombie Panic! Source loaded zps_cinema on loopback and quit cleanly. Player polling is disabled after Windows exits during active checks. Player counts and multiplayer joins are unverified.']],
  ['hl2dm', [232370, 'tested', 'Half-Life 2 Deathmatch loaded dm_lockdown. Local console status confirmed the host, loopback port and 0 of 2 slots. One quit released the lock and listeners. UDP queries and client joins remain unverified.']],
  ['dods', [232290, 'tested', 'Day of Defeat Source loaded dod_anzio. Local console status confirmed the host, loopback port and 0 of 2 slots. One quit released the lock and listeners. UDP queries and client joins remain unverified.']],
  ['css', [232330, 'tested', 'Counter-Strike Source loaded de_dust2. Local console status confirmed the host, loopback port and 0 of 2 slots. One quit released the lock and listeners. UDP queries and client joins remain unverified.']],
  ['vts', [null, 'tested', 'Vintage Story 1.22.8 passed loopback TCP and UDP startup, save, quit, full restore and relaunch. No client joined.']],
  ['valheim', [896660, 'tested', 'The Steam adapter passed start, stop, save, restore and relaunch tests on the development PC. Multiplayer remains untested.']],
  ['valheim-crossplay', [896660, 'tested', 'PlayFab registered an unlisted lobby on Windows. Wait for Join details to get the active code. Client joins remain untested.']],
  ['unturned', [1110390, 'tested', 'PEI loaded on Windows. The local player query, clean Shutdown, backup and restore passed. LAN multiplayer joins remain untested.']],
  ['gmod', [4020, 'tested', 'Garry’s Mod passed Windows startup, private console status, clean shutdown, full restore and relaunch. UDP queries and multiplayer joins remain unverified.']],
  ['dmc', [90, 'tested', 'Deathmatch Classic loaded dmc_dm2 on loopback and exited cleanly from its own Windows console. Player queries and multiplayer joins remain unverified.']],
  ['zomboid', [380870, 'tested', 'Local only · this PC passed two Build 42.23.0 launches, saves, clean stops and a 78-file recovery. Both entries use this adapter. Steam hosting and client joins are untested.']],
  ['terraria', [null, 'tested', 'Windows 1.4.6.2 loaded a restored world with -nogns. Ten follow-up checks found only one TCP listener on loopback. One exit saved the world and released the process, port and lock.']],
  ['dod', [90, 'tested', 'Day of Defeat loaded dod_anzio on the first Windows start with game ID 30. Loopback and a clean quit passed. No client joined.']],
  ['hlof', [90, 'tested', 'Opposing Force loaded op4_bootcamp on the first Windows start with game ID 50. Loopback and a clean quit passed. No client joined.']],
  ['cscz', [90, 'tested', 'Counter-Strike Condition Zero loaded de_dust2_cz on the first Windows start with game ID 80. Loopback and a clean quit passed. No client joined.']],
  ['cs', [90, 'tested', 'Counter-Strike 1.6 loaded de_dust2 on the first Windows start with game ID 10. Loopback and a clean quit passed. No client joined.']],
  ['rcc', [90, 'tested', 'Ricochet loaded rc_arena on the first Windows start with game ID 60. Loopback and a clean quit passed. No client joined.']],
  ['tfc', [90, 'tested', 'Team Fortress Classic loaded 2fort on the first Windows start with game ID 20. Loopback and a clean quit passed. No client joined.']],
]);

function trial(game) {
  const record = windows.get(game.id);
  if (!record || game.appId !== record[0]) return null;
  return Object.freeze({ result: record[1], note: record[2] });
}

module.exports = { trial };
