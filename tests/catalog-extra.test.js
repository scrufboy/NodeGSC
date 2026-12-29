'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path').win32;
const { readCatalog, readCatalogReport } = require('../engine/catalog');
const root = 'Z:\\synthetic\\plugins';
const basic = 'public string FullName = "Example";\n';

// Every lookup is against a synthetic tree, including file type and link checks.
function fixture(t, entries) {
  function node(file) {
    const relative = path.relative(root, file);
    assert.ok(!relative.startsWith('..'));
    return relative ? relative.split('\\').reduce((obj, key) => obj[key], entries) : entries;
  }
  const info = value => ({
    isDirectory: () => typeof value === 'object',
    isFile: () => typeof value === 'string',
    isSymbolicLink: () => false,
    nlink: value === 'shared' ? 2 : 1,
    size: value === 'oversize' ? 2097153 : value.length,
  });
  const reads = [];
  t.mock.method(fs, 'lstat', async file => info(node(file)));
  t.mock.method(fs, 'realpath', async file => file.endsWith('Reparse.cs') ? path.dirname(root) : file);
  t.mock.method(fs, 'readdir', async file => Object.entries(node(file)).map(([name, value]) => ({
    name, ...info(value),
  })));
  t.mock.method(fs, 'readFile', async file => {
    reads.push(path.relative(root, file));
    if (node(file) === 'error') throw new Error('Z:\\private\\path - hidden token');
    return Buffer.from(node(file));
  });
  return reads;
}

test('selects exact then unambiguous versioned names and preserves distinct folder IDs', async t => {
  const reads = fixture(t, {
    'Enshrouded_v1.cs': { 'helper.cs': 'ignored', 'Enshrouded.cs': basic },
    'Enshrouded.cs': { 'extra.cs': 'ignored', 'Enshrouded_v1.cs': basic },
    'Other_v1.2.cs': { 'OTHER.cs': basic, 'helper.cs': 'ignored' },
    'Exact.cs': { 'Exact_v1.cs': 'ignored', 'exact.cs': basic },
  });
  const { rows, diagnostics } = await readCatalogReport(root);
  assert.deepEqual(diagnostics, []);
  assert.deepEqual(reads, [
    'Enshrouded_v1.cs\\Enshrouded.cs', 'Enshrouded.cs\\Enshrouded_v1.cs',
    'Other_v1.2.cs\\OTHER.cs', 'Exact.cs\\exact.cs',
  ]);
  assert.equal(new Set(rows.map(row => row.id)).size, 4);
  for (const row of rows) {
    assert.deepEqual(row.warnings, row.code === 'Exact' ? [] : ['folder-name-mismatch']);
  }
  assert.deepEqual(await readCatalog(root), rows);
});

test('never guesses between versions or promotes a mismatched folder to an adapter', async t => {
  const reads = fixture(t, {
    'Valheim.cs': {
      'Valheim_v1.cs': basic + 'public string AppId = "896660"; public string StartPath = "valheim_server.exe";',
      'helper.cs': 'ignored',
    },
    'Many.cs': { 'Many_v1.cs': basic, 'Many_v2.cs': basic },
    'Missing_v1.cs': { 'helper.cs': 'ignored' },
  });
  const { rows, diagnostics } = await readCatalogReport(root);
  assert.deepEqual(reads, ['Valheim.cs\\Valheim_v1.cs']);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].nativeAdapter, false);
  assert.equal(rows[0].migration, 'Custom behavior');
  assert.deepEqual(diagnostics, [
    { code: 'Many', reason: 'ambiguous-file' }, { code: 'Missing_v1', reason: 'missing-file' },
  ]);
});

