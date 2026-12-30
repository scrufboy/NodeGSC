'use strict';

// Advisory only. No source evaluation, executable selection, network probes or
// changes to the fleet. A profile match references a separate reviewed adapter.
const definitions = require('./games.json');
const keys = new Map([
  ['valheim', 'valheim'],
  ['valheimcrossplay', 'valheim-crossplay'],
  ['projectzomboid42', 'zomboid'],
  ['projectzomboid', 'zomboid'],
  ['unt', 'unturned'],
]);
const validPort = n => Number.isInteger(n) && n > 0 && n <= 65535;
const validId = n => Number.isInteger(n) && n > 0 && n <= 4294967295;
const lower = value => typeof value === 'string' ? value.toLowerCase() : '';
const list = value => Array.isArray(value) ? value : [];

function match(p, runtimes) {
  // Do not normalize away punctuation or conflate crossplay with Steam.
  const key = lower(p.code);
  const extra = p.source==='builtin'||p.source==='bundled'
    ? list(runtimes).find(game=>game.code===p.code && game.id===key && game.appId===p.appId)
    : null;
  if(extra)return extra;
  const def = definitions.find(game => game.id === keys.get(key));
  if (!def || p.appId !== def.appId || p.steamAnonymous === false) return null;
  if (def.id === 'unturned' && p.source !== 'builtin') return null;
  if (p.source === 'plugin') {
    if (p.nativeAdapter !== true || key === 'projectzomboid' ||
        lower(p.executableHint) !== lower(def.executable.win32)) return null;
  } else if (p.source !== 'bundled' && p.source !== 'builtin') return null;
  return def;
}

function portPlan(p, def, servers, runtimes) {
  // Match the manager's reservation policy, including inactive and archived
  // records. Only mapped adapters are known to reserve a consecutive pair.
  const used = new Set();
  for (const s of list(servers)) {
    if (!validPort(s?.port)) continue;
    const size=list(runtimes).find(item=>item.id===s.game)?.portSpan||2;
    for(let i=0;i<size;i++)used.add(s.port+i);
  }
  const base = def?.defaultPort ?? p.defaultPort;
  const range=port=>Array.from({length:def?.portSpan||2},(_,i)=>port+i);
  const ports = new Set(def ? range(base) : [base, p.queryPort].filter(validPort));
  const conflicts = [...ports].filter(n => used.has(n));
  let suggestedPort = null;
  if (def) {
    for (let port = base; port+(def.portSpan||2)<=65536; port += 2) {
      if (range(port).every(n=>!used.has(n))) {
        suggestedPort = port;
        break;
      }
    }
  }
  return { ports: [...ports], conflicts, suggestedPort };
}

