'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {createCopyAlerts} = require('./copy-alerts.cjs');

const server = {id:'fixture',name:'Keeper’s Realm',game:'valheim-crossplay'};
const link = ['https:', '', 'discord.com','api','webhooks','1'.repeat(18),'A'.repeat(50)].join('/');
const toggles = ['discordalert','autostartalert','autorestartalert','autoupdatealert','restartcrontabalert','crashalert'];
function fixture(t) {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'copy-alerts-')));
  const configFile = path.join(root,'fixture.cfg');
  t.after(() => {
    if (fs.existsSync(configFile)) fs.unlinkSync(configFile);
    fs.rmdirSync(root);
  });
  function configure(overrides = {}, extra = '') {
    const cfg = {...Object.fromEntries(toggles.map(k=>[k,'1'])),discordwebhook:link,...overrides};
    fs.writeFileSync(configFile,'\uFEFF'+Object.entries(cfg).map(([k,v])=>k+'="'+v+'"').join('\r\n')+'\r\n'+extra);
  }
  const calls = [];
  let code = 200, now = Date.UTC(2026,0,1);
  const events = [];
  const alerts = createCopyAlerts({configFile,fetchImpl:async (url,options) => {
    calls.push({url,options,body:JSON.parse(options.body)});
    if (code === 0) throw Error('Synthetic failure');
    return new Response('{}',{status:code});
  }});
  const push = (action,result='ok',fields={}) => {
    events.unshift({at:new Date(++now).toISOString(),id:server.id,action,result,...fields});
  };
  const poll = (input={}) => alerts.poll({now,events:structuredClone(events),owner:'node',server,ready:false,...input});
  configure();
  return {alerts,calls,configFile,configure,events,push,poll,fail(n){code=n;}};
}

test('baseline, startup, ready signal flicker, scheduled restart, and simultaneous polls never duplicate reports',async t=>{
  const f=fixture(t);
  f.push('backup'); f.push('start'); f.push('ready');
  assert.deepEqual(await f.poll({ready:true}),{supported:true,enabled:true,status:'idle'});
  await f.poll(); await f.poll({ready:true});
  assert.equal(f.calls.length,0);
  f.push('stop'); f.push('start');
  await f.poll();
  f.push('ready');
  await Promise.all([f.poll({ready:true}),f.poll({ready:true})]);
  assert.equal(f.calls.length,1);
  const {url,options,body}=f.calls[0];
  assert.equal(url,link+'?wait=true');
  assert.equal(options.redirect,'error');
  assert.equal(options.credentials,'omit');
  assert.deepEqual(body.allowed_mentions,{parse:[]});
  assert.equal(body.username,'Munin');
  assert.equal(body.embeds[0].title,"Keeper's Realm · World ready");
  f.push('restart','ok',{actor:'Schedule'});
  await f.poll({ready:true});
  await f.poll({ready:true});
  assert.equal(f.calls.length,2);
  assert.equal(f.alerts.status().status,'sent');
});

test('only enumerated copy events are forwarded, never activity text, player details or codes',async t=>{
  const f=fixture(t);
  await f.poll();
  for(const action of ['start','join','save','leave','chat','stop','restore','__proto__'])f.push(action);
  f.push('backup','ok',{id:'another'});
  f.push('update','skipped');
  f.push('backup','ok',{name:'IGNORED',actor:'PLAYER',note:'CODE 123456',password:'HIDDEN'});
  f.push('mods'); f.push('modsAvailable'); f.push('update'); f.push('exit','failed');
  f.push('start','failed');
  await f.poll({server:{...server,name:'@everyone join code 123456'}});
  assert.equal(f.calls.length,6);
  const bodies=JSON.stringify(f.calls.map(c=>c.body));
  assert.doesNotMatch(bodies,/IGNORED|PLAYER|CODE|123456|HIDDEN|@everyone|webhooks|another|fixture/i);
  assert.match(bodies,/Valheim realm/);
  assert.match(bodies,/Unexpected exit/);
  assert.match(bodies,/World backup/);
  assert.match(bodies,/Launch failed/);
  f.events.length=0;
  await f.poll();
  assert.equal(f.calls.length,6);
});

test('disabled, malformed, missing and Windows-owned records are consumed without replay',async t=>{
  const f=fixture(t);
  await f.poll();
  f.configure({discordalert:'0'});
  f.push('backup');
  assert.equal((await f.poll()).status,'disabled');
  f.configure({discordwebhook:'https://example.invalid/path'});
  f.push('update');
  assert.equal((await f.poll()).status,'rejected');
  f.configure({},'discordalert="0"');
  assert.equal((await f.poll()).status,'unavailable');
  fs.unlinkSync(f.configFile);
  assert.equal((await f.poll()).status,'unavailable');
  f.configure();
  f.push('mods'); await f.poll({owner:'windows'});
  await f.poll();
  assert.equal(f.calls.length,0);
  f.push('backup'); await f.poll();
  assert.equal(f.calls.length,1);
});

test('per-event gates filter startup, recovery, scheduled restart, failures and updates independently',async t=>{
  const f=fixture(t);
  f.configure(Object.fromEntries(toggles.slice(1).map(k=>[k,'0'])));
  await f.poll();
  for (const [action,actor] of [['start','Startup'],['restart','Recovery'],['restart','Schedule']]){
    f.push(action,'ok',{actor});await f.poll({ready:true});
  }
  f.push('exit','failed');f.push('update');f.push('modsAvailable');
  await f.poll();
  assert.equal(f.calls.length,0);
  f.configure({discordalert:'true'});
  await f.poll();
  assert.equal(f.calls.length,0);
  f.push('backup');await f.poll();
  assert.equal(f.calls.length,1);
});

test('same timestamp records retain distinct actions but repeated histories stay silent',async t=>{
  const f=fixture(t);
  await f.poll();
  f.push('backup');
  f.push('update','ok',{at:f.events[0].at});
  await f.poll();await f.poll();
  assert.equal(f.calls.length,2);
  f.push('mods','ok',{at:f.events[0].at});
  await f.poll();await f.poll();
  assert.equal(f.calls.length,3);
});

for (const [code,expected] of [[429,'limited'],[403,'rejected'],[500,'failed'],[0,'failed']]) {
  test('safe transport state '+code,async t=>{
    const f=fixture(t);
    await f.poll(); f.fail(code); f.push('backup');
    const result=await f.poll();
    assert.deepEqual(result,{supported:true,enabled:true,status:expected});
    assert.equal(JSON.stringify(f.alerts.status()).includes(link),false);
    f.push('mods');await f.poll();
    assert.equal(f.calls.length,[429,403].includes(code)?1:2);
  });
}
