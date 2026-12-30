'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { renderArgs } = require('./plugin-manifest');
const { definitions,complete } = require('./plugin-games');
const { plugins } = require('./game-ports.json');
const byCode = new Map(plugins.map(p => [p.code, p]));
const byProfile = new Map(plugins.filter(p => p.target).map(p => [p.target,p]));
if (byCode.size !== plugins.length) throw Error('Duplicate game plugin.');

// Pin observations to the exact manifest and Steam tool. New catalogue
// versions must earn new results. These are never derived from the input.
const observations = new Map([
  ["risingworld",["4bfe792626a4cdcfa6924817ab72fcf4a9b39212ac792ccdeb9b42243e656c16",339010,"Build 27483588 reached dedicated readiness and created a named world. UDP gameplay used loopback at base + 1. Steam initialization opened UDP sockets on all interfaces. One quit released the lock and listeners. All 15 world databases matched after restore. No client joined."]],
  ["bt",["ac17f40c35e556199ef5e3ef7280a60be322015c10720cd41a24ae0cd9db983c",1026340,"Build 27568457 started with a password, authentication required, listing off and UPnP off. UDP used all interfaces and TCP used loopback on the game port. One quit released the process and sockets. Campaign saves, client joins and the query port remain unverified."]],
  ["mcbe",["13c2f206b8e8385d0ea747ae328864212df9feba0a60524b777584837ab7e57f",null,"Bedrock 1.26.66.1 initialized a world, signed in to NetherNet, accepted a loopback TCP connection and saved on stop with exit code zero. UDP 7551 bound on all interfaces. Gameplay UDP, client joins and recovery remain unverified."]],
  ["avorion",["fc1116f0b3788ad8634c24843870a35c95b9307862a9ba39f76602a7d9309610",565060,"Build 27407071 connected to Steam and completed startup with listing disabled and four slots. UDP ports +2 and +3 used all interfaces. A repeat launch with the same galaxy ended with /stop, exit code zero and no held sockets. No client joined."]],
  ["nucleardawn",["7823eae174f01251be5e4b2e4185fdb403d2624758697e03ff0ee05236605eaa",111710,"The dedicated import loaded downtown with 0 of 16 players via console status. Disabling SourceTV removed UDP 27020. Game TCP and UDP and a dynamic TCP listener stayed on loopback. One quit freed all ports. SteamCMD alone was incomplete. No client joined."]],
  ["armareforger",["0c230af9edd24c768bd6d844f097659a94647f160677928dbfca50f0714c2f54",1874900,"Build 26634883 accepted the absolute configuration path, created the game and registered the server. Game and query sockets used loopback UDP. Ctrl+C released the lock and sockets with exit code zero. The engine logged resource warnings. Session recovery and client joins remain unverified."]],
  ["corekeeper",["19684a65ec51b4cc3feec52fe95e18ea92429f9b247a14e2c6a2d2fcc3db7a7e",1963720,"Build 27381648 reopened a verified test world in slot zero and wrote a fresh save. Direct UDP used loopback. Query and dynamic UDP used all interfaces. One managed stop exited with code zero and freed the lock and ports. The previous save matched its in-game backup. No client joined."]],
  ["onset",["7857ea8d5b9043ac8525d8a9a99bdd3280408e0c577da0d015afa20315111a57",1204170,"The server rejected localhost. With 127.0.0.1 and the shipped dotnet folder it reached listening state without startup errors. Game UDP, file TCP and a dynamic TCP socket used loopback. Query UDP used all interfaces. The managed quit hook exited with code zero and released the ports. Client joins, scripting and transfers were not tested."]],
  ["automobilista2",["6a32a99352640a7cd2696ae717901e1ad29503cc39fe0638d41dee974287d230",1338040,"Sports Play build 27532689 used only the loopback UDP game port. The restored settings matched the backup byte for byte. Both starts ended with Ctrl+C and exit code 0."]],
  ["cs",["3cdbabeef76ab594646a2f8ff65e1b48436c9c002e495558576d8296b7ea20cd",90,"de_dust2 loaded on loopback. The console reported 0 of 2 players. One quit released the game process, lock and ports."]],
  ["cscz",["a9a66895ca53df8d4d70028da4e645aded2d30db1b69a6d50d71d4efb5633a9a",90,"de_dust2_cz loaded on loopback. The private console reported 0 of 2 players. One quit released the process, lock and port. The UDP query did not return a player count."]],
  ["dmc",["25e27ac0047af0050a705bc4257d62f09da12ec3bad02b334c18e7ce3d36967e",90,"A fresh SteamCMD download of build 15961496 loaded dmc_dm2 on loopback. The console reported 0 of 2 players and one normal quit released the server. The UDP query did not respond."]],
  ["dod",["ed90b241e5dfdb8f32c764a5e8fa5fceb501eb6cdb6500f6ef546fcd4ea7f4fe",90,"dod_anzio loaded on loopback. The private console reported 0 of 2 players. One quit released the process, lock and port. The UDP query did not return a player count."]],
  ["gmod",["dc92f7da9cfaa73a431a7d37a7c260445675061e50c708beeba93ebf8880a1ec",4020,"Build 27128718 loaded gm_construct with 0 of 2 players. Five TCP and UDP sockets stayed on loopback. One normal quit released the server."]],
  ["hivepzbeta",["46b541a96a7c30079df3e3a17e8f6c9707a81283a45984a3bafb14cce4001811",380870,"Both plugins resolved to the same Build 42.23.0 server. It saved, quit, restored 78 files, relaunched on loopback and saved and quit again. Steam hosting was disabled."]],
  ["hl2dm",["2fabb83f37e7f4e281d17600adfb27af21355c82ff2ac2a5216f71e16d64b430",232370,"Build 27426654 loaded dm_lockdown with 0 of 2 players. Five TCP and UDP sockets stayed on loopback. One normal quit released the server."]],
  ["hlof",["8f4e16308936cdc89c5cbd4ddec07ca197ff29be194844971152ce52db4d838e",90,"op4_bootcamp loaded on loopback. The private console reported 0 of 2 players. One quit released the process, lock and port. The UDP query did not return a player count."]],
  ["ins",["87aa175ea0779b182a09abbcdaf91551f41bb533a09c93337e5f4c7ce07a1603",237410,"Insurgency build 20000984 confirmed market.bsp via host_map and 0 of 16 humans via the private console. Two UDP sockets and one TCP listener stayed on loopback. A normal quit released the lock, sockets and TCP reservation. The UDP query did not answer. No client joined."]],
  ["l4d2",["571df758f6a4512eafba05c0fa45631f1724b137b97dcebfc996bcea01051fbb",222860,"Build 26770943 loaded c1m1_hotel on loopback. Console and manager agreed on 0 of 4 players. One quit released all ports and the lock."]],
  ["nmrih",["b692706023866f39eb0a87d8c8d6fc7261c8b20690d4503dcda6e2d890446dae",317670,"Broadway loaded with the matched Valve runtime. Console reported 0 of 8 players. All five sockets stayed on loopback and one quit released them."]],
  ["projectzomboid",["fa732c45960775ce22d275ed0a73337ca0edc609c44a493c09a9da99bdbd4da1",380870,"Both plugins resolved to the same Build 42.23.0 server. It saved, quit, restored 78 files, relaunched on loopback and saved and quit again. Steam hosting was disabled."]],
  ["rcc",["443d42afce9be0f71f32accce7eb93452b961634013bbd33ef69deafe5625718",90,"rc_arena loaded on loopback. The private console reported 0 of 2 players. One quit released the process, lock and port. The UDP query did not return a player count."]],
  ["terraria",["8bb376cb236a70fd39cfb0abd8a9eff57f1197ded26a3dd8db97bbc2f9009db2",null,"Windows 1.4.6.2 loaded a restored world with -nogns. Ten follow-up checks found only one TCP listener on loopback. One exit saved the world and released the process, port and lock."]],
  ["tf2",["7f320ffc3b3231ac66438d4e03da21cdfc6a5113231373e18a60dc2316baf730",232250,"The 32-bit server loaded ctf_2fort with 0 of 24 players on build 27630350. Only loopback sockets opened and one quit stopped the server cleanly."]],
  ["tf2_64bit",["fa21a8eabd3612af2236786a2731913d65b46648a47a6c3b5912eb72b875d578",232250,"The first quit timed out and a separate normal stop recovered the server. On repeat, build 27630350 loaded ctf_2fort on loopback at 0 of 24 players. A single quit released all sockets and the lock in 7.6 seconds."]],
  ["tfc",["32cb91e614da465a91c4e647b017371841db6f1ce70856aaca67f3b79d75b115",90,"2fort loaded on loopback. The console reported 0 of 2 players. One quit released the game process, lock and ports."]],
  ["vts",["a672e2b8fa00a1371f0ac1f19efc37a639a323a5826b4781b8df0da21bc62cae",null,"Vintage Story 1.22.8 loaded the restored test world and announced readiness. TCP and UDP listeners were loopback only. The database changed, settings stayed intact and /stop exited cleanly."]],
  ["zps",["edcf05dc1bc7bb64c7e72fe4649f75d72504ced605de5bc6b9b71147d8d94f77",17505,"Build 26335118 started on four loopback sockets and stopped with one normal quit. The trial requested zps_cinema with active polling disabled. The loaded map and player count were not independently confirmed."]],
]);
function launchEvidence(p) {
  const entry = observations.get(p.code);
  return entry && entry[0]===p.origin && entry[1]===p.steam ? entry[2] : null;
}

