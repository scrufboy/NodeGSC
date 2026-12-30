'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { mode } = require('../engine/zomboid');
const { profiles, buildLaunch } = require('../engine/games');
const { auditProfile } = require('../engine/profile-audit');
const catalogue = require('../engine/builtins.json');

const local = { game:'zomboid', world:'Synthetic', name:'No clients', slots:1, port:30955, zomboidMode:'loopback' };
const secret = 'SyntheticOnly123';
const windows = { skip:process.platform!=='win32' || process.arch!=='x64' };
function fixture(t) {
  const base = fs.realpathSync.native(__dirname);
  const root = fs.mkdtempSync(path.join(base,'zomboid-fixture-'));
  t.after(() => {
    assert.equal(path.dirname(root),base);
    assert.match(path.basename(root),/^zomboid-fixture-[a-z0-9]{6}$/i);
    assert.equal(fs.realpathSync.native(root),root);
    assert.ok(fs.lstatSync(root).isDirectory());
    fs.rmSync(root,{recursive:true,maxRetries:3});
  });
  const data = path.join(root,'data');
  fs.mkdirSync(data);
  const def = profiles.find(p => p.id === local.game);
  for (const name of [def.executable[process.platform], 'java/projectzomboid.jar', 'natives/ZNetNoSteam64.dll']) {
    const target = path.join(root,'game',name);
    fs.mkdirSync(path.dirname(target),{recursive:true});
    fs.writeFileSync(target,'fixture',{mode:0o700});
  }
  const run = patch => buildLaunch(root,{...local,...patch},secret);
  return { data, root, run, ini:path.join(data,'Server',local.world+'.ini') };
}

test('Project Zomboid modes are exact and existing Steam instances retain their JVM and settings', async t => {
  const {run,ini,data} = fixture(t);
  assert.equal(mode(undefined),'steam');
  for (const invalid of [null, false, 1, '', ' steam', 'Loopback', '127.0.0.1', '-nosteam', ['steam'], {}]) {
    await assert.rejects(run({zomboidMode:invalid}),/hosting mode/);
  }
  assert.deepEqual(fs.readdirSync(data),[]);
  const plan = await run({zomboidMode:undefined,slots:16});
  assert.equal(plan.stopLine,'quit');
  assert.ok(plan.args.includes('-Dzomboid.steam=1') && plan.args.includes('-Xmx8g'));
  assert.ok(!plan.args.includes('-nosteam') && !plan.args.includes('-ip'));
  fs.appendFileSync(ini,'DiscordEnable=true\r\n');
  const before = fs.readFileSync(ini);
  assert.deepEqual(await run({zomboidMode:'steam',slots:16}),plan);
  assert.deepEqual(fs.readFileSync(ini),before);
  if (!windows.skip) await assert.rejects(run(),/separate instances/);
});

test('both bundled codes use the same private Windows launch path without overrides', windows, async t => {
  const {run,ini,data} = fixture(t);
  const plans = [];
  for (const code of ['ProjectZomboid','ProjectZomboid42']) {
    const item = catalogue.find(p=>p.code===code);
    plans.push(await run({game:auditProfile(item).adapter}));
  }
  const [plan,other] = plans;
  assert.deepEqual(plan,other);
  assert.equal(plan.stopLine,'quit');
  assert.deepEqual(plan.args.slice(-3),['-nosteam','-ip','127.0.0.1']);
  assert.ok(plan.args.includes('-Dzomboid.steam=0') && !plan.args.includes('-Dzomboid.steam=1'));
  assert.ok(plan.args.includes('-Xmx2g') && plan.args.includes('-Djava.net.preferIPv4Stack=true'));
  assert.equal(plan.args.filter(a=>a==='-ip').length,1);
  assert.ok(plan.redact.includes(secret));
  assert.equal(plan.env.USERPROFILE,path.join(data,'LocalRuntime'));
  assert.ok(Object.values(plan.env).every(v=>v===plan.env.USERPROFILE));
  assert.ok(!fs.readFileSync(ini,'utf8').includes(secret));
  for (const value of [undefined,'steam']) await assert.rejects(run({zomboidMode:value}),/separate instances/);
});

test('local worlds refuse ambiguous settings and never overwrite the protected file', windows, async t => {
  const {run,ini} = fixture(t);
  await run();
  const initial = fs.readFileSync(ini,'utf8');
  for (const unsafe of ['Open=true','Public=true','UPnP=true','RCONPassword=private','DiscordEnable=true',
    'Mods=extra','WorkshopItems=1','DefaultPort=30959','UDPPort=30962','MaxPlayers=9']) {
    const key = unsafe.split('=')[0];
    const changed = initial.replace(new RegExp(key+'=[^\\r\\n]*'),unsafe);
    assert.notEqual(changed,initial);
    fs.writeFileSync(ini,changed);
    await assert.rejects(run(),/server INI/);
    assert.equal(fs.readFileSync(ini,'utf8'),changed);
  }
  fs.writeFileSync(ini,initial+' open=true\r\n');
  await assert.rejects(run(),/server INI/);
  fs.writeFileSync(ini,initial.replace('Public=false',''));
  await assert.rejects(run(),/server INI/);
});

test('local mode verifies single-player capacity and native dependencies before touching data', windows, async t => {
  const {root,run,data} = fixture(t);
  await assert.rejects(run({slots:2}),/one player/);
  const dll = path.join(root,'game','natives','ZNetNoSteam64.dll');
  fs.truncateSync(dll);
  await assert.rejects(run(),/non-Steam runtime/);
  assert.deepEqual(fs.readdirSync(data),[]);
  fs.writeFileSync(dll,'fixture');
  fs.writeFileSync(path.join(data,'.zomboid-loopback'),'corrupt');
  await assert.rejects(run(),/separate instances/);
  await assert.rejects(run({zomboidMode:'steam'}),/separate instances/);
});
