'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { auditProfile } = require('../engine/profile-audit');

const v = Object.freeze({
  source: 'plugin', code: 'Valheim', appId: 896660, nativeAdapter: true,
  executableHint: 'valheim_server.exe', defaultPort: 2456, queryPort: 2457,
  defaultSlots: 10, steamAnonymous: true,
});
const z = Object.freeze({
  source: 'plugin', code: 'ProjectZomboid42', appId: 380870, nativeAdapter: true,
  executableHint: 'jre64/bin/java.exe', defaultPort: 16261, queryPort: 16261,
  defaultSlots: 64, steamOptions: true, steamAnonymous: true,
});

test('verifies exact identities and distinguishes same-ID variants and aliases', () => {
  assert.equal(auditProfile(v).adapter, 'valheim');
  assert.equal(auditProfile(z).adapter, 'zomboid');
  for (const patch of [
    { source: 'community' }, { code: 'Val-heim' },
    { appId: 1 }, { executableHint: 'other.exe' }, { steamAnonymous: false }, { nativeAdapter: false },
  ]) assert.equal(auditProfile({ ...v, ...patch }).adapter, null);
  const crossplay = auditProfile({ ...v, code: 'ValheimCrossplay' }, {}, [v]);
  assert.equal(crossplay.adapter, 'valheim-crossplay');
  assert.match(crossplay.nextStep, /PlayFab/);
  assert.ok(crossplay.checks.some(c => c.label === 'Variants'));
});

test('bundled metadata maps to the separately implemented adapters only', () => {
  const profiles = require('../engine/builtins.json');
  const matches = profiles.map(p => [p.code, auditProfile(p).adapter]).filter(([,id]) => id);
  const codes = new Map(matches);
  assert.equal(codes.get('Valheim'), 'valheim');
  assert.equal(codes.get('ValheimCrossplay'), 'valheim-crossplay');
  assert.equal(codes.get('ProjectZomboid'), 'zomboid');
  assert.equal(codes.get('ProjectZomboid42'), 'zomboid');
  assert.equal(codes.get('UNT'), 'unturned');
  const implemented = require('../engine/games.json').map(p => p.id);
  assert.deepEqual(new Set(codes.values()), new Set(implemented));
  assert.equal(matches.length, implemented.length + 1, 'two profiles share the Zomboid adapter');
  const unt = profiles.find(p => p.code === 'UNT');
  const result = auditProfile(unt);
  assert.equal(result.suggestedPort, 27015);
  assert.ok(result.checks.some(check => check.label === 'LAN preview'));
  assert.equal(auditProfile({ ...unt, appId: 42 }).adapter, null);
  assert.equal(auditProfile({ ...unt, source: 'plugin', nativeAdapter: true, executableHint: 'Unturned.exe' }).adapter, null);
  for (const row of require('../engine/community.json')) assert.equal(auditProfile(row).adapter, null);
});

test('uses the same two-port reservation rule for active and archived entries', () => {
  const servers = Object.freeze([{ port: 2455, archived: true }, { port: 2459 }, { port: 2460 }]);
  const result = auditProfile(v, { servers });
  assert.deepEqual(result.conflicts, [2456]);
  assert.equal(result.suggestedPort, 2462);
  assert.equal(auditProfile(v).suggestedPort, 2456);
  const other = auditProfile({ defaultPort: 1111, queryPort: 2461 }, { servers });
  assert.deepEqual(other.conflicts, [2461]);
  assert.equal(other.suggestedPort, null);
});

test('separates plugin capacity from adapter defaults, host constraints and Steam flags', () => {
  const result = auditProfile(z, { games: [{ id: 'zomboid', shutdown: 'unsupported' }] });
  assert.ok(result.checks.some(c => c.label === 'Build'));
  assert.ok(result.checks.some(c => c.label === 'Capacity' && /64.*32/.test(c.detail)));
  assert.match(result.nextStep, /graceful shutdown/);
  const profile = auditProfile({ ...v, queryPort: 27015 }, { live: false });
  assert.ok(profile.checks.some(c => c.label === 'Defaults'));
  assert.match(profile.nextStep, /practice/);
});

test('identifies actionable migration steps without returning source strings', () => {
  const raw = {
    source: 'plugin', executableHint: 'private-data.jar', token: 'private-data',
    hooks: ['Settings', 'Shutdown'], patchCount: 1,
  };
  const audit = auditProfile(raw);
  assert.match(audit.nextStep, /custom installer/);
  assert.deepEqual(audit.checks.map(c => c.label), ['Install', 'Java', 'Settings', 'Mods', 'Shutdown', 'Ports']);
  assert.doesNotMatch(JSON.stringify(audit), /private-data/);
  assert.match(auditProfile({ ...raw, appId: 1, steamAnonymous: false }).nextStep, /authenticated/);
  assert.match(auditProfile({ ...raw, appId: 1, steamAnonymous: true }).nextStep, /patch/);
});