function plan(code, fields = {}) {
  const p = byCode.get(code);
  if (!p) throw Error('Unknown game plugin.');
  const values = {port:p.port, queryPort:p.query, maxPlayers:p.slots, map:p.map, appId:p.steam,
    name:'Local server', serverFiles:'game', dataDir:'data', ip:'127.0.0.1', param:[], ...fields};
  return renderArgs({run:{args:p.recipe}}, values);
}

// Each plugin resolves to one reviewed built-in edition, or to file checks
// and launch previews only. Never select an executable from renderer input.
function catalogue(bundled) {
  return plugins.map(p => {
    const base = bundled.find(b => b.code === p.target && b.appId === p.steam);
    if (p.target && !base?.adapter) throw Error('Profile mismatch for ' + p.code);
    const attended = definitions.find(d=>d.pluginCode===p.code);
    const issues = [];
    if (p.code==='hivepzbeta') issues.push('Uses the managed Build 42 runtime. Select the appropriate Steam branch when creating the server.');
    if (p.needsWork) issues.push('Upstream flagged this plugin for review.');
    if (p.platform !== 'win32') issues.push('Linux host only. Use the Pavlov runner from the source package. Reserve the game port and its offset of 400.');
    if (!p.executable) issues.push('The original executable was a placeholder.');
    if (p.hook) issues.push('Prepare the files locally. Third-party installation scripts are disabled.');
    if (p.sourceSteam && p.sourceSteam !== p.steam) issues.push('Using the local profile instead of the published app ID ' + p.sourceSteam + '.');
    if (!p.recipe.length) issues.push('No command-line template supplied. Check the server configuration.');
    if (!base && !attended && p.platform==='win32') issues.push('No managed launch yet. Verify files and review the launch plan.');
    return {
      id:'port-'+p.code, source:'port', code:p.code, name:p.name, appId:p.steam,
      adapter:base?.adapter ?? attended?.id ?? null, executableHint:p.executable, steamLookup:!!p.steam,
      defaultPort:p.port, queryPort:p.query, defaultSlots:p.slots, version:p.version,
      author:p.author, install:p.install==='steam'?'SteamCMD':'Prepared folder', issues,
      migration:base?'Managed profile':attended?'Attended Windows server':'File checks and preview', variants:[...p.variants],
      launchEvidence:launchEvidence(p), preview:plan(p.code), configs:[...p.configs], stop:p.stop || 'Check server instructions',
    };
  }).sort((a,b) => a.name.localeCompare(b.name));
}