test('rejection reasons exclude source names, absolute paths, secrets and exception text', async t => {
  const reads = fixture(t, {
    'Token_secret.cs': basic,
    'Bad.cs': { 'token.cs': basic },
    'Broken.cs': 'error',
    'Large.cs': 'oversize',
    'Linked.cs': 'shared',
    'Reparse.cs': { 'Reparse.cs': basic },
    'Absent.cs': 'public bool MissingMetadata = true;',
    'Working.cs': basic,
    'irrelevant.ini': 'ignored',
  });
  const report = await readCatalogReport(root);
  assert.deepEqual(reads, ['Broken.cs', 'Absent.cs', 'Working.cs']);
  assert.equal(report.rows.length, 1);
  assert.deepEqual(report.diagnostics, [
    { code: null, reason: 'invalid-name' },
    { code: 'Bad', reason: 'unsafe-file' },
    { code: 'Broken', reason: 'unreadable' },
    { code: 'Large', reason: 'unsafe-file' },
    { code: 'Linked', reason: 'unsafe-file' },
    { code: 'Reparse', reason: 'unsafe-folder' },
    { code: 'Absent', reason: 'invalid-metadata' },
  ]);
  assert.doesNotMatch(JSON.stringify(report), /private|token|secret|hidden|\.cs|[\\/]/i);
  assert.deepEqual(await readCatalogReport('..'), { rows: [], diagnostics: [{ code: null, reason: 'invalid-root' }] });
});

test('extracts only literal names and known types from explicit declarations', async t => {
  fixture(t, { 'Demo.cs': basic + [
    'new CustomServerSetting { Name = "Friendly fire", Type = CustomServerSettingType.Bool, DefaultValue = "hidden" },',
    'new CustomServerSetting() { Type = SettingType.DropDown, Key = "Difficulty", Options = new[] { "alpha", "beta" }, DefaultValue = "alpha" },',
    'new Demo.CustomServerSetting("WorldSize", SettingType.Integer, "12345"),',
    'new CustomServerSetting(name: "Title", type: SettingType.String, defaultValue: "local"),',
    'new CustomServerSetting { DisplayName = "Scale", ValueType = "float", DefaultValue = 3.7 },',
    'new CustomServerSetting { Key = "Title", Type = SettingType.Text }',
  ].join('\n') });
  const [row] = await readCatalog(root);
  assert.deepEqual(row.customSettings, [
    { name: 'Friendly fire', type: 'Boolean' }, { name: 'Difficulty', type: 'Dropdown' },
    { name: 'WorldSize', type: 'Integer' }, { name: 'Title', type: 'Text' },
    { name: 'Scale', type: 'Number' },
  ]);
  assert.doesNotMatch(JSON.stringify(row), /hidden|alpha|beta|12345|"local"|3\.7|DefaultValue|"Options"/);
});

test('rejects unsafe, unsupported and conflicting settings without forwarding default values', async t => {
  fixture(t, { 'Demo.cs': basic + [
    '// new CustomServerSetting { Name = "Comment", Type = SettingType.Bool }',
    '/* new CustomServerSetting("Fake", SettingType.Bool) */',
    'string text = @"new CustomServerSetting { Name = ""Fake"", Type = SettingType.Bool }";',
    'new CustomServerSetting { Name = "Api_Key", Type = SettingType.Text },',
    'new CustomServerSetting { Name = "Safe", Key = "SecretValue", Type = SettingType.Text },',
    'new CustomServerSetting { Name = "Masked", Type = SettingType.Password },',
    'new CustomServerSetting { Name = "Z:\\\\private", Type = SettingType.Text },',
    'new CustomServerSetting { Name = GetName(), Type = SettingType.Bool },',
    'new CustomServerSetting { DefaultValue = "hidden", Type = SettingType.Bool },',
    'new CustomServerSetting { Name = "Conflict", Type = SettingType.Bool },',
    'new CustomServerSetting { Name = "Conflict", Type = SettingType.Integer },',
    'new CustomServerSetting { Name = "Missing", DefaultValue = "Text" },',
  ].join('\n') });
  const [row] = await readCatalog(root);
  assert.deepEqual(row.customSettings, []);
  assert.doesNotMatch(JSON.stringify(row), /hidden|private|secret|password|Comment|Api_Key/i);
});
