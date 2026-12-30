'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { definitions, complete, launch, prepareGoldSrc } = require('../engine/source-games');
const catalogue = require('../engine/builtins.json');

// Explicit expectations independent of the module's list of required files.
const source = [
  ['GMOD', 4020, 'garrysmod', 'gm_construct', 'srcds_console_win64.exe', 'bin/win64'],
  ['CSS', 232330, 'cstrike', 'de_dust2'],
  ['DODS', 232290, 'dod', 'dod_anzio'],
  ['HL2DM', 232370, 'hl2mp', 'dm_lockdown'],
  ['TF2', 232250, 'tf', 'ctf_2fort'],
  ['TF2_64bit', 232250, 'tf', 'ctf_2fort', 'srcds_win64.exe', 'bin/x64'],
  ['L4D2', 222860, 'left4dead2', 'c1m1_hotel'],
  ['INS', 237410, 'insurgency', 'market'],
  ['NMRIH', 317670, 'nmrih', 'nmo_broadway'],
  ['NuclearDawn', 111710, 'nucleardawn', 'downtown', 'ndsrv.exe'],
  ['ZPS', 17505, 'zps', 'zps_cinema'],
];
const gold = [
  ['CS', 'cstrike', 'de_dust2', 'mp.dll'],
  ['CSCZ', 'czero', 'de_dust2_cz', 'mp.dll'],
  ['DOD', 'dod', 'dod_anzio', 'dod.dll'],
  ['DMC', 'dmc', 'dmc_dm2', 'dmc.dll'],
  ['HLOF', 'gearbox', 'op4_bootcamp', 'opfor.dll'],
  ['RCC', 'ricochet', 'rc_arena', 'mp.dll'],
  ['TFC', 'tfc', '2fort', 'tfc.dll'],
];
const byCode = code => definitions.find(d => d.code === code);
const password = 'Private_fixture.123-4';
const server = d => ({ game: d.id, port: 38151, slots: d.defaultSlots, name: 'Test server 3' });

// Header-shaped inert bytes without executable sections. Never run a game.
function binary(x64, dll, subsystem = 3) {
  const bytes = Buffer.alloc(512);
  bytes.write('MZ');
  bytes.writeUInt32LE(64, 60);
  bytes.write('PE', 64);
  bytes.writeUInt16LE(x64 ? 0x8664 : 0x14c, 68);
  bytes.writeUInt16LE(dll ? 0x2000 : 0, 86);
  bytes.writeUInt16LE(x64 ? 0x20b : 0x10b, 88);
  bytes.writeUInt16LE(subsystem, 156);
  return bytes;
}

function fixture(t, code) {
  const base = fs.realpathSync.native(__dirname);
  const root = fs.mkdtempSync(path.join(base, 'source-game-'));
  t.after(() => {
    assert.equal(path.dirname(root), base);
    assert.equal(fs.realpathSync.native(root), root);
    assert.match(path.basename(root), /^source-game-[a-z0-9]{6}$/i);
    fs.rmSync(root, { recursive: true, maxRetries: 3 });
  });
  const cwd = path.join(root, 'game');
  const data = path.join(root, 'data');
  fs.mkdirSync(data);
  const file = key => path.join(cwd, key);
  function write(key, bytes) {
    fs.mkdirSync(path.dirname(file(key)), { recursive: true });
    fs.writeFileSync(file(key), bytes);
  }
  const bsp = Buffer.alloc(2048);
  const hl = gold.find(g => g[0] === code);
  if (hl) {
    const [, dir, map, dll] = hl;
    write('hlds.exe', binary(false, false));
    for (const key of ['swds.dll', 'valve/dlls/hl.dll', dir + '/dlls/' + dll]) write(key, binary(false, true));
    write(dir + '/liblist.gam', 'fixture');
    bsp.writeUInt32LE(30);
    write(dir + '/maps/' + map + '.bsp', bsp);
  } else {
    const [, , dir, map, exe = 'srcds.exe', bin = 'bin'] = source.find(g => g[0] === code);
    write(exe, binary(bin !== 'bin', false));
    for (const key of [bin + '/engine.dll', bin + '/dedicated.dll', dir + '/' + bin + '/server.dll']) {
      write(key, binary(bin !== 'bin', true));
    }
    write(dir + '/gameinfo.txt', 'fixture');
    if (code === 'GMOD') write(dir + '/gamemodes/sandbox/gamemode/init.lua', '-- fixture');
    bsp.write('VBSP');
    write(dir + '/maps/' + map + '.bsp', bsp);
  }
  const def = byCode(code);
  return { cwd, data, def, file, write, options: { cwd, data, server: server(def), password } };
}