function branchEntry(code, appId) {
  const p = byCode.get(code);
  if (!p || !Number.isSafeInteger(appId) || appId < 1 || appId !== p.steam) return null;
  return { code, appId };
}

// The chooser supplies the directory. No writes, file execution or reading
// configuration contents. Refuse path redirects at every component.
function inspect(folder, code) {
  const p = byCode.get(code);
  const failed = detail => ({ready:false,detail});
  if (!p?.executable) return failed('No server executable specified.');
  try {
    if (code==='pavlov') {
      const {ports}=require('./pavlov').check(folder);
      return {ready:true,detail:'Found the Linux server and launcher. UDP ports '+ports.join(' and ')+'.'};
    }
    if (!path.isAbsolute(folder) || folder.startsWith('\\\\') || path.resolve(folder)!==folder ||
        path.relative(folder,fs.realpathSync.native(folder)) || !fs.lstatSync(folder).isDirectory()) return failed('Choose a local folder without links.');
    function regular(file) {
      const parts = file.split('/');
      let current = folder;
      for (const part of parts) {
        if (!/^[a-z0-9_][a-z0-9_ .-]*$/i.test(part) || /[. ]$/.test(part)) return false;
        current = path.join(current,part);
        const stat = fs.lstatSync(current,{throwIfNoEntry:false});
        if (!stat || stat.isSymbolicLink()) return false;
        if (current === path.join(folder,...parts)) return stat.isFile() && stat.nlink === 1 && stat.size > 0;
        if (!stat.isDirectory()) return false;
      }
      return false;
    }
    if (!regular(p.executable)) return failed('Missing, empty or linked file · ' + p.executable);
    const missing = p.configs.filter(f => !regular(f));
    const note = missing.length ? ' Config files absent or linked · ' + missing.join(', ') : '';
    const attended=definitions.find(d=>d.pluginCode===p.code);
    if (attended && !complete(folder,attended)) return failed('Check the Windows executable, runtime and game requirements.'+note);
    if (p.target) {
      const {profiles}=require('./games');
      // Resolve the same bundled edition as the catalogue. The four data-
      // backed mappings have no runtime code, and both Zomboid editions
      // intentionally use the same JVM. Unknown identities fail closed.
      const base=require('./builtins.json').find(b=>b.code===p.target && b.appId===p.steam);
      const id=base && require('./profile-audit').auditProfile(base,{games:profiles}).adapter;
      const game=profiles.find(g=>g.id===id && g.appId===p.steam);
      const invalid=()=>failed('Found the executable. Required game files are missing or incompatible.'+note);
      if (!game || game.executable.win32.toLowerCase()!==p.executable.toLowerCase()) return invalid();
      if (game.code) {
        if (!require('./adapters').complete(folder,game)) return invalid();
      } else {
        // Check the stock Windows runtime without loading it or inspecting
        // user settings. These adapters keep saves outside the game folder.
        const required={
          valheim:['UnityPlayer.dll','valheim_server_Data/Managed/Assembly-CSharp.dll',
            'valheim_server_Data/Plugins/x86_64/steam_api64.dll'],
          unturned:['UnityPlayer.dll','Unturned_Data/Managed/Assembly-CSharp.dll',
            'Bundles/core.masterbundle','Maps/PEI/Level.dat'],
          zomboid:['jre64/bin/server/jvm.dll','java/projectzomboid.jar','natives/ZNetJNI64.dll'],
        }[game.id];
        if (!required || !required.every(regular)) return invalid();
        if (game.id==='zomboid') {
          // Build 42 ships item definitions under media/scripts/generated.
          // Do not follow reparse points when checking nested directories.
          const dir='media/scripts/generated';
          let current=folder;
          for (const part of dir.split('/')) {
            current=path.join(current,part);
            if (!fs.lstatSync(current,{throwIfNoEntry:false})?.isDirectory()) return invalid();
          }
          if (!fs.readdirSync(current).some(name=>/\.txt$/i.test(name) && regular(dir+'/'+name))) return invalid();
        }
        const fd=fs.openSync(path.join(folder,p.executable),'r');
        try {
          const head=Buffer.alloc(64);
          if (fs.readSync(fd,head,0,64,0)!==64 || head.readUInt16LE(0)!==0x5a4d) return invalid();
          const offset=head.readUInt32LE(60);
          if (offset<64 || fs.readSync(fd,head,0,64,offset)!==64 || head.readUInt32LE(0)!==0x4550 ||
              head.readUInt16LE(4)!==0x8664 || (head.readUInt16LE(22)&0x2002)!==2 ||
              head.readUInt16LE(24)!==0x20b) return invalid();
        } finally {fs.closeSync(fd);}
      }
    }
    return {ready:true, detail:'Found '+p.executable+'. No process was started.'+note};
  } catch { return failed('Cannot verify that folder. Check local access and file types.'); }
}

function forProfile(code) { return byProfile.get(code)?.code ?? null; }
module.exports = { plan, catalogue, branchEntry, inspect, forProfile };
