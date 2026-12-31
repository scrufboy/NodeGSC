'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const dgram = require('node:dgram');
const { once } = require('node:events');
const { buildLaunch, profiles, checkPorts, queryPlayers } = require('../engine/games');

const valheim = { game: 'valheim', name: 'Test realm', world: 'Field_1', port: 2456, slots: 10 };
const crossplay = { ...valheim, game: 'valheim-crossplay' };
const zomboid = { ...valheim, game: 'zomboid', port: 16261, slots: 32 };
const credential = 'test-only-value';
const unturned = { ...valheim, game: 'unturned', port: 27015, slots: 8 };

function fixture(t) {
  const parent = fs.realpathSync.native(os.tmpdir());
  const root = fs.mkdtempSync(path.join(parent, 'lwc-games-'));
  t.after(() => {
    const target = fs.realpathSync.native(root);
    if (target !== root || path.dirname(target) !== parent || !path.basename(target).startsWith('lwc-games-')) {
      throw new Error('Unexpected test directory.');
    }
    fs.rmSync(target, { recursive: true });
  });
  fs.mkdirSync(path.join(root, 'data'));
  for (const name of [...profiles.map(p => p.executable[process.platform]), 'java/projectzomboid.jar']) {
    const file = path.join(root, 'game', name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '', { mode: 0o700 });
  }
  return root;
}

test('Unturned opens a LAN PEI instance with an isolated server ID and safe stop command', async t => {
  const root = fixture(t);
  if (process.platform === 'win32' && !require('../engine/terminal').enabled()) {
    assert.equal(profiles.find(p => p.id === 'unturned').shutdown, 'manual');
    await assert.rejects(buildLaunch(root, unturned, credential), /private console/);
    return;
  }
  const spec = await buildLaunch(root, unturned, credential);
  assert.equal(spec.stopSignal, process.platform === 'win32' ? 'CONPTY_SHUTDOWN' : undefined);
  assert.equal(spec.stopLine, 'Shutdown');
  assert.equal(spec.lockRoot, root);
  assert.equal(spec.cwd, path.join(root, 'game'));
  assert.deepEqual(spec.redact, [credential]);
  assert.deepEqual(spec.args.slice(-11), [
    '-Port', '27015', '-MaxPlayers', '8', '-Map', 'PEI',
    '-Name', unturned.name, '-Password', credential, '+LanServer/Field_1',
  ]);
  assert.ok(!spec.args.some(arg => arg.includes('InternetServer')));
  assert.ok(spec.args.includes('-OfflineOnly'));
  assert.deepEqual(fs.readdirSync(path.join(root, 'game', 'Servers')), []);
  await assert.rejects(buildLaunch(root, { ...unturned, slots: 25 }, credential), /24/);
  await assert.rejects(buildLaunch(root, { ...unturned, world: '../other' }, credential), /world/);
  const settings = path.join(root, 'game', 'Servers', unturned.world, 'Server');
  fs.mkdirSync(settings, { recursive: true });
  const commands = path.join(settings, 'Commands.dat');
  fs.writeFileSync(commands, '// template only\n');
  await buildLaunch(root, unturned, credential);
  fs.writeFileSync(commands, 'Port 26000\n');
  await assert.rejects(buildLaunch(root, unturned, credential), /Commands.dat/);
  assert.equal(fs.readFileSync(commands, 'utf8'), 'Port 26000\n');
  fs.linkSync(commands, path.join(root, 'data', 'link'));
  await assert.rejects(buildLaunch(root, unturned, credential), /linked/i);
});