test('Nuclear Dawn rejects sparse depots, links and incompatible Windows engines', t => {
  const { cwd, def, file, write } = fixture(t, 'NuclearDawn');
  assert.equal(def.folderFallback, true);
  assert.deepEqual(definitions.filter(d => d.folderFallback).map(d => d.id), ['nucleardawn']);
  assert.equal(complete(cwd, def), true);
  write('bin/engine.dll', binary(true, true));
  assert.equal(complete(cwd, def), false);
  write('bin/engine.dll', binary(false, true));
  fs.linkSync(file('ndsrv.exe'), file('copy.bin'));
  assert.equal(complete(cwd, def), false);
  fs.unlinkSync(file('copy.bin'));
  for (const key of ['ndsrv.exe', ...def.required, 'nucleardawn/maps/downtown.bsp']) fs.unlinkSync(file(key));
  write('empty.txt', ' ');
  write('steamclient.dll', binary(false, true));
  assert.equal(complete(cwd, def), false);
  assert.throws(() => launch({ cwd, server: server(def), password }, def));
});

test('Desktop can import only a verified new stable Nuclear Dawn server without replacing SteamCMD', async t => {
  const { cwd, def, file, write } = fixture(t, 'NuclearDawn');
  const { createManager } = require('../engine/manager');
  const home = path.join(path.dirname(cwd), 'isolated');
  let picks = 0;
  const manager = await createManager({
    home, read: async () => null, write: async () => {}, timers: false, live: true,
    chooseFolder: async () => { ++picks; return { folder: cwd }; },
  });
  t.after(() => manager.close());
  const make = (game, port, branch = '') => manager.act({ action: 'create', game, name: 'QA ' + port,
    slots: 2, world: 'QA', port, branch }, 'Desktop');
  const load = (id, actor = 'Desktop') => manager.act({ action: 'importFolder', id }, actor);
  const { id } = await make(def.id, 35010);
  await assert.rejects(load(id, 'Discord'));
  await assert.rejects(load((await make(def.id, 35020, 'beta')).id));
  await assert.rejects(load((await make('zps', 35030)).id));
  assert.equal(picks, 0);
  const saved = path.join(home, 'instances', id, 'data', 'existing');
  fs.writeFileSync(saved, 'keep');
  await assert.rejects(load(id));
  assert.equal(fs.readFileSync(saved, 'utf8'), 'keep');
  fs.unlinkSync(saved);
  for (const key of ['NuclearDawn.exe', 'nd_launcher.exe', 'nucleardawn/bin/client.dll']) {
    write(key, binary(false, key.endsWith('.dll')));
    await assert.rejects(load(id), /dedicated Nuclear Dawn/);
    fs.unlinkSync(file(key));
  }
  const input = { profile: manager.fleet().games.find(g => g.id === def.id), folder: cwd,
    root: path.dirname(path.dirname(saved)), branch: '', validate: () => {
      fs.writeFileSync(saved, 'new');
      return true;
    } };
  await assert.rejects(require('../engine/folder-import').importFolder(input), /empty data/);
  assert.equal(fs.readFileSync(saved, 'utf8'), 'new');
  fs.unlinkSync(saved);
  await load(id);
  const profile = manager.fleet().games.find(g => g.id === def.id);
  assert.equal(profile.appId, 111710);
  assert.ok(!profile.manual);
  assert.equal(manager.fleet().servers.find(s => s.id === id).installed, true);
  assert.ok(complete(path.join(home, 'instances', id, 'game'), def));
  await assert.rejects(load(id));
  assert.equal(picks, 5);
});

