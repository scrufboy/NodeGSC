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
      content: "Node GSC · `Captain's Realm 2` · restart · failed",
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

const fs = require('node:fs');
const path = require('node:path');
const { createDiscordSettings } = require('../engine/discord-settings');

function fixture(t, respond) {
  const home = fs.mkdtempSync(path.resolve('discord-fixture-'));
  t.after(() => {
    if (path.dirname(home) === process.cwd() && fs.realpathSync.native(home) === home)
      fs.rmSync(home,{recursive:true,force:true});
  });
  const calls = [];
  const servers = () => [
    {id:'a',slot:1,game:'valheim',name:'Private instance',world:'PrivateWorld'},
    {id:'b',slot:2,game:'zomboid',name:'Private 2'},
    {id:'c',slot:3,game:'unturned'},
    {id:'practice',slot:4,game:'practice'},
  ];
  // Reversible fixture encoding only. The real application uses Electron safeStorage.
  const safeStorage = {
    isEncryptionAvailable:() => true,
    encryptString:raw => Buffer.from(raw).reverse(),
    decryptString:data => Buffer.from(data).reverse().toString('utf8'),
  };
  const fetchImpl = async (url,options) => {
    calls.push({url,options,body:JSON.parse(options.body)});
    return respond ? respond(url,options) : new Response('{}');
  };
  const open = () => createDiscordSettings({home, safeStorage, servers, fetchImpl});
  const client = open();
  const settings = {...client.status(), enabled:true, webhook};
  return {open, client, settings, calls, home, safeStorage};
}
const ready = {id:'a',action:'ready',result:'ok'};
const alternate = webhook.replace('123456789012345678','123456789012345679').replace(token,'fixture_only_'.repeat(5));

test('outbound reporting is opt-in and saving or previewing never sends a request', async t => {
  const {client,open,settings,calls,home} = fixture(t);
  assert.equal(client.enabled,false);
  assert.equal(await client.notify(ready),false);
  const saved = client.save({...settings,enabled:false});
  assert.equal(saved.configured,true);
  assert.equal(JSON.stringify(saved).includes(token),false);
  assert.equal(JSON.stringify(client).includes(token),false);
  assert.equal(fs.readdirSync(home).length,1);
  assert.ok(!fs.readFileSync(path.join(home,'discord-alerts.dat')).includes(token));
  const again = open();
  assert.equal(again.enabled,false);
  assert.equal(again.status().configured,true);
  again.save({...again.status(), enabled:true});
  assert.equal(again.enabled,true);
  assert.equal(calls.length,0);
  assert.equal(await again.notify(ready),true);
  assert.ok(calls[0].url.startsWith(webhook));
  assert.equal(again.status().last.status,'sent');
  const cleared = again.save({reset:true,revision:again.status().revision});
  assert.equal(cleared.configured,false);
  assert.equal(cleared.enabled,false);
  assert.deepEqual(fs.readdirSync(home),[]);
  assert.equal(await again.notify(ready),false);
});

test('Detailed titles, event selection, overrides, mute and aliases never forward raw event text', async t => {
  const {client,open,settings,calls} = fixture(t);
  const style = settings.presets.detailed;
  const saved = client.save({...settings,...style,
    titles:{...style.titles,ready:'{game} · {server} · {event} · {result}'},
    routes:{b:{mode:'custom',alias:'West hall',webhook:alternate}, c:{mode:'mute'}},
    events:['ready','backup','restore','exit','mods','modsAvailable'],results:['ok','failed'],
  });
  assert.equal(saved.routes.b.configured,true);
  assert.doesNotMatch(JSON.stringify(saved),/fixture_only_|fake_test_only_/);
  const again = open();
  for (const patch of [
    {action:'start'}, {result:'skipped'}, {action:'command'}, {id:'c'}, {id:'practice'}, {id:'missing'},
  ]) assert.equal(await again.notify({...ready,...patch}),false);
  assert.equal(calls.length,0);
  assert.equal(await again.notify({...ready,name:'private',joinCode:'098765',command:'private',note:'private',error:token}),true);
  assert.equal(await again.notify({...ready,id:'b',action:'restore',result:'failed'}),true);
  assert.equal(calls[0].body.username,'Node GSC');
  assert.equal(calls[0].body.embeds[0].title,'Valheim · Server 1 · Ready · Confirmed');
  assert.equal(calls[0].body.embeds[0].footer.text,'Server activity');
  assert.deepEqual(calls[0].body.allowed_mentions,{parse:[]});
  assert.equal(calls[1].body.embeds[0].title,'West hall · Server restore');
  assert.ok(calls[1].body.embeds[0].description.includes('Failed'));
  assert.equal(calls[0].url,webhook+'?wait=true');
  assert.equal(calls[1].url,alternate+'?wait=true');
  assert.doesNotMatch(JSON.stringify(calls.map(r=>r.body)),/private|098765|fake_test_only_|fixture_only_/i);
  for (const action of ['backup','exit','mods']) assert.equal(await again.notify({...ready,action}),true);
  assert.equal(await again.notify({...ready,action:'modsAvailable',mods:['private-mod'],version:'private-version'}),true);
  assert.equal(calls.at(-1).body.embeds[0].title,'Server 1 · New mod versions available');
  assert.doesNotMatch(JSON.stringify(calls.at(-1).body),/private-mod|private-version/);
  const customOnly = again.save({...again.status(),clear:true});
  assert.equal(customOnly.configured,false);
  assert.equal(await again.notify(ready),false);
  assert.equal(await again.notify({...ready,id:'b'}),true);
  again.save({...customOnly,routes:{b:{mode:'inherit'}},enabled:false});
  assert.equal(again.status().routes.b,undefined);
});

