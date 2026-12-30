'use strict';

const builtin = require('./builtins.json');
const directory = require('./community.json');
const {profiles:defaults} = require('./games');
const { auditProfile } = require('./profile-audit');
const catalog = require('./catalog');

const normal = x => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, '');

async function collect(folder) {
  const { rows: installed, diagnostics } = folder
    ? await catalog.readCatalogReport(folder)
    : { rows: [], diagnostics: [] };
  const rows = new Map();
  const known = new Set();

  // builtin- and bundled- IDs preserve the original inventory. reference-
  // IDs are additional public entries bundled as data, without a plugin.
  // Keep both public and imported aliases out of Discover after an override.
  // Distinct variants can share an app ID, including different GoldSrc games.
  for (const p of [...builtin, ...installed]) {
    const code = normal(p.code);
    known.add(code);
    known.add(normal(p.name));
    const old = rows.get(code);
    // Always audit the replacement itself. Never inherit an adapter or an
    // install ID from a similarly named public entry when importing metadata.
    const adapter = auditProfile(p,{games:defaults}).adapter;
    const spec = defaults.find(g => g.id === adapter);
    rows.set(code, {
      ...p, steamLookup: builtin.some(b => b.code === p.code && Number.isSafeInteger(b.appId) && b.appId > 0 && b.appId === p.appId),
      alsoBundled: Boolean(old && (old.source !== 'plugin' || old.alsoBundled)), adapter,
      defaultPort: p.defaultPort ?? spec?.defaultPort,
      defaultSlots: p.defaultSlots ?? spec?.defaultSlots,
      queryPort: p.queryPort ?? (spec ? spec.defaultPort + spec.queryOffset : undefined),
      migration: adapter ? 'Node adapter' : p.migration === 'Node adapter' ? 'Review required' : p.migration || 'Reference only',
    });
  }
  const more = directory
    .filter(p => !known.has(normal(p.name)) && !known.has(normal(p.code)))
    .map(p => ({ ...p, migration: 'Directory listing' }));
  return {
    diagnostics,
    local: [...rows.values()].sort((a,b) => a.name.localeCompare(b.name)), more,
    installedCount: installed.length, builtInCount: builtin.length,
    discoveryCount: more.length, directoryCount: directory.length,
  };
}

module.exports = { collect };