test('the catalogue agrees on all 18 fixed profiles, including shared IDs and architecture', () => {
  assert.equal(definitions.length, 18);
  assert.equal(new Set(definitions.map(d => d.id)).size, 18);
  assert.ok(Object.isFrozen(definitions));
  assert.ok(!byCode('SDK2013'));
  for (const [code, id] of [...source, ...gold.map(([code]) => [code, 90])]) {
    const d = byCode(code);
    assert.equal(d.id, code.toLowerCase());
    assert.equal(d.appId, id);
    assert.equal(d.name, catalogue.find(x => x.code === code).name);
    assert.deepEqual(d.shutdown, { win32: 'conpty', linux: 'unsupported' });
    assert.equal(d.queryOffset, 0);
    assert.ok(d.defaultSlots <= d.maxSlots);
    assert.ok(Object.isFrozen(d) && Object.isFrozen(d.executable) && Object.isFrozen(d.required));
  }
});

for (const [code] of [...source, ...gold]) {
  test(code + ' requires its own runtime and map, builds a loopback command and requests a single console quit', t => {
    const { def, cwd, options, file } = fixture(t, code);
    const resolved = { ...def, shutdown: 'conpty' };
    assert.equal(complete(cwd, resolved), true);
    const before = fs.readdirSync(cwd, { recursive: true });
    const spec = launch(options, resolved);
    const value = key => spec.args[spec.args.indexOf(key) + 1];
    assert.equal(value('-game'), def.gameDir);
    assert.equal(value('+map'), def.map);
    assert.equal(value('+sv_lan'), '1');
    assert.ok(spec.args.indexOf('+sv_lan') < spec.args.indexOf('+map'));
    assert.ok(spec.args.includes('-console') && spec.args.includes('-nomaster'));
    assert.equal(value(def.appId === 90 ? '+ip' : '-ip'), '127.0.0.1');
    assert.equal(value(def.appId === 90 ? '+port' : '-port'), '38151');
    assert.equal(value('+hostname'), options.server.name);
    assert.equal(value('+sv_password'), password);
    assert.equal(spec.args.filter(x => x === password).length, 1);
    assert.deepEqual(spec.redact, [password]);
    assert.equal(spec.stopSignal, 'CONPTY_QUIT');
    assert.equal(spec.stopLine, 'quit');
    assert.deepEqual(spec.env, {});
    assert.ok(!spec.args.some(a => /rcon|steamaccount|^[-+]exec|p2p/i.test(a)));
    assert.deepEqual(fs.readdirSync(cwd, { recursive: true }), before);
    if (code === 'GMOD') {
      assert.equal(value('+gamemode'), 'sandbox');
      assert.equal(value('+hide_server'), '1');
      assert.ok(spec.args.includes('-noworkshop') && spec.args.includes('-noaddons'));
    }
    if(['INS','NMRIH','L4D2','TF2','TF2_64bit','ZPS'].includes(code)){
      assert.equal(value('+servercfgfile'),'node-gsc.cfg');
      assert.ok(spec.args.indexOf('+servercfgfile')<spec.args.indexOf('+map'));
    } else assert.ok(!spec.args.includes('+servercfgfile'));
    if (code === 'INS') assert.deepEqual(spec.args.slice(-3), ['+map', 'market', 'skirmish']);
    if (code === 'L4D2') {
      assert.equal(def.slotMode, 'display');
      assert.equal(value('+mp_gamemode'), 'coop');
      assert.equal(value('+sv_allow_lobby_connect_only'), '0');
      assert.ok(!spec.args.some(a => a.endsWith('maxplayers')));
    } else {
      const key = spec.args.find(a => a.endsWith('maxplayers'));
      assert.ok(key);
      assert.equal(value(key), String(def.defaultSlots));
    }
    for (const key of [def.executable.win32, ...def.required, def.gameDir + '/maps/' + def.map + '.bsp']) {
      const name = file(key);
      const bytes = fs.readFileSync(name);
      fs.unlinkSync(name);
      assert.equal(complete(cwd, def), false, key);
      assert.throws(() => launch(options, def), /Game files/);
      fs.writeFileSync(name, bytes);
    }
  });
}

