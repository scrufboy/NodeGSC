'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { collect } = require('../engine/library');
const catalog = require('../engine/catalog');
const reference = require('../engine/builtins.json');
test('Windows evidence belongs to a specific runtime and Steam ID', () => {
  const {trial} = require('../engine/verification');
  const {profiles} = require('../engine/games');
  for (const game of profiles) {
    assert.deepEqual(game.trial, trial(game), game.id);
    assert.equal(game.experimental, game.trial?.result !== 'tested', game.id);
    assert.equal(trial({...game, appId: -1}), null, game.id);
  }
  assert.equal(trial({id:'valheim-crossplay',appId:896660}).result, 'tested');
  assert.equal(trial({id:'terraria',appId:null}).result, 'tested');
  assert.equal(trial({id:'risingworld',appId:339010}).result,'tested');
  assert.equal(trial({id:'risingworld',appId:339011}),null);
  const empyrion = trial({id:'egs',appId:530870});
  assert.equal(empyrion.result, 'partial');
  assert.match(empyrion.note, /Ctrl\+C timed out/);
  assert.match(empyrion.note, /playfield required forced shutdown/);
  assert.equal(trial({id:'egs',appId:530871}),null);
  assert.equal(trial({id:'zomboid',appId:380870}).result, 'tested');
  assert.equal(trial({id:'unrecognized',appId:90}), null);
});
test('only witnessed Windows runs are marked tested and all other trials have a reason', async () => {
  const {profiles} = require('../engine/games');
  const {bundled} = await collect();
  const list = new Map(profiles.map(game=>[game.id,game.trial]));
  const tested = bundled.filter(p=>list.get(p.adapter)?.result==='tested').map(p=>p.code).sort();
  assert.deepEqual(tested, ['AVORION','ArmaReforger','Automobilista2','BT','CS','CSCZ','CSS','CoreKeeper','DMC','DOD','DODS','GMOD','HL2DM','HLOF','INS','L4D2','MCBE','NMRIH','NuclearDawn','ONSET','ProjectZomboid','ProjectZomboid42','RCC','RisingWorld','TF2','TF2_64bit','TFC','Terraria','UNT','VTS','Valheim','ValheimCrossplay','ZPS']);
  const outcomes = bundled.map(p=>list.get(p.adapter)?.result);
  const codes=result=>bundled.filter(p=>list.get(p.adapter)?.result===result).map(p=>p.code).sort();
  assert.deepEqual(codes('failed'),['ECO','SDTD']);
  assert.deepEqual(codes('partial'),['BW','CubicOdyssey','EGS','INSS']);
  assert.equal(outcomes.filter(r=>!r).length,60);
  for (const info of list.values()) {
    if (!info) continue;
    assert.ok(['tested','partial','failed'].includes(info.result));
    assert.ok(info.note.length>20);
  }
});

test('the published compatibility table matches every bundled Windows trial',async ()=>{
  const {profiles}=require('../engine/games');
  const {bundled}=await collect();
  const results=new Map(profiles.map(game=>[game.id,game.trial?.result]));
  const page=require('node:fs').readFileSync(require('node:path').join(__dirname,'../docs/Compatibility.md'),'utf8');
  const lines=page.split(/\r?\n/).filter(line=>line.startsWith('| '));
  const verified=bundled.filter(p=>results.get(p.adapter)==='tested');
  assert.ok(page.includes(verified.length+' profiles passed isolated Windows tests on '+new Set(verified.map(p=>p.adapter)).size+' distinct adapters.'));
  assert.ok(page.includes('The remaining '+(bundled.length-verified.length)+' are experimental.'));
  for (const entry of bundled) {
    const name='`'+entry.code+'`';
    const matches=lines.filter(line=>line.includes('| '+name+' |'));
    assert.equal(matches.length,1,entry.code);
    const label=matches[0].split('|').at(-2).trim();
    const result=results.get(entry.adapter);
    assert.equal(label.startsWith('Tested locally'),result==='tested',entry.code);
    assert.equal(label.includes('partial test'),result==='partial',entry.code);
    assert.equal(label.includes('launch failed'),result==='failed',entry.code);
  }
});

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

test('all original profiles and their launchers remain accessible after 99 import collisions', async t => {
  const prior = await collect();
  assert.deepEqual(prior.bundled, prior.local);
  const rows = reference.map((entry, i) => ({
    ...entry, source: 'plugin', id: 'local-fixture-' + i, name: 'Imported ' + i,
    defaultPort: 62000, defaultSlots: 1, adapter: 'valheim', migration: 'Node adapter',
    executableHint: 'unreviewed.exe', nativeAdapter: false,
  }));
  t.mock.method(catalog, 'readCatalogReport', async () => ({rows, diagnostics: []}));
  const result = await collect('fixture');
  assert.equal(result.installedCount, 99);
  assert.equal(result.local.length, 99);
  assert.ok(result.local.every(p => p.source === 'plugin' && p.alsoBundled &&
    p.adapter === null && p.migration === 'Review required' && p.defaultPort === 62000));
  assert.deepEqual(result.bundled, prior.local);
  const games = new Map(require('../engine/games').profiles.map(g => [g.id, g]));
  for (const profile of result.bundled) {
    const original = reference.find(item => item.id === profile.id);
    const preset = games.get(profile.adapter);
    assert.ok(original && preset, profile.code);
    assert.equal(profile.code, original.code);
    assert.equal(preset.appId, original.appId);
    assert.equal(preset.id, prior.local.find(item => item.id === original.id).adapter);
    assert.equal(profile.defaultPort, preset.defaultPort);
    assert.equal(profile.defaultSlots, preset.defaultSlots);
  }
  assert.equal(result.bundled.find(p => p.code === 'ValheimCrossplay').adapter, 'valheim-crossplay');
  assert.equal(result.bundled.find(p => p.code === 'CS').adapter, 'cs');
  assert.equal(result.bundled.find(p => p.code === 'DMC').adapter, 'dmc');
});

test('a normalized alias does not inherit the bundled identity or alter a sibling variant', async t => {
  const rows = [{ id:'local-fixture', code:'valheim_cross-play', name:'Valheim', source:'plugin',
    appId:896660, nativeAdapter:true, executableHint:'valheim_server.exe' }];
  t.mock.method(catalog, 'readCatalogReport', async () => ({ rows, diagnostics:[] }));
  const { local, bundled } = await collect('fixture');
  const replacement = local.find(p => p.source === 'plugin');
  assert.ok(replacement.alsoBundled);
  assert.equal(replacement.adapter, null);
  assert.equal(replacement.defaultPort, undefined);
  assert.equal(replacement.steamLookup, false);
  assert.equal(bundled.find(p => p.code === 'ValheimCrossplay').adapter, 'valheim-crossplay');
  const localSteam = local.find(p => p.code === 'Valheim');
  const bundledSteam = bundled.find(p => p.code === 'Valheim');
  assert.notEqual(localSteam, bundledSteam);
  assert.equal(bundledSteam.adapter, 'valheim');
});