function auditProfile(profile, fleet = {}, peers = []) {
  const p = profile || {};
  const def = match(p,fleet.games);
  const adapter = def?.id ?? null;
  const checks = [];
  const add = (level, label, detail) => checks.push({ level, label, detail });
  const runtime = list(fleet.games).find(g => g?.id === adapter);
  const { ports, conflicts, suggestedPort } = portPlan(p, def, fleet.servers, fleet.games);
  const shared = validId(p.appId) && list(peers).some(other =>
    other && other !== p && other.appId === p.appId && lower(other.code) !== lower(p.code));
  let nextStep;

  if (def) {
    add('ok', 'Adapter', def.name + ' has a separate Node implementation.');
    nextStep = 'Configure an isolated instance and verify the game saves before use.';
    if (adapter === 'valheim-crossplay') {
      nextStep = 'Wait for an active PlayFab session before using Join details.';
      add('info', 'PlayFab', 'Use the current join code. Loopback and LAN addresses cannot be used to join this relay.');
    }
    if (adapter === 'unturned') {
      add('review', 'LAN preview', 'PEI only. Confirm a clean Shutdown and restore a test save before inviting players.');
      add('info', 'Network', 'The base UDP port is for queries. Game traffic uses the next port.');
    }
  } else if (keys.has(lower(p.code))) {
    nextStep = 'Check the profile identity, installer and executable against the reviewed adapter.';
    add('review', 'Identity', 'The profile does not match the reviewed implementation.');
  } else if (p.source === 'plugin' && !validId(p.appId)) {
    nextStep = 'Review the custom installer and its update path before adding a launcher.';
  } else if (p.steamAnonymous === false) {
    nextStep = 'Verify Steam access and add an authenticated installation workflow.';
  } else if (p.patchCount > 0) {
    nextStep = 'Review patch and mod helpers before implementing installation or updates.';
  } else {
    nextStep = 'Verify installation, save location, player query and clean shutdown in an isolated instance.';
  }

  if (def?.manual) {
    add('info','Source','Import a prepared local folder. SteamCMD is optional.');
  } else if (!validId(p.appId)) {
    add('review', 'Install', 'No usable Steam server ID is declared.');
  } else if (p.steamAnonymous === false) {
    add('review', 'Install', 'The plugin disables anonymous Steam access.');
  } else if (def && fleet.steam === false) {
    add('review', 'Install', 'SteamCMD installation is unavailable in the current session.');
  } else if (p.steamAnonymous === true || def) {
    add('info', 'Install', 'Anonymous Steam installation is specified. Access still needs verification.');
  } else {
    add('review', 'Install', 'Steam access requirements are unknown.');
  }
  if (p.steamOptions) add('review', 'Build', 'Confirm the requested branch or install options before updating.');
  if (shared) add('info', 'Variants', 'Another profile shares this Steam ID. Verify the exact variant.');
  if (!def && /\.jar$/i.test(p.executableHint || '')) {
    add('review', 'Java', 'Verify the required Java version and server archive.');
  }
  if (!def && p.hooks?.includes?.('Settings')) {
    add('review', 'Settings', 'Port the configuration writer and verify that existing saves survive updates.');
  }
  if (!def && p.patchCount > 0) {
    add('review', 'Mods', 'Review the custom patch or mod steps before replacing files.');
  }
  if (!def && p.hooks?.includes?.('Shutdown')) {
    add('review', 'Shutdown', 'The plugin has its own stop routine. Verify a final save and confirmed exit.');
  }

  if (conflicts.length) {
    add('review', 'Ports', 'Reserved in this fleet · ' + conflicts.join(', ') +
      (suggestedPort ? '. Candidate pair ' + suggestedPort + ' and ' + (suggestedPort + 1) + '.' : '.'));
  } else if (ports.length) {
    add('info', 'Ports', 'No fleet overlap on ' + ports.join(', ') + '. Host availability is unchecked.');
  } else add('review', 'Ports', 'Game and query ports are unknown.');

  if (def && validPort(p.defaultPort) && (p.defaultPort !== def.defaultPort ||
      (validPort(p.queryPort) && p.queryPort !== p.defaultPort + def.queryOffset))) {
    add('review', 'Defaults', 'The adapter uses game port ' + def.defaultPort + ' and query port ' +
      (def.defaultPort + def.queryOffset) + '. Check any existing port assignments.');
  }
  if (def?.slotMode === 'display') {
    add('info', 'Capacity', 'Slots are a display setting. Verify the actual in-game limit separately.');
  } else if (def && Number.isInteger(p.defaultSlots) && p.defaultSlots !== def.defaultSlots) {
    add('review', 'Capacity', 'The plugin declares ' + p.defaultSlots + ' slots. The adapter defaults to ' +
      def.defaultSlots + '. Check MaxPlayers before starting.');
  }
  if (def && (runtime?.shutdown === 'manual' || runtime?.shutdown === 'unsupported')) {
    add('review', 'Shutdown', 'A verified stop method is unavailable on this host.');
    nextStep = 'Enable and verify graceful shutdown before starting a server.';
  }
  if(def?.manual){
    add('review','Install','Use a trusted, prepared local server folder. Review its settings and license before importing.');
    nextStep='Create a server, then import its dedicated server folder.';
  }
  if (def && !def.manual && fleet.live === false) {
    add('info', 'Session', 'Native games are disabled in practice mode.');
    nextStep = 'Review settings in practice mode. Native controls remain disabled.';
  }
  return { adapter, title: def ? 'Node adapter' : 'Adapter required', checks, conflicts, suggestedPort, nextStep };
}

module.exports = { auditProfile };