test('converted templates supply Source and HLDS settings in the established managed command order', t => {
  const ports = require('../engine/game-ports');
  const render = t.mock.method(ports, 'plan');
  for (const [code] of [...source, ...gold]) {
    const {def, options} = fixture(t, code);
    const {server} = options;
    server.port = 41007;
    server.slots = 3;
    const count = render.mock.callCount();
    const spec = launch(options, def);
    const map = code === 'INS' ? ['market','skirmish'] : [def.map];
    if (code === 'NuclearDawn') assert.equal(render.mock.callCount(), count);
    else {
      assert.equal(render.mock.callCount(), count + 1);
      assert.deepEqual(render.mock.calls[count].arguments, [def.id, {
        ip:'127.0.0.1',port:41007,maxPlayers:3,map:code==='INS'?map:def.map,gslt:'',param:[],
      }]);
    }
    const argv = ['-game', def.gameDir, '-console'];
    if (def.appId===90) argv.push('-nomaster','+ip','127.0.0.1','+port','41007');
    else argv.push('-ip','127.0.0.1','-port','41007','-strictportbind','-nomaster');
    if (code==='GMOD') argv.push('-noaddons','-noworkshop','-noconclr');
    if (code==='NMRIH') argv.push('-nocrashdialog');
    if (code==='NuclearDawn') argv.push('-nohltv');
    if (code==='INS') argv.push('-nohltv','-steamport','41009','+ip','127.0.0.1','+clientport','41008');
    if (['INS','NMRIH','TF2','TF2_64bit','ZPS','L4D2'].includes(code)) argv.push('+servercfgfile','node-gsc.cfg');
    argv.push('+sv_lan','1');
    if (code==='GMOD') argv.push('+hide_server','1');
    argv.push('+sv_password',password,'+hostname',server.name);
    if (code==='L4D2') argv.push('+sv_allow_lobby_connect_only','0','+mp_gamemode','coop');
    else argv.push(def.appId===90 || ['GMOD','ZPS','NuclearDawn'].includes(code)?'+maxplayers':'-maxplayers','3');
    if (code==='GMOD') argv.push('+gamemode','sandbox');
    argv.push('+map',...map);
    assert.deepEqual(spec.args,argv,code);
  }
});

test('Insurgency reserves adjacent client and Steam ports, with SourceTV disabled and a fixed address', async t => {
  const {def, options} = fixture(t, 'INS');
  const {reservation} = require('../engine/plugin-games');
  const {profiles} = require('../engine/games');
  const {settings, createManager} = require('../engine/manager');
  const profile = profiles.find(p=>p.id==='ins');
  assert.deepEqual(reservation(profile,44060),[44060,44061,44062]);
  assert.equal(profile.transport,'both');
  const launchAt = port => launch({...options,server:{...options.server,port,ip:'0.0.0.0',clientport:42,steamport:43}},def);
  const {args}=launchAt(65533);
  const value=key=>args[args.indexOf(key)+1];
  assert.equal(value('-ip'),'127.0.0.1');
  assert.equal(value('+ip'),value('-ip'));
  assert.equal(value('-port'),'65533');
  assert.equal(value('+clientport'),'65534');
  assert.equal(value('-steamport'),'65535');
  assert.equal(args.filter(x=>x==='-nohltv').length,1);
  assert.equal(args.some(x=>['-usercon','+tv_port','-insecure','-nosteam','+sv_setsteamaccount'].includes(x)),false);
  assert.equal(value('+sv_lan'),'1');
  assert.deepEqual(args.slice(-3),['+map','market','skirmish']);
  assert.throws(()=>launchAt(65534),/valid game port/);
  const input={...options.server,world:'QA',port:44060};
  assert.throws(()=>settings({...input,port:65534}),/consecutive ports/);
  const manager=await createManager({home:path.dirname(options.cwd),read:()=>null,write:()=>{},timers:false});
  t.after(()=>manager.close());
  await manager.act({action:'create',...input});
  await assert.rejects(manager.act({action:'create',...input,name:'Collision',port:44062}),/overlaps/);
  await manager.act({action:'create',...input,name:'Adjacent',port:44063});
});

