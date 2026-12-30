'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { collect } = require('../engine/library');
const catalog = require('../engine/catalog');
const reference = require('../engine/builtins.json');
const normal = s => s.toLowerCase().replace(/[^a-z0-9]/g,'');

test('portable catalogue contains 99 public profile codes, with no settings or paths', () => {
  assert.equal(reference.length, 99);
  assert.equal(new Set(reference.map(p => p.id)).size, reference.length);
  assert.equal(new Set(reference.map(p => normal(p.code))).size, reference.length);
  assert.equal(new Set(reference.map(p => normal(p.name))).size, reference.length);
  for (const [prefix, count] of [['builtin-',46], ['bundled-',9], ['reference-',44]]) {
    const rows = reference.filter(p => p.id.startsWith(prefix));
    assert.equal(rows.length, count);
    assert.ok(rows.every(p => p.source === (prefix === 'builtin-' ? 'builtin' : 'bundled')));
  }
  for (const p of reference) {
    assert.deepEqual(Object.keys(p).sort(), ['appId','code','id','name','source']);
    assert.match(p.id, /^[a-z0-9-]+$/);
    assert.match(p.code, /^[A-Za-z0-9_-]+$/);
    assert.match(p.name, /^[\p{L}\p{N} ._():,'™®&!+\-–]+$/u);
    assert.ok(p.appId === null || (Number.isInteger(p.appId) && p.appId > 0 && p.appId <= 4294967295));
  }
  assert.equal(reference.filter(p => p.appId).length, 84);
  assert.equal(reference.find(p => p.code === 'JediAcademy').appId, null);
});

test('an empty install shows the full reference and counts only unmatched discoveries', async t => {
  t.mock.method(catalog, 'readCatalogReport', () => assert.fail('No plugin folder requested'));
  const { local, more, installedCount, builtInCount, discoveryCount, directoryCount } = await collect();
  assert.deepEqual([local.length, installedCount, builtInCount], [99,0,99]);
  assert.deepEqual([more.length, discoveryCount, directoryCount], [88,88,125]);
  const known = new Set(local.flatMap(p => [normal(p.code),normal(p.name)]));
  assert.ok(more.every(p => !known.has(normal(p.code)) && !known.has(normal(p.name)) && !p.adapter));
  assert.ok(!more.some(p => p.code === 'PlainsOfPain'));
  assert.ok(local.filter(p => p.appId === 90).length > 1);
  const steam = local.find(p => p.code === 'Valheim');
  const cross = local.find(p => p.code === 'ValheimCrossplay');
  assert.deepEqual([steam.adapter,steam.defaultPort,steam.queryPort,steam.defaultSlots], ['valheim',2456,2457,10]);
  assert.equal(cross.appId, steam.appId);
  assert.equal(cross.adapter, 'valheim-crossplay');
  assert.deepEqual(local.filter(p => p.adapter === 'zomboid').map(p => p.code).sort(),
    ['ProjectZomboid','ProjectZomboid42']);
});

test('import overrides are re-audited and renamed aliases stay out of Discover', async t => {
  const plugin = (code, name) => ({ source:'plugin', id:'fixture-' + code, code, name, appId:null });
  const rows = [
    plugin('PLANESOFPAIN','Alternate spelling'),
    plugin('ProjectZomboid42','Unmatched plugin'),
    plugin('Example','Another game'),
  ];
  t.mock.method(catalog, 'readCatalogReport', async () => ({rows, diagnostics:[]}));
  const result = await collect('fixture');
  assert.equal(result.local.length, 100);
  assert.equal(result.installedCount, 3);
  assert.equal(result.discoveryCount, 88);
  assert.equal(result.local.filter(p => p.alsoBundled).length, 2);
  const replacement = result.local.find(p => p.code === 'ProjectZomboid42');
  assert.equal(replacement.source, 'plugin');
  assert.equal(replacement.adapter, null);
  assert.equal(replacement.appId, null);
  assert.equal(replacement.defaultPort, undefined);
  assert.equal((await collect()).local.find(p => p.code === 'ProjectZomboid42').adapter, 'zomboid');
});