test('untrusted destinations, template injection and stale edits are rejected without changing secrets', async t => {
  const {client,settings,calls,open} = fixture(t);
  const saved = client.save(settings);
  for (const patch of [
    {sender:'@everyone'}, {brand:'000000'}, {brand:'host.example'}, {sender:token},
    {titles:{ready:'{joinCode}'}}, {titles:{start:'{server}'.repeat(10)}}, {titles:{ready:'https://example.invalid'}},
    {events:[]}, {results:[]}, {events:['joinCode']}, {routes:{b:{mode:'custom',webhook:'no'}}},
    {routes:{c:{mode:'inherit',alias:'join code'}}}, {routes:{missing:{mode:'inherit'}}},
    {webhook:alternate+'?wait=false'}, {revision:-1},
  ]) {
    assert.throws(() => client.save({...saved,...patch}),err => err.expose && !err.message.includes(token));
  }
  assert.equal(calls.length,0);
  assert.equal(await open().notify(ready),true);
  assert.equal(calls[0].url,webhook+'?wait=true');
});

test('secret storage errors and corrupt settings stay disabled without leaking exceptions or overwriting data', async t => {
  const {client,settings,safeStorage,home,open,calls} = fixture(t);
  safeStorage.getSelectedStorageBackend = () => 'basic_text';
  assert.throws(() => client.save(settings), /Secure storage/);
  assert.equal(fs.readdirSync(home).length,0);
  delete safeStorage.getSelectedStorageBackend;
  client.save(settings);
  const file = path.join(home,'discord-alerts.dat');
  const encrypted = fs.readFileSync(file);
  safeStorage.encryptString = () => { throw new Error(webhook); };
  assert.throws(() => client.save(client.status()), err => err.expose && !err.message.includes(token));
  assert.deepEqual(fs.readFileSync(file),encrypted);
  safeStorage.isEncryptionAvailable = () => false;
  assert.equal(await client.notify(ready),false);
  assert.equal(open().enabled,false);
  safeStorage.isEncryptionAvailable = () => true;
  fs.writeFileSync(file,'invalid');
  const invalid = open();
  assert.equal(invalid.status().locked,true);
  assert.equal(await invalid.notify(ready),false);
  assert.throws(() => invalid.save(settings), /Secure storage/);
  assert.equal(fs.readFileSync(file,'utf8'),'invalid');
  assert.equal(calls.length,0);
});

test('linked settings cannot be saved, reset or used', t => {
  const {client,settings,home,open} = fixture(t);
  client.save(settings);
  const file = path.join(home,'discord-alerts.dat');
  fs.linkSync(file,path.join(home,'alias'));
  const invalid = open();
  assert.equal(invalid.enabled,false);
  assert.equal(invalid.status().locked,true);
  assert.throws(() => invalid.save({reset:true,revision:0}), /file access/);
  assert.equal(fs.lstatSync(file).nlink,2);
});

test('rate limit and rejected webhook block repeat sends and never expose provider errors', async t => {
  for (const [code,status] of [[429,'limited'],[404,'rejected']]) {
    const {client,calls,settings} = fixture(t,() => new Response(token,{status:code,headers:{'Retry-After':'30'}}));
    client.save(settings);
    assert.deepEqual(await Promise.all([client.notify(ready),client.notify(ready)]),[false,false]);
    assert.equal(calls.length,1);
    assert.equal(client.status().last.status,status);
    assert.ok(!JSON.stringify(client.status()).includes(token));
  }
});

test('disabling alerts cancels pending deliveries and drops queued work', async t => {
  const {client,settings,calls} = fixture(t,(_,options) => new Promise((resolve,reject) =>
    options.signal.addEventListener('abort',() => reject(new Error(webhook)),{once:true})));
  const saved = client.save(settings);
  const pending = [client.notify(ready),client.notify(ready)];
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.length,1);
  client.save({...saved,enabled:false});
  assert.deepEqual(await Promise.all(pending),[false,false]);
  assert.equal(client.status().last,null);
  assert.equal(calls.length,1);
});
