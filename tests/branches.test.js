'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { normalizeBranch, parseBranches, verifyManifest } = require('../engine/branches');

test('stable selection is canonical and the branch grammar admits no flags, credentials or paths', () => {
  for (const value of [undefined, '', 'public']) assert.equal(normalizeBranch(value), '');
  for (const value of ['legacy41', 'test-1.2_3', '0.219.11', 'x'.repeat(64)]) assert.equal(normalizeBranch(value), value);
  for (const value of [null, {}, ['test'], false, 123, '+quit', '-beta', 'a..b', 'a.', '.hidden',
    'a +quit', 'a\tb', 'a\nb', 'a\rb', 'a;b', 'a/b', 'a\\b', 'a"', 'a&b', 'a|b', 'a%v%',
    ' test', 'test ', 'MixedCase', 'x'.repeat(65), 'x\n', 'x\0', 'a\u2028b']) {
    assert.throws(() => normalizeBranch(value), /Steam branch/);
  }
});

function info(extra) {
  return [
    'Steam Console Client', 'AppID : 896660, change number : 12',
    '"896660" { "common" { "branches" { "fake" {} } }',
    '"depots" { "branches" {',
    '"public" { "buildid" "101" "description" "escaped \\"quote\\" { and }" }',
    extra, '} } }', 'Closing Steam',
  ].join('\n');
}

test('reads only public, usable branches of the selected app with minimal serializable fields', () => {
  const result = parseBranches(info([
    '"legacy" { "BuildID" "99" "pwdrequired" "0" }',
    '"secret" { "buildid" "100" "pwdrequired" "1" }',
    '"pending" { "buildid" "0" }',
    '"next" { "buildid" "112" "pwdrequired" "false" }',
    '"unsafe +quit" { "buildid" "107" }',
    '"beta-1" { "buildid" "106" "description" "sensitive test value" }',
    '// "fake" { "buildid" "88" }',
  ].join('\n')), 896660);
  assert.deepEqual(result, [
    { name: 'public', buildId: '101' },
    { name: 'beta-1', buildId: '106' },
    { name: 'legacy', buildId: '99' },
  ]);
});

test('truncated, ambiguous, misplaced or wrong-app data cannot confirm a named branch', () => {
  for (const value of [
    info('').slice(0, -16), info('') + '\n' + info(''), info('').replace('896660" {', '42" {'),
    info('"public" { "buildid" "20" }'), info('').replace('"depots"', '"other"'),
    info('').replace('"101"', '"101" "buildid" "88"'),
    info('').replace('101', 'invalid'), 'no metadata',
  ]) assert.throws(() => parseBranches(value, 896660), /metadata/);
  assert.throws(() => parseBranches(info(''), '896660'), /metadata/);
});

function printed() {
  return [
    'Steam Console Client', '"42"', '{', '\t"appid"\t"42"',
    '\t"common"', '\t{', '\t\t"description"\t"choose "local" mode"', '\t}',
    '\t"depots"', '\t{', '\t\t"42"', '\t\t{', '\t\t\t"name"\t"nested depot"', '\t\t}',
    '\t\t"branches"', '\t\t{',
    '\t\t\t"public"', '\t\t\t{', '\t\t\t\t"buildid"\t"401"', '\t\t\t}',
    '\t\t\t"beta"', '\t\t\t{', '\t\t\t\t"buildid"\t"501"', '\t\t\t\t"pwdrequired"\t"1"', '\t\t\t}',
    '\t\t}', '\t}', '}', 'Closing Steam',
  ].join('\n');
}

test('nested depot IDs never stand in for or invalidate the owning app', () => {
  const nested = info('').replace('"depots" {', '"depots" {\n   "896660" { "name" "depot" }');
  assert.deepEqual(parseBranches(nested, 896660), [{ name: 'public', buildId: '101' }]);
  for (const text of [
    '"100"\n{\n' + nested + '\n}', nested + ' "896660" { }',
    nested.replace('"896660" { "common"', '"896660" { "appid" "90" "common"'),
    nested.replace('"896660" { "common"', '"80" { "common"'),
    '"other"\n{\n"896660" { "depots" { "branches" { "public" { "buildid" "7" } } } }\n}',
  ]) assert.throws(() => parseBranches(text, 896660), /metadata/);
});

test('SteamCMD printed layout tolerates unrelated unescaped quotes but keeps branch checks', () => {
  for (const text of [printed(), printed().replaceAll('\t', '    ').replaceAll('\n', '\r\n'),
    printed().replace('choose "local" mode', 'safe'),
    printed().replace('"nested depot"', '"example "nested" depot"')]) {
    assert.deepEqual(parseBranches(text, 42), [{ name: 'public', buildId: '401' }]);
  }
});

test('printed branch lookup rejects ambiguity, bad structure and damaged protected data', () => {
  const input = printed();
  for (const text of [
    input + '\n' + input, input + '\n}', input.replace('"42"\n{', '"99"\n{'),
    input.replace('"appid"\t"42"', '"appid"\t"43"'),
    input.replace('\t"depots"', '\t"Depots"\n\t{\n\t}\n\t"depots"'),
    input.replace('\t\t"branches"', '\t\t"Branches"\n\t\t{\n\t\t}\n\t\t"branches"'),
    input.replace('\t\t"branches"', '\t\t"branches"\t"other"\n\t\t"branches"'),
    input.replace('\t\t"branches"', '\t\t\t"branches"'),
    input.replace('"401"', '"401"\n\t\t\t\t"BuildID"\t"499"'),
    input.replace('"401"', '"401"\n\t\t\t\t"description"\t"unescaped "quote" here"'),
    input.replace('"401"', '"401"\n\t\t\t\t"pwdrequired"\t"1"'),
    input.replace('"beta"', '"PUBLIC"'), input.replace('"beta"', '"beta"\t"value"\n\t\t\t"beta"'),
    input.replace('\n\t}', ''), input.replace('\n}', ''), input.replace('"401"', '"401"\0'),
    input.replace('choose "local" mode', 'comment" { "depots" "data'),
  ]) assert.throws(() => parseBranches(text, 42), /metadata/);
});

const manifest = (options = '') => '"AppState" { "appid" "896660" "StateFlags" "4" "buildid" "200" ' + options + ' }';

test('requires completed matching build and declared beta even when public and beta have the same build', () => {
  const beta = manifest('"UserConfig" { "BetaKey" "test" } "MountedConfig" { "BetaKey" "test" }');
  assert.equal(verifyManifest(beta, 896660, 'test', '200'), '200');
  assert.equal(verifyManifest(manifest(), 896660, '', undefined), '200');
  assert.equal(verifyManifest(manifest('"UserConfig" { "BetaKey" "public" }'), 896660, ''), '200');
  for (const invalid of [
    manifest(), beta.replace('896660', '999999'), beta.replace('"4"', '"6"'),
    beta.replace('"200"', '"199"'), beta.replace('"test"', '"legacy"'),
    beta.replace('"test"', '"public"'), beta.replace('"buildid"', '"TargetBuildID" "201" "buildid"'),
  ]) assert.throws(() => verifyManifest(invalid, 896660, 'test', '200'), /metadata/);
  assert.throws(() => verifyManifest(beta, 896660, ''), /metadata/);
  assert.throws(() => verifyManifest(manifest('\n\t"AppState" {}'), 896660, ''), /metadata/);
  assert.throws(() => verifyManifest(manifest('"other" "bad "quote" here"'), 896660, ''), /metadata/);
});
