'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path').win32;
const { readCatalog } = require('../engine/catalog');
const root = path.join('Z:' + path.sep, 'synthetic', 'plugins');

// Mock the complete filesystem boundary. No production directory or game data
// is used in these tests.
function mock(t, entries) {
  const target = item => {
    const relative = path.relative(root, item);
    const parts = relative ? relative.split('\\') : [];
    return parts.reduce((tree, part) => tree?.[part], entries);
  };
  const dir = node => typeof node === 'object' && node !== null && !Buffer.isBuffer(node);
  const stats = node => ({
    isDirectory: () => dir(node),
    isFile: () => typeof node === 'string' || Buffer.isBuffer(node),
    isSymbolicLink: () => false,
    size: node?.length ?? 0, nlink: 1,
  });
  const reads = [];
  t.mock.method(fs, 'lstat', async item => stats(target(item)));
  t.mock.method(fs, 'realpath', async item => item.includes('Redirect.cs') ? path.dirname(root) : item);
  t.mock.method(fs, 'readdir', async item => Object.entries(target(item)).map(([name, node]) => ({
    name, ...stats(node),
  })));
  t.mock.method(fs, 'readFile', async item => {
    reads.push(path.relative(root, item));
    return Buffer.from(target(item));
  });
  return reads;
}

test('preserves addon variants and projects just approved game metadata', async t => {
  const sample = [
    'public string FullName = "Example Game";',
    'public override string AppId => "45678 -branch ignored";',
    'public string Port = "12345";',
    'public string Maxplayers = "20";',
    'public string Platforms = "Windows, Linux";',
    'public string Author = "excluded-author";',
    'public string Command = "excluded-command";',
    'public string Password = "excluded-credential";',
    'public int GameId = 7654;',
    '/* public string Port = "54321"; */',
  ].join('\n');
  const entries = {
    'Standard.cs': { 'Standard.cs': sample, 'config.ini': 'excluded-config' },
    'Variant.cs': { 'different.cs': sample },
    'README.md': 'excluded-document',
  };
  const reads = mock(t, entries);
  const rows = await readCatalog(root);
  assert.equal(rows.length, 2);
  assert.deepEqual(reads, ['Standard.cs\\Standard.cs', 'Variant.cs\\different.cs']);
  assert.notEqual(rows[0].id, rows[1].id);
  assert.notEqual(rows[0].name, rows[1].name);
  assert.ok(rows.every(r => r.name === 'Example Game (' + r.code + ')'));
  for (const r of rows) {
    assert.match(r.id, /^local-[0-9a-f]{20}$/);
    assert.equal(r.appId, 45678);
    assert.equal(r.defaultPort, 12345);
    assert.equal(r.defaultSlots, 20);
    assert.deepEqual(r.platforms, ['Windows', 'Linux']);
    assert.equal(r.source, 'plugin');
  }
  assert.doesNotMatch(JSON.stringify(rows), /excluded|branch|ignored|7654|\.cs|[\\/]/);
  entries['Standard.cs']['Standard.cs'] = sample.replace('Example Game', 'New label');
  const after = await readCatalog(root);
  assert.equal(after.find(r => r.code === 'Standard').id, rows.find(r => r.code === 'Standard').id);
});

test('accepts UTF-16 source, getters, properties and non-Steam plugins', async t => {
  mock(t, {
    'One.cs': Buffer.from('\ufeffpublic string FullName { get; set; } = "Island";\npublic string AppId { get { return "77"; } }', 'utf16le'),
    'Two.cs': 'public string FullName = "Ocean"; public int GameId = 123; public int Port = 99999;',
  });
  const [one, two] = await readCatalog(root);
  assert.equal(one.name, 'Island');
  assert.equal(one.appId, 77);
  assert.equal(two.name, 'Ocean');
  assert.equal(two.appId, null);
  assert.equal(two.defaultPort, null);
  assert.equal(two.defaultSlots, null);
  assert.deepEqual(two.platforms, []);
});

test('ignores redirects, ambiguous folders, commands and untrusted display strings', async t => {
  const reads = mock(t, {
    'Redirect.cs': { 'Redirect.cs': 'ignored' },
    'Various.cs': { 'a.cs': 'ignored', 'b.cs': 'ignored' },
    'Unsafe.cs': 'public string FullName = "https://example.invalid/?token=test";',
    'Blank.cs': '// public string FullName = "Inside comment";\n public string Author = "ignored";',
    'Other.dll': 'ignored',
    'Large.cs': 'x'.repeat(2097153),
  });
  const rows = await readCatalog(root);
  assert.deepEqual(reads, ['Unsafe.cs', 'Blank.cs']);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].name, 'Unsafe');
  assert.doesNotMatch(JSON.stringify(rows), /https|token|ignored|redirect/i);
});

