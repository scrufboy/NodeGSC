'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const dgram = require('node:dgram');
const { profiles, queryPlayers } = require('../engine/games');

test('ZPS player count stays unknown without opening a query socket',async t=>{
  const udp=t.mock.method(require('node:dgram'),'createSocket',()=>{throw Error('Unexpected socket');});
  assert.equal(await queryPlayers({game:'zps',name:'Private',port:37654,slots:16}),null);
  assert.equal(udp.mock.callCount(),0);
});
const { goldsrcCount, sourceCount } = require('../engine/goldsrc-status');

const clients = { cs: 10, tfc: 20, dod: 30, dmc: 40, hlof: 50, rcc: 60, cscz: 80 };
const games = profiles.filter(p => p.family === 'goldsrc');
const dmc = games.find(p => p.id === 'dmc');
const port = 27126;
const bytes = (...parts) => Buffer.from(parts);
const u16 = n => bytes(n & 255, n >> 8);
const text = s => Buffer.from(s + '\0');
const header = bytes(255, 255, 255, 255);
const challenge = Buffer.concat([header, bytes(65, 1, 2, 3, 4)]);
const extras = Buffer.concat([bytes(0xf1), u16(port), Buffer.alloc(8), u16(port + 1),
  text('Observer'), text('trial'), bytes(40, 0, 0, 0, 0, 0, 0, 0)]);

function reply({ game = dmc, legacy = false, mod = 0, protocol = 48,
  players = 0, capacity = game.defaultSlots, bots = 0, map = game.map, folder = game.gameDir,
  app = clients[game.id], type = 100, system = 119, password = 1, vac = 0, modPadding = 0,
  address = '127.0.0.1:' + port, extra = Buffer.alloc(0) } = {}) {
  const parts = [header, legacy ? bytes(0x6d) : bytes(0x49, protocol)];
  if (legacy) parts.push(text(address));
  parts.push(text('Trial'), text(map), text(folder), text('Game'));
  if (!legacy) parts.push(u16(app));
  parts.push(bytes(players, capacity, legacy ? protocol : bots, type, system, password));
  if (legacy) {
    parts.push(bytes(mod));
    if (mod) parts.push(text(''), text(''), bytes(modPadding), Buffer.alloc(8), bytes(1, 1));
    parts.push(bytes(vac, bots));
  } else parts.push(bytes(vac), text('1.0'));
  return Buffer.concat([...parts, extra]);
}

const count = packet => goldsrcCount(packet, dmc, dmc.defaultSlots, port);

test('all seven GoldSrc profiles accept known zero and populated replies in both formats', () => {
  assert.deepEqual(games.map(p => p.id).sort(), Object.keys(clients).sort());
  for (const game of games) {
    for (const legacy of [true, false]) {
      const read = options => goldsrcCount(reply({ game, legacy, ...options }), game, game.defaultSlots, port);
      assert.equal(read({}), 0);
      assert.equal(read({ players: game.defaultSlots, bots: 1, vac: 1, mod: 1 }), game.defaultSlots);
      assert.equal(read({ app: 90, map: game.map.toUpperCase(), players: 2 }), 2);
    }
  }
  assert.equal(count(reply({ legacy: true, protocol: 47, mod: 1 })), 0);
  assert.equal(count(reply({ players: 4, extra: extras })), 4);
  assert.equal(count(reply({ extra: bytes(0) })), 0);
});

test('a different game, map, port, capacity or launch mode never authorizes an empty count', () => {
  for (const legacy of [true, false]) {
    for (const change of [{ map: 'other' }, { folder: 'cstrike' }, { protocol: 17 }, { capacity: 0 },
      { capacity: dmc.defaultSlots + 1 }, { type: 108 }, { system: 108 }, { password: 0 }, { password: 2 },
      { players: 255 }, { bots: 1 }, { vac: 2 }, { map: '' }, { folder: 'dmc ' }]) {
      assert.equal(count(reply({ legacy, ...change })), null);
    }
  }
  assert.equal(count(reply({ app: 10 })), null);
  assert.equal(count(reply({ legacy: true, address: '127.0.0.1:1234' })), null);
  assert.equal(count(reply({ extra: Buffer.concat([bytes(0x80), u16(port + 1)]) })), null);
  assert.equal(goldsrcCount(reply(), dmc, undefined, port), null);
  assert.equal(goldsrcCount(reply({ capacity: 32 }), dmc, 32, port), null);
  assert.equal(goldsrcCount(reply(), profiles.find(p => p.id === 'css'), 8, port), null);
});

