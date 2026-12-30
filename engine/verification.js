'use strict';

// Only a verified local launch may receive a tested badge. Never read these
// results from imported plugin data or a server's stored configuration.
const windows = new Map([
  ['automobilista2', [1338040, 'tested', 'Sports Play on build 27532689 opened only the loopback UDP game port. Backup, settings restore, relaunch and clean Ctrl+C shutdown passed. No client joined a race.']],
  ['tf2', [232250, 'tested', 'Team Fortress 2 x86 build 27630350 loaded ctf_2fort. Private console status confirmed 0 of 24 slots. One quit released the lock and all loopback ports. UDP counts and client joins are unverified.']],
  ['tf2_64bit', [232250, 'tested', 'Team Fortress 2 x64 build 27630350 loaded ctf_2fort. Private console status confirmed 0 of 24 slots. One quit released the lock and all loopback ports. UDP counts and client joins are unverified.']],
  ['l4d2', [222860, 'tested', 'Left 4 Dead 2 build 26770943 loaded c1m1_hotel. The private Windows console confirmed 0 of 4 co-op slots. One quit released its lock and loopback ports. UDP queries and client joins remain unverified.']],
  ['ins', [237410, 'tested', 'Insurgency build 20000984 started on two loopback UDP ports and one loopback TCP listener with the game TCP port reserved. One quit released the process, lock and sockets. The live console confirmed market and an empty server. The UDP query did not answer. No client joined.']],
  ['nmrih', [317670, 'tested', 'Build 24996675 loaded nmo_broadway using matching signed Steam libraries. Console status confirmed 0 of 8 players and loopback only. One quit released all five sockets and the lock. Client joins and UDP player counts are unverified.']],
  ['risingworld', [339010, 'partial', 'Build 27483588 opened wildcard UDP sockets on the base port and a dynamic port despite loopback settings. One quit released the ports and lock. Use an isolated network. Player joins and recovery are unverified.']],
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
