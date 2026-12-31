'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createManager,nextTime} = require('../engine/manager');
const config = {game:'practice',name:'Birch Grove',world:'Birch',port:27015,slots:12};
async function fixture(t){
  const home=fs.mkdtempSync(path.join(process.cwd(),'qa-'));
  let state, fail=false;
  const opts={home,read:()=>structuredClone(state),write:data=>{
    if(fail){fail=false;throw Error('simulated write failure');}
    state=structuredClone(data);
  },timers:false};
  const m=await createManager(opts);
  t.after(async()=>{await m.close();if(path.dirname(home)===process.cwd()&&fs.realpathSync.native(home)===home)fs.rmSync(home,{recursive:true,force:true,maxRetries:3});});
  return {m,opts,home,failNext:()=>{fail=true;}};
}
test('Rising World network approval is per server, explicit, durable and revocable',async t=>{
  const {m,opts,failNext}=await fixture(t);
  const input={...config,game:'risingworld',port:44214,slots:4,autoStart:true};
  const create={action:'create',...input};
  for(const allowRisingWorldNetwork of [1,'true',null,[],{}])
    await assert.rejects(m.act({...create,allowRisingWorldNetwork}),/Invalid Rising World/);
  await assert.rejects(m.act({...create,allowRisingWorldNetwork:true},'Discord'),/desktop server settings/);
  await assert.rejects(m.act({...create,game:'practice',allowRisingWorldNetwork:true}),/only for Rising World/);
  const {id}=await m.act(create,'Desktop');
  const edit={action:'edit',...input,id};
  const current=()=>m.fleet().servers.find(s=>s.id===id);
  assert.equal(current().allowRisingWorldNetwork,false);
  for(const actor of ['Startup','Schedule','Discord','Owner','Desktop']){
    for(const action of ['start','restart']){
      await assert.rejects(m.act({action,id},actor),/allow external networking/);
      await assert.rejects(m.act({action,id,allowRisingWorldNetwork:true},actor),/desktop server settings/);
    }
  }
  await assert.rejects(m.act({...edit,allowRisingWorldNetwork:true},'Startup'),/desktop server settings/);
  await assert.rejects(m.act({action:'policy',id,allowRisingWorldNetwork:true},'Desktop'),/desktop server settings/);
  const revision=current().revision;
  failNext();
  await assert.rejects(m.act({...edit,allowRisingWorldNetwork:true},'Desktop'));
  assert.equal(current().allowRisingWorldNetwork,false);
  await m.act({...edit,allowRisingWorldNetwork:true,revision},'Desktop');
  await m.act({...edit,name:'Renamed server'});
  await m.act({action:'policy',id,backupSchedule:'0 12 * * *'});
  assert.equal(current().allowRisingWorldNetwork,true);
  await assert.rejects(m.act({...edit,allowRisingWorldNetwork:false,revision}),/Settings changed/);
  const peer=await m.act({...create,port:44220,name:'Other server'});
  assert.equal(m.fleet().servers.find(s=>s.id===peer.id).allowRisingWorldNetwork,false);
  await m.close();
  const again=await createManager(opts);
  try {
    assert.equal(again.fleet().servers.find(s=>s.id===id).allowRisingWorldNetwork,true);
    await again.act({...edit,allowRisingWorldNetwork:false},'Desktop');
    await assert.rejects(again.act({action:'start',id},'Startup'),/allow external networking/);
  } finally { await again.close(); }
  const old=opts.read();
  delete old.servers[0].allowRisingWorldNetwork;
  old.servers[1].allowRisingWorldNetwork='true';
  const legacy=await createManager({...opts,read:()=>old});
  try {
    assert.ok(legacy.fleet().servers.every(s=>s.allowRisingWorldNetwork===false&&s.autoStart));
  } finally {await legacy.close();}
});

test('each restart reports its own backup even when an older snapshot still exists',async t=>{
  const {m,opts}=await fixture(t);
  const {id}=await m.act({action:'create',...config});
  const row=()=>m.fleet().servers[0];
  await m.act({action:'start',id});
  await m.act({action:'restart',id});
  assert.equal(row().restartBackup.outcome,'verified');
  const previous=row().latest;
  const storage=require('../engine/storage');
  const mock=t.mock.method(storage,'backup',async()=>{throw new Error('synthetic archive failure');});
  await assert.rejects(m.act({action:'restart',id}));
  mock.mock.restore();
  assert.equal(row().running,false);
  assert.equal(row().latest,previous);
  assert.equal(row().restartBackup.outcome,'failed');
  assert.equal(opts.read().servers[0].restartBackup.outcome,'failed');
  assert.equal((await m.detail(id)).backups.length,1);
  await m.act({action:'edit',...config,id,backupOnStop:false});
  await m.act({action:'start',id});
  await m.act({action:'restart',id});
  assert.equal(row().restartBackup.outcome,'disabled');
  assert.equal(row().latest,previous);
  await m.act({action:'stop',id});
  const reopened=await createManager(opts);
  try{assert.equal(reopened.fleet().servers[0].restartBackup.outcome,'disabled');}
  finally{await reopened.close();}
});

