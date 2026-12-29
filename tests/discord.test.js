'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createDiscord } = require('../engine/discord');

const token = 'fake_test_only_'.repeat(4);
const webhook = 'https://discord.com/api/webhooks/' + '123456789012345678/' + token;
const sample = { name: "Captain's Realm 2", action: 'restart', result: 'ok' };

// Every client in this file uses an injected transport. Never use a real
// webhook, the default fetch implementation or ambient credentials.
function client(url, respond = () => new Response('{}')) {
  const calls = [];
  const discord = createDiscord({
    webhook: url,
    fetchImpl: async (target, options) => {
      calls.push({ target, options });
      return respond();
    },
  });
  return { discord, calls };
}

test('disabled or noncanonical destinations make zero requests', async () => {
  for (const url of [
    '', null, 'https://discord.com', webhook.replace('https:', 'http:'),
    webhook.replace('discord.com', 'discord.com.bad.test'),
    webhook.replace('discord.com', 'evil.test@discord.com'),
    webhook.replace('discord.com', 'discord.com@evil.test'),
    webhook.replace('discord.com', 'discord.com:444'),
    webhook.replace('discord.com', '127.0.0.1'), webhook.replace('/api/', '/x/../api/'),
    webhook.replace('/webhooks/', '/webhooks%2f'), webhook.replace(token, 'short'),
    webhook.replace('123456789012345678', '99999999999999999999'),
    webhook + '/slack', webhook + '?wait=false', webhook + '#fragment', webhook + '\n',
    webhook.replace('/api/', '\\api/'),
  ]) {
    const { discord, calls } = client(url);
    assert.equal(discord.enabled, false);
    assert.equal(discord.invalid, Boolean(url));
    assert.equal(await discord.notify(sample), false);
    assert.equal(calls.length, 0);
  }
});

test('confirmed delivery sends only display name and enumerated event metadata', async () => {
  for (const url of [webhook, webhook.replace('/api/', '/api/v10/')]) {
    const { discord, calls } = client(url);
    assert.equal(discord.enabled, true);
    assert.equal(discord.invalid, false);
    assert.equal(JSON.stringify(discord).includes(token), false);
    const event = { ...sample, result: 'failed', error: token, id: 'private-id', log: 'private-log', password: 'private-password' };
    assert.equal(await discord.notify(event), true);
    assert.equal(calls.length, 1);
    const { target, options } = calls[0];
    assert.equal(target, url + '?wait=true');
    assert.equal(options.method, 'POST');
    assert.equal(options.redirect, 'error');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.cache, 'no-store');
    assert.ok(options.signal instanceof AbortSignal);
    assert.deepEqual(options.headers, { 'Content-Type': 'application/json' });
    const body = JSON.parse(options.body);
    assert.deepEqual(body, {
      content: "Serves-U-Right · `Captain's Realm 2` · restart · failed",
      allowed_mentions: { parse: [] },
      flags: 4,
    });
  }
});

test('rejects untrusted metadata and unexpected event vocabulary', async () => {
  const { discord, calls } = client(webhook);
  for (const name of ['', '@everyone', '<@123>', 'World\n@here', 'a'.repeat(65), token, 'Secret unknown', 'Bearer credentials', 'https://evil.test']) {
    assert.equal(await discord.notify({ ...sample, name }), false);
  }
  for (const event of [null, {}, { ...sample, action: 'console' }, { ...sample, action: '__proto__' }, { ...sample, result: 'error details' }]) {
    assert.equal(await discord.notify(event), false);
  }
  assert.equal(calls.length, 0);
});

test('network errors are contained and rate limits avoid additional sends', async () => {
  const offline = client(webhook, () => { throw new Error('network error ' + webhook); });
  assert.equal(await offline.discord.notify(sample), false);
  const invalid = client(webhook, () => new Response(token, { status: 403 }));
  assert.equal(await invalid.discord.notify(sample), false);
  const limited = client(webhook, () => new Response(token, { status: 429, headers: { 'Retry-After': '30' } }));
  assert.equal(await limited.discord.notify(sample), false);
  assert.equal(await limited.discord.notify(sample), false);
  assert.equal(limited.calls.length, 1);
});