test('rejects a changed game, host, port, slot count, map or unreviewed template option', t => {
  const {def,options} = fixture(t,'INS');
  const ports = require('../engine/game-ports');
  const real = ports.plan;
  const plan = t.mock.method(ports,'plan');
  for (const [index,value] of [[2,'tf'],[4,'0.0.0.0'],[6,'27015'],[8,'64'],[10,'other'],[11,'different'],[12,'-usercon']]) {
    plan.mock.mockImplementationOnce((id,fields) => {
      const result = real(id,fields);
      result[index] = value;
      return result;
    });
    assert.throws(() => launch(options,def), /plugin/);
  }
});

test('games sharing a server runtime never authorize the wrong subgame, map format or architecture', t => {
  for (const [code] of gold) {
    const { cwd, def, write } = fixture(t, code);
    for (const [other] of gold) if (code !== other) assert.equal(complete(cwd, byCode(other)), false);
    write(def.gameDir + '/maps/' + def.map + '.bsp', Buffer.alloc(2048, 'VBSP'));
    assert.equal(complete(cwd, def), false);
  }
  const { cwd, def, write } = fixture(t, 'TF2_64bit');
  assert.equal(complete(cwd, byCode('TF2')), false);
  write(def.executable.win32, binary(false, false));
  assert.equal(complete(cwd, def), false);
  write(def.executable.win32, binary(true, true));
  assert.equal(complete(cwd, def), false);
  write(def.executable.win32, binary(true, false));
  write('tf/bin/x64/server.dll', binary(false, true));
  assert.equal(complete(cwd, def), false);
});

test('console ownership for the published Broadway map is restricted to the reviewed NMRIH image', () => {
  const {consoleProfile} = require('../engine/source-games');
  const original = consoleProfile('srcds.exe','nmo_broadway');
  assert.equal(original.code,'NMRIH');
  assert.equal(consoleProfile('srcds.exe','nmo_chinatown'),undefined);
  for(const exe of ['ndsrv.exe','srcds_win64.exe','hlds.exe','./srcds.exe']) {
    assert.equal(consoleProfile(exe,'nmo_broadway'),undefined);
  }
  assert.equal(consoleProfile('srcds.exe','nmo_broadway;quit'),undefined);
});

test('fresh HLDS roots receive the selected mod ID once and never the shared install ID', t => {
  for (const [code, id] of Object.entries({CS:10, TFC:20, DOD:30, DMC:40, HLOF:50, RCC:60, CSCZ:80})) {
    const {cwd,def,file,write}=fixture(t,code);
    const key='steam_appid.txt';
    assert.equal(fs.existsSync(file(key)),false);
    prepareGoldSrc(cwd,{...def,shutdown:'conpty',clientId:90});
    assert.equal(fs.readFileSync(file(key),'utf8'),String(id));
    write(key,id+'\r\n');
    const before=fs.statSync(file(key),{bigint:true}).mtimeNs;
    prepareGoldSrc(cwd,def);
    assert.equal(fs.statSync(file(key),{bigint:true}).mtimeNs,before);
    assert.equal(fs.readFileSync(file(key),'utf8'),id+'\r\n');
  }
});
test('HLDS never replaces a different or linked ID, or prepares the wrong game',t=>{
  const {cwd,def,file,write,data}=fixture(t,'CS');
  const key='steam_appid.txt';
  for (const value of ['','90','80','10\0','10\n1','10 '.repeat(1000)]) {
    write(key,value);
    assert.throws(()=>prepareGoldSrc(cwd,def),/Check HLDS/);
    assert.equal(fs.readFileSync(file(key),'utf8'),value);
  }
  write(key,'10');
  fs.linkSync(file(key),path.join(data,'external'));
  assert.throws(()=>prepareGoldSrc(cwd,def),/Check HLDS/);
  fs.unlinkSync(file(key));
  for(const other of [byCode('GMOD'),byCode('TFC'),{...def,gameDir:'valve'}]){
    assert.throws(()=>prepareGoldSrc(cwd,other),/Game files/);
    assert.equal(fs.existsSync(file(key)),false);
  }
});