test('restart waits for the durable interruption marker before stopping',async t=>{
  const {m,failNext}=await fixture(t);
  const {id}=await m.act({action:'create',...config});
  await m.act({action:'start',id});
  const pid=m.fleet().servers[0].pid;
  failNext();
  await assert.rejects(m.act({action:'restart',id}));
  assert.equal(m.fleet().servers[0].pid,pid);
  assert.equal(m.fleet().servers[0].restartBackup.outcome,'skipped');
});

test('concurrent detail requests share one scan, failures never poison retries',async t=>{
  const {m}=await fixture(t);
  const {id}=await m.act({action:'create',...config});
  const storage=require('../engine/storage');
  const fn=t.mock.method(storage,'listBackups',async()=>{throw Error('transient');});
  await Promise.all([assert.rejects(m.detail(id),/transient/),assert.rejects(m.detail(id),/transient/)]);
  assert.equal(fn.mock.callCount(),1);
  fn.mock.restore();
  assert.deepEqual((await m.detail(id)).backups,[]);
});

test('local Zomboid mode persists across edits, scheduling and manager reload',async t=>{
  const {m,opts}=await fixture(t);
  const z={...config,game:'zomboid',slots:1,port:16261};
  const {id}=await m.act({action:'create',...z,zomboidMode:'loopback'});
  await m.act({action:'edit',...z,id,name:'New name'});
  await m.act({action:'policy',id,backupSchedule:'0 8 * * *',zomboidMode:'steam'});
  assert.equal(m.fleet().servers[0].zomboidMode,'loopback');
  await assert.rejects(m.act({action:'edit',...z,id,zomboidMode:'steam'}),/new instance/);
  await assert.rejects(m.act({action:'edit',...z,id,slots:2}),/one slot/);
  await m.close();
  const again=await createManager(opts);
  try { assert.equal(again.fleet().servers[0].zomboidMode,'loopback'); }
  finally { await again.close(); }
});
test('Zomboid defaults to Steam for legacy instances and rejects unknown modes',async t=>{
  const {m,opts}=await fixture(t);
  const z={...config,game:'zomboid',port:16261,slots:1};
  for (const zomboidMode of ['lan','',null,true,{},['loopback']]) {
    await assert.rejects(m.act({action:'create',...z,zomboidMode}),/hosting mode/);
  }
  await assert.rejects(m.act({action:'create',...config,zomboidMode:'loopback'}),/only available/);
  const {id}=await m.act({action:'create',...z});
  assert.equal(m.fleet().servers[0].zomboidMode,'steam');
  await assert.rejects(m.act({action:'edit',...z,id,zomboidMode:'loopback'}),/new instance/);
  await m.close();
  const data=opts.read();
  data.servers[0].zomboidMode='bad';
  await assert.rejects(createManager({...opts,read:()=>data}),/hosting mode/);
  delete data.servers[0].zomboidMode;
  const legacy=await createManager({...opts,read:()=>data});
  try { assert.equal(legacy.fleet().servers[0].zomboidMode,'steam'); }
  finally { await legacy.close(); }
});
test('create, start, save, scheduled restart, inspect, stop, restore and persist',async t=>{
  const {m,opts,home}=await fixture(t);
  const {id}=await m.act({action:'create',...config,schedule:'0 6 * * *'});
  const server=()=>m.fleet().servers[0];
  await m.act({action:'start',id});
  const pid=server().pid;
  assert.ok(pid);
  await assert.rejects(m.act({action:'backup',id}),/Stop/);
  await m.act({action:'command',id,line:'save'});
  const next=server().next;
  await m.tick(new Date(next));
  for(let i=0;i<200&&server().task;i++) await new Promise(r=>setTimeout(r,100));
  assert.notEqual(server().pid,pid);
  assert.equal(server().running,true);
  assert.notEqual(server().next,next);
  const snap=(await m.detail(id)).backups[0];
  assert.ok(snap.files);
  await m.tick(new Date(next));
  assert.equal((await m.detail(id)).backups.length,1);
  await m.act({action:'stop',id});
  await m.act({action:'restore',id,name:snap.name});
  assert.equal(JSON.parse(fs.readFileSync(path.join(home,'instances',id,'data','practice-world.json'))).saves,3);
  await m.act({action:'archive',id});
  await assert.rejects(m.act({action:'start',id}));
  await m.act({action:'recover',id});
  const reopened=await createManager(opts);
  assert.equal(reopened.fleet().servers[0].id,id);
  assert.equal((await reopened.detail(id)).backups.length,3);
  await reopened.close();
});
test('overlap, stale edit, credential, path, and practice gates',async t=>{
  const {m}=await fixture(t);
  const {id}=await m.act({action:'create',...config});
  await assert.rejects(m.act({action:'create',...config,name:'Another',port:27016}),/port pair/);
  await assert.rejects(m.act({action:'edit',...config,id,revision:0}),/changed/);
  await assert.rejects(m.act({action:'create',...config,world:'../'}));
  await assert.rejects(m.act({action:'command',id,line:'quit'}));
  await assert.rejects(m.detail('../../'));
  const native=await m.act({action:'create',...config,name:'Native',port:2456,game:'valheim'});
  for(const action of ['start','install','update','backup']) await assert.rejects(m.act({action,id:native.id}),/practice mode/);
  await assert.rejects(m.act({action:'edit',...config,id,schedule:'0 5 * * *',backupOnStop:false}));
  assert.throws(()=>nextTime('* * * * *'));
  assert.throws(()=>nextTime('0 28 * * *'));
  assert.equal(new Date(nextTime('0 8 * * *')).getHours(),8);
});