test('missing plugin root does not synthesize built-in games', async t => {
  t.mock.method(fs, 'lstat', async () => { throw new Error('unavailable'); });
  assert.deepEqual(await readCatalog(root), []);
});

test('requires an explicit local root and never resolves paths from the renderer', async t => {
  const reads = mock(t, { 'Ignored.cs': 'public string FullName = "Ignore";' });
  for (const candidate of [undefined, '.', '..', 'relative', '\\\\server\\share', root + '\\..', path.parse(root).root]) {
    assert.deepEqual(await readCatalog(candidate), []);
  }
  assert.deepEqual(reads, []);
});

test('classifies safe literal hints, flags branch options and reports lifecycle work', async t => {
  const sample = [
    'public string FullName = "Example";',
    'public override string AppId => "1234 -beta never-return-this";',
    'public override bool loginAnonymous => true;',
    'public string StartPath => @"Bin\\Win64\\Example-Shipping.exe";',
    'public string QueryPort = "27016";',
    'public async Task<Process> Start() {}',
    'public Task Stop() {}',
    'private void ApplyPatch() {}',
    '// public void Install() {}',
    'public string Detail = "public Task Update() {}";',
  ].join('\n');
  mock(t, {
    'Example.cs': sample,
    'Login.cs': sample.replace('=> true;', '=> false;'),
    'NonSteam.cs': 'public string FullName = "Offline"; public string StartPath = "server.jar";',
    'Plain.cs': 'public string FullName = "Plain"; public string AppId = "12"; public bool LoginAnonymous = true; public string StartPath = "simple.exe";',
  });
  const rows = await readCatalog(root);
  const first = rows.find(r => r.code === 'Example');
  assert.equal(first.executableHint, 'Bin/Win64/Example-Shipping.exe');
  assert.equal(first.queryPort, 27016);
  assert.equal(first.steamAnonymous, true);
  assert.equal(first.steamOptions, true);
  assert.equal(first.hookCount, 3);
  assert.equal(first.patchCount, 1);
  assert.deepEqual(first.hooks, ['Launch', 'Shutdown', 'Patch or mod helper']);
  assert.equal(first.migration, 'Custom behavior');
  assert.equal(rows.find(r => r.code === 'Login').migration, 'Steam login required');
  assert.equal(rows.find(r => r.code === 'NonSteam').migration, 'Custom installer');
  assert.equal(rows.find(r => r.code === 'Plain').migration, 'Launch review');
  assert.doesNotMatch(JSON.stringify(rows), /never-return-this|beta/);
});

test('does not expose command lines, absolute paths, scripts or path traversal as executable hints', async t => {
  const entries = {};
  const unsafe = [
    '../game.exe', '/temp/game.exe', 'Q:\\temp\\game.exe', 'server.exe -file key.exe',
    'shell.cmd', 'cmd.exe', 'powershell.exe', 'NUL.exe', 'https://site.test/game.exe',
    'a/../b.exe', 'test.exe:alternate.exe', 'bad.env', 'nested/.hidden/a.exe',
  ];
  unsafe.forEach((hint, i) => {
    entries['Unsafe' + i + '.cs'] = 'public string FullName = "Generic"; public string StartPath = @"' + hint + '";';
  });
  mock(t, entries);
  const rows = await readCatalog(root);
  assert.equal(rows.length, unsafe.length);
  assert.ok(rows.every(row => row.executableHint === null));
});

test('keeps crossplay separate and uses both identity and executable for adapter matching', async t => {
  const base = 'public string FullName = "Example"; public string AppId = "896660"; public string StartPath = "valheim_server.exe";';
  const entries = {
    'Valheim.cs': base,
    'ValheimCrossplay.cs': base,
    'ProjectZomboid42.cs': base.replace('896660', '380870').replace('valheim_server.exe', 'jre64\\\\bin\\\\java.exe'),
  };
  mock(t, entries);
  const rows = await readCatalog(root);
  assert.deepEqual(rows.filter(row => row.nativeAdapter).map(row => row.code).sort(), ['ProjectZomboid42', 'Valheim', 'ValheimCrossplay']);
  entries['ValheimCrossplay.cs'] = base.replace('896660', '1');
  entries['Valheim.cs'] = base.replace('896660', '1');
  entries['ProjectZomboid42.cs'] = base.replace('896660', '380870');
  assert.ok((await readCatalog(root)).every(row => !row.nativeAdapter));
});
