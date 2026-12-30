'use strict';

const builtin = require('./builtins.json');
const directory = require('./community.json');
const {profiles:defaults} = require('./games');
const { auditProfile } = require('./profile-audit');
const catalog = require('./catalog');

const normal = x => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const byName = (a,b) => a.name.localeCompare(b.name);

// Resolve each record in isolation. Only the audit can link a profile to a
// runtime. A matching display name, normalized code or Steam ID cannot.
function describe(p, alsoBundled = false) {
  const adapter = auditProfile(p,{games:defaults}).adapter;
  const spec = defaults.find(g => g.id === adapter);
  return {
    ...p, steamLookup: builtin.some(b => b.code === p.code && Number.isSafeInteger(b.appId) && b.appId > 0 && b.appId === p.appId),
    alsoBundled, adapter,
    defaultPort: p.defaultPort ?? spec?.defaultPort,
    defaultSlots: p.defaultSlots ?? spec?.defaultSlots,
    queryPort: p.queryPort ?? (spec ? spec.defaultPort + spec.queryOffset : undefined),
    migration: adapter ? 'Node adapter' : p.migration === 'Node adapter' ? 'Review required' : p.migration || 'Reference only',
  };
}

async function collect(folder) {
  const { rows: installed, diagnostics } = folder
    ? await catalog.readCatalogReport(folder)
    : { rows: [], diagnostics: [] };
  // Catalogue keeps its existing installed-first view. Preserve the reviewed
  // originals separately for Bundled and Mapped, even for exact collisions.
  const bundled = builtin.map(p => describe(p)).sort(byName);
  const rows = new Map(bundled.map(p => [normal(p.code), { ...p }]));
  const originalCodes = new Set(rows.keys());
  const known = new Set([...builtin, ...installed].flatMap(p => [normal(p.code), normal(p.name)]));
  for (const p of installed) {
    const code = normal(p.code);
    rows.set(code, describe({ ...p, source: 'plugin' }, originalCodes.has(code)));
  }
  const more = directory
    .filter(p => !known.has(normal(p.name)) && !known.has(normal(p.code)))
    .map(p => ({ ...p, migration: 'Directory listing' }));
  return {
    diagnostics, ports: require('./game-ports').catalogue(bundled),
    local: [...rows.values()].sort(byName), bundled, more,
    installedCount: installed.length, builtInCount: builtin.length,
    discoveryCount: more.length, directoryCount: directory.length,
  };
}

module.exports = { collect };