test('every truncated mandatory field and incomplete declared extension returns unknown', () => {
  for (const packet of [reply(), reply({ legacy: true }), reply({ legacy: true, mod: 1 })]) {
    for (let n = 0; n < packet.length; n++) assert.equal(count(packet.subarray(0, n)), null);
  }
  for (let n = 1; n < extras.length; n++) assert.equal(count(reply({ extra: extras.subarray(0, n) })), null);
  const split = reply();
  split[0] = 254;
  const other = reply();
  other[4] = 0x44;
  for (const bad of [null, [], split, other, challenge, reply({ legacy: true, mod: 2 }),
    reply({ legacy: true, mod: 1, modPadding: 1 }), reply({ extra: bytes(2) }),
    reply({ extra: bytes(0, 0) }), reply({ legacy: true, extra: bytes(0) }),
    reply({ map: 'A'.repeat(513) }), Buffer.alloc(4097)]) assert.equal(count(bad), null);
});

test('Source replies must identify the expected Windows game, map, capacity, port and locked server', () => {
  const ids = {gmod:4000, css:240, dods:300, hl2dm:320, tf2:440, tf2_64bit:440, l4d2:550,
    ins:222880, nmrih:224260, nucleardawn:17710, zps:17500};
  const source=profiles.filter(p=>p.family==='source');
  assert.deepEqual(source.map(p=>p.id).sort(),Object.keys(ids).sort());
  for (const game of source) {
    const app=ids[game.id];
    const gameId=Buffer.alloc(8);
    gameId.writeUInt32LE(app);
    const extra=Buffer.concat([bytes(0x81),u16(port),gameId]);
    const read = opt => sourceCount(reply({game,app,protocol:17,extra,...opt}),game,game.defaultSlots,port);
    assert.equal(read({}),0,game.id);
    assert.equal(read({players:2}),2);
    for (const bad of [{app:0},{map:'other'},{folder:'other'},{capacity:1},{players:254},{bots:1},
      {password:0},{system:108},{type:112},{extra:extras},{legacy:true},{extra:extra.subarray(0,9)},
      {extra:Buffer.concat([bytes(0x80),u16(port+1)])}]) assert.equal(read(bad),null,game.id);
  }
});

test('manager uses both formats only for GoldSrc and retains a single challenge retry without network I/O', async t => {
  let queue, sent, closes;
  t.mock.method(dgram, 'createSocket', type => {
    assert.equal(type, 'udp4');
    const socket = new EventEmitter();
    socket.connect = (target, host, ready) => {
      assert.equal(target, port);
      assert.equal(host, '127.0.0.1');
      queueMicrotask(ready);
    };
    socket.send = packet => {
      sent.push(packet);
      const response = queue.shift();
      assert.ok(response);
      queueMicrotask(() => socket.emit('message', response));
    };
    socket.close = () => { closes++; };
    return socket;
  });
  async function check(game, responses, expected) {
    queue = responses.slice();
    sent = [];
    closes = 0;
    assert.equal(await queryPlayers({ game, port, slots: dmc.defaultSlots }), expected);
    assert.equal(closes, 1);
    assert.equal(sent.length, responses.length);
    if (responses.length === 2) assert.deepEqual(sent[1], Buffer.concat([sent[0], challenge.subarray(5)]));
  }
  await check('dmc', [challenge, reply({ legacy: true, mod: 1, players: 2 })], 2);
  await check('dmc', [reply({ extra: extras })], 0);
  await check('dmc', [reply({ map: 'other' })], null);
  await check('dmc', [challenge, challenge], null);
  await check('css', [reply({ legacy: true })], null);
  await check('css', [reply({ protocol: 17, players: 3 })], null);
  const css = profiles.find(p=>p.id==='css');
  await check('css', [challenge,reply({game:css,app:240,protocol:17,capacity:dmc.defaultSlots,players:3})], 3);
});