test('installed Steam saves can be backed up and restored locally after losing SteamCMD',async t=>{
  const {m,opts,home}=await fixture(t);
  const {id}=await m.act({action:'create',...config,game:'valheim',slots:10});
  const root=path.join(home,'instances',id);
  const save=path.join(root,'data','island.db');
  fs.writeFileSync(save,'first');
  assert.equal(m.fleet().servers[0].offlineRecovery,false);
  await assert.rejects(m.act({action:'backup',id},'Desktop'),/practice mode/);
  m.connectSteam('fixture');
  fs.writeFileSync(path.join(root,'game','valheim_server.exe'),'synthetic inventory only');
  await require('../engine/storage').markStock(root,{profile:'valheim'});
  assert.equal(m.fleet().servers[0].offlineRecovery,false);
  await m.close();

  const again=await createManager({...opts,credentials:()=>null});
  const row=()=>again.fleet().servers[0];
  try {
    assert.equal(again.fleet().live,false);
    assert.equal(row().offlineRecovery,true);
    for(const action of ['install','update','start','restart'])
      await assert.rejects(again.act({action,id},'Desktop'),/practice mode/);
    for(const actor of ['Schedule','Discord','Startup'])
      await assert.rejects(again.act({action:'backup',id},actor),/practice mode/);
    await again.act({action:'backup',id},'Desktop');
    const {backups,zips}=await again.detail(id);
    assert.equal(zips.length,1);
    assert.equal(backups.length,1);
    const restore={id,action:'restore',name:backups[0].name};
    fs.writeFileSync(save,'second');
    await assert.rejects(again.act(restore,'Discord'),/practice mode/);
    for(const marker of ['.lwc-process.lock','.lwc-switch']){
      const file=path.join(root,marker);
      fs.writeFileSync(file,'unresolved');
      assert.equal(row().offlineRecovery,false);
      await assert.rejects(again.act(restore,'Desktop'),/lock/);
      await assert.rejects(again.act({action:'backup',id},'Desktop'),/lock/);
      assert.equal(fs.readFileSync(save,'utf8'),'second');
      fs.unlinkSync(file);
    }
    await again.act(restore,'Desktop');
    assert.equal(fs.readFileSync(save,'utf8'),'first');
    assert.equal((await again.detail(id)).backups.length,2);
    await again.act({action:'archive',id});
    assert.equal(row().offlineRecovery,false);
    await assert.rejects(again.act(restore,'Desktop'),/archived/);
    await again.act({action:'recover',id});
    fs.unlinkSync(path.join(root,'game','.lwc-stock.json'));
    assert.equal(row().offlineRecovery,false);
    await assert.rejects(again.act(restore,'Desktop'),/practice mode/);
    assert.equal(again.fleet().live,false);
  } finally {await again.close();}
});

test('failed settings and policy writes stay out of memory and later commits',async t=>{
  const {m,opts,home,failNext}=await fixture(t);
  failNext();
  await assert.rejects(m.act({action:'create',...config}));
  assert.deepEqual(fs.readdirSync(path.join(home,'instances')),[]);
  const {id}=await m.act({action:'create',...config});
  for(const action of ['edit','policy','archive']){
    failNext();
    const failed=m.act({...config,id,action,name:'Changed',backupOnStop:false});
    const other=m.act({action:'create',...config,name:action,port:28000+m.fleet().servers.length*2});
    await Promise.all([assert.rejects(failed),other]);
    const s=m.fleet().servers[0];
    assert.equal(s.name,config.name);
    assert.equal(s.backupOnStop,true);
    assert.equal(s.revision,1);
    assert.ok(!s.archived);
    assert.deepEqual(opts.read().events.filter(e=>e.action===action).map(e=>e.result),['failed']);
  }
  await m.close();
  const reopened=await createManager(opts);
  assert.deepEqual(reopened.fleet().servers,m.fleet().servers);
  await reopened.close();
});