test('Valheim uses a private save directory, fixed arguments and a platform-safe shutdown policy', async t => {
  const root = fixture(t);
  const spec = await buildLaunch(root, valheim, credential);
  assert.equal(spec.cwd, path.join(root, 'game'));
  assert.equal(spec.lockRoot, root);
  assert.equal(spec.env.SteamAppId, '892970');
  assert.equal(spec.args[spec.args.indexOf('-savedir') + 1], path.join(root, 'data'));
  assert.equal(spec.args[spec.args.indexOf('-public') + 1], '0');
  assert.ok(!spec.args.includes(String(valheim.slots)));
  assert.deepEqual(spec.redact, [credential]);
  const policy = profiles.find(p => p.id === 'valheim').shutdown;
  const optedIn = require('../engine/terminal').enabled();
  assert.equal(policy, process.platform === 'win32' ? optedIn ? 'conpty' : 'manual' : 'sigint');
  assert.equal(spec.stopSignal, process.platform === 'linux' ? 'SIGINT' : optedIn ? 'CTRL_C_EVENT' : undefined);
  assert.equal(spec.stopLine, undefined);
});

test('Valheim Crossplay requires the reviewed relay profile and private shutdown support', async t => {
  const root = fixture(t);
  const def = profiles.find(p => p.id === crossplay.game);
  assert.equal(def.appId, 896660);
  assert.equal(def.crossplay, true);
  assert.equal(def.maxSlots, 10);
  const steam = await buildLaunch(root, { ...valheim, crossplay: true }, credential);
  assert.ok(!steam.args.includes('-crossplay'));
  await assert.rejects(buildLaunch(root, { ...crossplay, slots: 11 }, credential), /limit of 10/);
  if (process.platform === 'win32' && !require('../engine/terminal').enabled()) {
    assert.equal(def.shutdown, 'manual');
    await assert.rejects(buildLaunch(root, crossplay, credential), /private console/);
    return;
  }
  const data = path.join(root, 'game', 'valheim_server_Data');
  const dlls = ['Managed/PlayFab.dll', 'Managed/PlayFabParty.dll'];
  if (process.platform === 'win32') dlls.push('Plugins/x86_64/Party.dll');
  for (const relative of dlls) {
    const file = path.join(data, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    await assert.rejects(buildLaunch(root, crossplay, credential), /Game files missing/);
    fs.writeFileSync(file, 'test-binary');
  }
  const launch = await buildLaunch(root, { ...crossplay, crossplay: false }, credential);
  assert.equal(launch.stopSignal, process.platform === 'win32' ? 'CTRL_C_EVENT' : 'SIGINT');
  assert.deepEqual(launch.args, [...steam.args, '-crossplay']);
  assert.equal(launch.args[launch.args.indexOf('-public') + 1], '0');
  assert.equal(launch.args[launch.args.indexOf('-savedir') + 1], path.join(root, 'data'));
  assert.deepEqual(launch.redact, [credential]);
  assert.equal(launch.lockRoot, root);
  assert.equal(launch.file, steam.file);
});

test('Project Zomboid uses foreground JVM, seeds a closed world and never replaces existing settings', async t => {
  const root = fixture(t);
  const spec = await buildLaunch(root, zomboid, credential);
  assert.equal(spec.stopLine, 'quit');
  assert.ok(spec.args.includes('zombie.network.GameServer'));
  assert.ok(spec.args.includes('-cachedir=' + path.join(root, 'data')));
  assert.equal(spec.args[spec.args.indexOf('-udpport') + 1], '16262');
  const file = path.join(root, 'data', 'Server', 'Field_1.ini');
  const text = fs.readFileSync(file, 'utf8');
  for (const key of ['Public=false', 'Open=false', 'UPnP=false', 'MaxPlayers=32']) assert.ok(text.includes(key));
  assert.ok(!text.includes(credential));
  fs.appendFileSync(file, 'CustomSetting=keep\r\n');
  const before = fs.readFileSync(file, 'utf8');
  await buildLaunch(root, zomboid, credential);
  await assert.rejects(buildLaunch(root, { ...zomboid, slots: 8 }, credential), /MaxPlayers/);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
});

test('rejects unsafe settings, executable substitutions, links and unresolved ownership', async t => {
  const root = fixture(t);
  for (const change of [
    { game: 'custom' }, { game: '__proto__' }, { port: 65535 }, { port: 6553.5 },
    { world: '../live' }, { world: 'con' }, { world: 'world:stream' }, { name: '-flag' },
    { name: 'world\nargument' }, { slots: 0 }, { name: 'Game ' + credential },
  ]) await assert.rejects(buildLaunch(root, { ...valheim, ...change }, credential));
  for (const bad of [null, '', 'short', '-password', 'new\nargument']) {
    await assert.rejects(buildLaunch(root, valheim, bad));
  }
  const file = (await buildLaunch(root, valheim, credential)).file;
  fs.linkSync(file, path.join(root, 'data', 'bad-link'));
  await assert.rejects(buildLaunch(root, valheim, credential), /linked/i);
  await assert.rejects(buildLaunch(root, zomboid, credential), /linked/i);
  fs.writeFileSync(path.join(root, '.lwc-process.lock'), 'synthetic');
  await assert.rejects(buildLaunch(root, valheim, credential), /process lock/i);
});

async function udp(t, address = '127.0.0.1') {
  const socket = dgram.createSocket('udp4');
  socket.bind(0, address);
  await once(socket, 'listening');
  t.after(() => socket.close());
  return socket;
}

test('UDP preflight rejects either occupied port and invalid profile settings', async t => {
  const socket = await udp(t);
  const port = socket.address().port;
  await assert.rejects(checkPorts({ ...valheim, port: port - 1 }), /UDP port/);
  if (port < 65535) await assert.rejects(checkPorts({ ...valheim, port }), /UDP port/);
  await assert.rejects(checkPorts({ ...valheim, port: 65535 }), /port/);
  const wildcard = await udp(t, '0.0.0.0');
  await assert.rejects(checkPorts({ ...valheim, port: wildcard.address().port - 1 }), /UDP port/);
});

test('UDP preflight releases both free ports for the server', async () => {
  // An ephemeral socket only proves its own port is free. The adjacent
  // port can be occupied or reserved by Windows.
  for (let attempt = 0; attempt < 24; attempt++) {
    const socket = dgram.createSocket('udp4');
    socket.bind(0, '127.0.0.1');
    await once(socket, 'listening');
    const port = socket.address().port;
    await new Promise(resolve => socket.close(resolve));
    const server = { ...valheim, port: port - 1 };
    try {
      await checkPorts(server);
    } catch (error) {
      if (!/^UDP port d+ is unavailable.$/.test(error.message)) throw error;
      continue;
    }
    await checkPorts(server);
    return;
  }
  assert.fail('Could not find two consecutive free UDP ports.');
});

test('bounded local Steam query handles challenge and separates player counts from slot limits', async t => {
  const socket = await udp(t);
  let messages = 0;
  const info = Buffer.from('\xff\xff\xff\xffTSource Engine Query\0', 'latin1');
  const challenge = Buffer.from([1, 2, 3, 4]);
  socket.on('message', (packet, peer) => {
    messages++;
    const reply = bytes => socket.send(bytes, peer.port, peer.address);
    if (messages === 1) {
      assert.deepEqual(packet, info);
      return reply(Buffer.concat([Buffer.from([255, 255, 255, 255, 65]), challenge]));
    }
    assert.deepEqual(packet, Buffer.concat([info, challenge]));
    reply(Buffer.concat([
      Buffer.from([255, 255, 255, 255, 73, 17]),
      Buffer.from('Test\0World\0Game\0Valheim\0'),
      Buffer.from([0, 0, 4, 10, 0, 100, 119, 1, 0, 49, 0]),
    ]));
  });
  assert.equal(await queryPlayers({ ...valheim, port: socket.address().port - 1 }), 4);
  assert.equal(messages, 2);
});

test('truncated reports, unknown games and timeouts are unknown player counts', async t => {
  const socket = await udp(t);
  socket.once('message', (_, peer) => {
    socket.send(Buffer.from([255, 255, 255, 255, 73]), peer.port, peer.address);
  });
  const server = { ...valheim, port: socket.address().port - 1 };
  assert.equal(await queryPlayers(server), null);
  assert.equal(await queryPlayers(server), null);
  assert.equal(await queryPlayers({ ...server, game: 'unknown' }), null);
});
