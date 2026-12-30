'use strict';

// Steam installs all seven HLDS profiles under 90. Modern A2S_INFO can
// identify the individual game by its client AppID instead.
const clientIds = Object.freeze({ CS: 10, TFC: 20, DOD: 30, DMC: 40, HLOF: 50, RCC: 60, CSCZ: 80 });

const sourceIds = Object.freeze({
  GMOD:4000, CSS:240, DODS:300, HL2DM:320, TF2:440, TF2_64bit:440, L4D2:550,
  INS:222880, NMRIH:224260, NuclearDawn:17710, ZPS:17500,
});

function goldsrcCount(packet, game, slots, port) {
  if (game?.family !== 'goldsrc' || game.appId !== 90 || !Object.hasOwn(clientIds, game.code)) return null;
  return decode(packet, game, slots, port, clientIds[game.code], true);
}

function sourceCount(packet, game, slots, port) {
  if (game?.family !== 'source' || !Object.hasOwn(sourceIds, game.code)) return null;
  return decode(packet, game, slots, port, sourceIds[game.code], false);
}

// A known zero can authorize a scheduled restart. Only accept a complete
// single-datagram report consistent with this Windows loopback launch.
function decode(packet, game, slots, port, client, gold) {
  if (!Buffer.isBuffer(packet) || packet.length < 20 || packet.length > 4096 ||
      packet.readInt32LE(0) !== -1 || ![0x49, 0x6d].includes(packet[4]) ||
      (!gold && packet[4] !== 0x49) ||
      !Number.isInteger(slots) || slots < 1 || slots > game.maxSlots ||
      !Number.isInteger(port) || port < 1024 || port > 65534) return null;

  let pos = 5;
  function take(n) {
    if (n > packet.length - pos) throw Error('Incomplete report.');
    pos += n;
    return pos - n;
  }
  const byte = () => packet[take(1)];
  const short = () => packet.readUInt16LE(take(2));
  function flag() {
    const value = byte();
    if (value > 1) throw Error('Invalid report flag.');
    return value;
  }
  function field(optional = false) {
    const end = packet.indexOf(0, pos);
    if (end < 0 || end - pos > 512 || (!optional && end === pos)) throw Error('Invalid report field.');
    const value = packet.toString('latin1', pos, end);
    pos = end + 1;
    return value;
  }
  try {
    const legacy = packet[4] === 0x6d;
    if (legacy) {
      const address = field();
      if (address !== '127.0.0.1:' + port && address !== '0.0.0.0:' + port) return null;
    } else {
      const protocol = byte();
      if (gold ? protocol !== 48 : !protocol) return null;
    }
    field(); // Display name is configurable.
    if (field().toLowerCase() !== game.map || field().toLowerCase() !== game.gameDir) return null;
    field(); // Description
    // AppID is a 16-bit field. Use the complete app ID from the GameID
    // extension as an additional check whenever the server provides it.
    if (!legacy && ![client & 65535, game.appId & 65535].includes(short())) return null;
    const players = byte(), capacity = byte();
    if (capacity !== slots || players > capacity) return null;
    let bots;
    if (legacy) {
      if (![47, 48].includes(byte())) return null;
    } else bots = byte();
    if (byte() !== 0x64 || byte() !== 0x77 || flag() !== 1) return null; // dedicated, Windows, locked
    if (legacy) {
      if (flag()) {
        field(true); // Mod website
        field(true); // Download
        if (byte() !== 0) return null;
        take(8); // Version and size
        flag(); // Mod type
        flag(); // Own DLL
      }
      flag(); // VAC
      bots = byte();
    } else {
      flag(); // VAC
      field(); // Version
      const extra = pos < packet.length ? byte() : 0;
      if (extra & ~0xf1) return null;
      if ((extra & 0x80) && short() !== port) return null;
      if (extra & 0x10) take(8); // SteamID
      if (extra & 0x40) { short(); field(true); } // Spectator port and name
      if (extra & 0x20) field(true); // Keywords
      if (extra & 0x01) {
        const id = packet.readUIntLE(take(8), 3);
        if (id !== client && id !== game.appId) return null;
      }
    }
    return pos === packet.length && bots <= players ? players : null;
  } catch { return null; }
}

module.exports = { goldsrcCount, sourceCount, clientIds };
