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
});
