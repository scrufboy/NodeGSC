'use strict';

// Only a verified local launch may receive a tested badge. Never read these
// results from imported plugin data or a server's stored configuration.
const windows = new Map([
  ['vts', [null, 'tested', 'Vintage Story 1.22.8 passed loopback TCP and UDP startup, save, quit, full restore and relaunch. No client joined.']],
  ['valheim', [896660, 'tested', 'The Steam adapter passed start, stop, save, restore and relaunch tests on the development PC. Multiplayer remains untested.']],
  ['valheim-crossplay', [896660, 'tested', 'PlayFab registered an unlisted lobby on Windows. Wait for Join details to get the active code. Client joins remain untested.']],
  ['unturned', [1110390, 'tested', 'PEI loaded on Windows. The local player query, clean Shutdown, backup and restore passed. LAN multiplayer joins remain untested.']],
  ['gmod', [4020, 'tested', 'Garry’s Mod passed Windows startup, private console status, clean shutdown, full restore and relaunch. UDP queries and multiplayer joins remain unverified.']],
  ['dmc', [90, 'tested', 'Deathmatch Classic loaded dmc_dm2 on loopback and exited cleanly from its own Windows console. Player queries and multiplayer joins remain unverified.']],
  ['zomboid', [380870, 'tested', 'Local only · this PC passed two Build 42.23.0 launches, saves, clean stops and a 78-file recovery. Both entries use this adapter. Steam hosting and client joins are untested.']],
  ['terraria', [null, 'partial', 'The Windows server generated two worlds, shut down and passed offline restore. It opened wildcard sockets. Check the firewall before launching.']],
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