test('the native Source consoles keep LAN hostnames across map load without writing passwords',t=>{
  const {prepareSource}=require('../engine/source-games');
  const custom=['INS','NMRIH','L4D2','TF2','TF2_64bit','ZPS'];
  const supported=['CSS','DODS','HL2DM','NuclearDawn',...custom].sort();
  assert.deepEqual(definitions.filter(g=>g.nativeSourceConsole).map(g=>g.code).sort(),supported);
  for(const code of supported){
    const {cwd,def,file,write}=fixture(t,code);
    const key=def.gameDir+'/cfg/'+(custom.includes(code)?'node-gsc.cfg':'server.cfg');
    if(custom.includes(code))write(def.gameDir+'/cfg/server.cfg','// Simulated vendor default');
    for(const bad of ['test;quit','test\nquit','"test"','-test','name ']){
      assert.throws(()=>prepareSource(cwd,def,bad));
    }
    assert.equal(fs.existsSync(file(key)),false);
    prepareSource(cwd,def,'Private Map');
    const contents=fs.readFileSync(file(key),'utf8');
    assert.equal(contents,'// Node GSC local server\r\nhostname "Private Map"\r\nsv_lan 1\r\n');
    assert.equal(contents.includes(password),false);
    prepareSource(cwd,def,'Private Map');
    write(key,'// Custom host\r\nsv_lan 0\r\n');
    assert.throws(()=>prepareSource(cwd,def,'Private Map'),/Check Source/);
    assert.equal(fs.readFileSync(file(key),'utf8'),'// Custom host\r\nsv_lan 0\r\n');
    if(custom.includes(code))assert.equal(fs.readFileSync(file(def.gameDir+'/cfg/server.cfg'),'utf8'),'// Simulated vendor default');
  }
  const {def,cwd}=fixture(t,'GMOD');
  assert.throws(()=>prepareSource(cwd,def,'Other'));
});

test('incomplete, redirected, linked and altered executable paths are refused', t => {
  const { cwd, def, file, write, data, options } = fixture(t, 'GMOD');
  const exe = def.executable.win32;
  write(exe, binary(true, false, 2));
  assert.equal(complete(cwd, def), false);
  write(exe, binary(true, false));
  fs.linkSync(file(exe), path.join(data, 'shared'));
  assert.equal(complete(cwd, def), false);
  fs.unlinkSync(path.join(data, 'shared'));
  assert.equal(complete(cwd, def), true);
  const alternate = { ...def, executable: { win32: '../other.exe' } };
  assert.equal(complete(cwd, alternate), false);
  assert.throws(() => launch(options, alternate));
  const maps = file('garrysmod/maps');
  const target = path.join(data, 'maps');
  fs.renameSync(maps, target);
  fs.symlinkSync(target, maps, process.platform === 'win32' ? 'junction' : 'dir');
  assert.equal(complete(cwd, def), false);
});

test('refuses console injection and never treats per-instance settings as commands or paths', t => {
  const { options, def } = fixture(t, 'CS');
  for (const fields of [{ name: 'test; quit' }, { name: 'bad\nexec' }, { name: 'x"c' }, { name: '+cmd' },
    { name: 'a +exec x' }, { name: password }, { slots: 0 }, { slots: 1.5 }, { slots: 33 },
    { port: '1111' }, { port: 1023 }, { port: 65535 }, { game: 'cscz' }]) {
    assert.throws(() => launch({ ...options, server: { ...options.server, ...fields } }, def));
  }
  for (const bad of ['', 'short', '+exec123', 'x'.repeat(65), password + '\n', password + ';quit', null]) {
    assert.throws(() => launch({ ...options, password: bad }, def), /credential/);
  }
  const extra = { map: '../foreign', world: 'override', args: ['+exec'], ip: '0.0.0.0', executable: 'other.exe' };
  assert.deepEqual(launch({ ...options, server: { ...options.server, ...extra } }, def), launch(options, def));
});