test('failed schedule cursor retries once and does not block another due server',async t=>{
  const {m,opts,failNext}=await fixture(t);
  const create={action:'create',...config,schedule:'0 6 * * *'};
  const {id}=await m.act(create);
  await m.act({...create,name:'Second',port:27019});
  await m.act({action:'start',id});
  const server=()=>m.fleet().servers[0];
  const {pid,next}=server();
  failNext();
  await m.tick(new Date(next));
  assert.equal(server().pid,pid);
  assert.equal(server().next,next);
  assert.equal(opts.read().servers[0].next,next);
  assert.notEqual(opts.read().servers[1].next,next);
  assert.equal(opts.read().servers[1].restartBackup.outcome,'deferred');
  assert.ok(m.fleet().events.some(e=>e.id===id && e.actor==='Schedule' && e.result==='failed'));
  await m.tick(new Date(next));
  for(let i=0;i<200&&server().task;i++)await new Promise(r=>setTimeout(r,100));
  assert.equal(server().running,true);
  assert.notEqual(server().pid,pid);
  await m.tick(new Date(next));
  assert.equal((await m.detail(id)).backups.length,1);
  assert.equal(m.fleet().events.filter(e=>e.action==='restart'&&e.result==='ok').length,1);
});

test('direct close honors individual backup policies and retries a blocked stop',async t=>{
  const {m,home}=await fixture(t);
  const first=await m.act({action:'create',...config});
  const second=await m.act({action:'create',...config,port:27020,name:'Second',backupOnStop:false});
  await Promise.all([first,second].map(({id})=>m.act({action:'start',id})));
  const marker=path.join(home,'instances',second.id,'.lwc-switch');
  fs.mkdirSync(marker);
  try{
    await assert.rejects(m.close(),AggregateError);
    assert.deepEqual(m.fleet().servers.map(s=>s.running),[false,true]);
  }finally{fs.rmdirSync(marker);}
  await Promise.all([m.close(),m.close()]);
  assert.equal((await m.detail(first.id)).backups.length,1);
  assert.equal((await m.detail(second.id)).backups.length,0);
  assert.equal(m.fleet().events.filter(e=>e.action==='stop'&&e.result==='ok'&&e.actor==='Exit').length,2);
  assert.ok(m.fleet().servers.every(s=>!s.running&&!s.blocked));
});

test('Unturned enforces 24 slots and restores healthy saves beside a bad manifest',async t=>{
  const {m,home}=await fixture(t);
  const create={action:'create',...config,game:'unturned',slots:24};
  await assert.rejects(m.act({...create,slots:25}),/24 slots/);
  const {id}=await m.act(create);
  await assert.rejects(m.act({...create,action:'edit',id,slots:25}),/24 slots/);
  m.connectSteam('fixture');
  const root=path.join(home,'instances',id);
  const game=path.join(root,'game');
  const save=path.join(game,'Servers','level.dat');
  fs.writeFileSync(path.join(game,process.platform==='win32'?'Unturned.exe':'Unturned_Headless.x86_64'),'fixture');
  fs.mkdirSync(path.dirname(save));
  fs.writeFileSync(save,'one');
  await m.act({action:'backup',id});
  const [good]=(await m.detail(id)).backups;
  fs.writeFileSync(save,'two');
  await m.act({action:'backup',id});
  const bad=fs.readdirSync(path.join(root,'backups')).find(n=>n!==good.name && /^\d{17}-/.test(n));
  const manifest=path.join(root,'backups',bad,'manifest.json');
  fs.writeFileSync(manifest,'broken');
  const rows=(await m.detail(id)).backups;
  assert.deepEqual(rows.find(b=>b.name===bad),{name:bad,invalid:true});
  await assert.rejects(m.act({action:'restore',id,name:bad}),/existing backup/);
  await m.act({action:'restore',id,name:good.name});
  assert.equal(fs.readFileSync(save,'utf8'),'one');
  assert.equal(fs.readFileSync(manifest,'utf8'),'broken');
  assert.deepEqual(fs.readdirSync(path.join(root,'data')),[]);
});

test('backup on start creates the verified archive before launching a stopped instance',async t=>{
  const {m}=await fixture(t);
  const {id}=await m.act({...config,action:'create',backupOnStart:true,backupOnStop:false});
  await m.act({action:'start',id});
  const {events}=m.fleet();
  assert.deepEqual(events.slice(0,2).map(e=>e.action),['start','backup']);
  await m.act({action:'stop',id});
  assert.equal((await m.detail(id)).backups.length,1);
});
