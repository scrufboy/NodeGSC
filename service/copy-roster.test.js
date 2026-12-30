'use strict';
// Inert fixtures only. No actual game, worker, OS probe or Electron process.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const {bridge,privateCopy} = require('./dashboard.cjs');
const {roster,coordinator} = require('./copy-roster.cjs');

function fixture(t) {
  const temp = fs.realpathSync.native(os.tmpdir());
  const base = fs.mkdtempSync(path.join(temp,'copy-dashboard-test-'));
  t.after(()=>{
    assert.equal(path.dirname(base),temp);
    assert.equal(fs.realpathSync.native(base),base);
    assert.match(path.basename(base),/^copy-dashboard-test-[a-z0-9]+$/i);
    fs.rmSync(base,{recursive:true,maxRetries:3});
  });
  const at = Math.floor(Date.now()/1000)*1000;
  const startedAt = new Date(at-60000).toISOString();
  const s={id:randomUUID(),pid:345,world:'Fixture',game:'valheim-crossplay',slots:10,revision:2,
    running:true,confirmed:true,players:null,startedAt,serviceManaged:true,blocked:false};
  const fleet={servers:[s],service:true,games:[{id:s.game,shutdown:'conpty'}]};
  const root=path.join(base,'fleet','instances',s.id);
  const image=path.join(root,'game','valheim_server.exe');
  const file=path.join(root,'game','BepInEx','config','lwc-ravens','scout.json');
  const statusFile=path.join(base,'status.json');
  const lock=path.join(root,'.lwc-process.lock');
  const request=path.join(base,'private','select.json');
  fs.mkdirSync(path.dirname(request));
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(image,'fixture');
  const nonce=randomUUID();
  const f={base,s,fleet,file,image,lock,request,clock:at,nonce,statusFile,allowed:true,probes:[],actions:[],confirmations:[]};
  const now=()=>f.clock;
  function save(file,doc,stamp=now()){
    fs.writeFileSync(file,JSON.stringify(doc));
    fs.utimesSync(file,stamp/1000,stamp/1000);
  }
  f.identity=(overrides={},pid=s.pid)=>fs.writeFileSync(lock,
    JSON.stringify({id:s.id,nonce,created:startedAt,...overrides})+'\n'+JSON.stringify({pid})+'\n');
  f.sample=(values={},time)=>save(file,{world:s.world,players:2,updated:Math.floor(now()/1000),
    session:'a'.repeat(32),list:['hidden-fixture-name'],...values},time);
  f.info=(values={},time)=>save(statusFile,{at:now(),owner:'node',
    discord:{supported:true,enabled:true,status:'sent',token:'hidden-fixture-token'},
    sync:{status:'synced',revision:8,notes:'hidden-fixture-notes'},...values},time);
  f.park=()=>{Object.assign(s,{running:false,confirmed:false,pid:null,startedAt:null});fs.unlinkSync(lock);};
  f.sample();f.identity();f.info();
  const options={now,probe:async meta=>{f.probes.push(meta);return f.allowed;},
    wait:async ms=>{assert.equal(ms,4800);f.clock+=5000;f.during?.();}};
  f.reader=()=>roster(base,options);
  f.local=async(method,...args)=>{
    if(method==='fleet')return fleet;
    if(method==='detail')return {logs:[]};
    if(method==='action'){f.actions.push(args[0]);return {id:s.id};}
    throw Error('Invalid call');
  };
  f.call=privateCopy(base,f.local,async owner=>{f.confirmations.push(owner);return f.confirm?.()??true;},options);
  f.invoke=bridge(f.call,()=>{},undefined,true);
  f.act=(action,extra={})=>f.invoke('action',{action,id:s.id,revision:s.revision,...extra});
  return f;
}

test('fresh copied roster reaches the fleet and server detail with only an aggregate count',async t=>{
  const f=fixture(t);
  const value=(await f.invoke('fleet')).value;
  assert.equal(value.servers[0].players,2);
  assert.equal(f.s.players,null);
  assert.equal(value.discord,true);
  assert.deepEqual(value.copyStatus.sync,{revision:8,status:'synced'});
  assert.deepEqual((await f.invoke('discord')).value,{enabled:true,supported:true,status:'sent'});
  const detail=(await f.invoke('detail',f.s.id)).value;
  assert.deepEqual(detail,{logs:[],players:2});
  assert.equal(f.probes.length,1);
  assert.equal(f.probes[0].pid,f.s.pid);
  assert.equal(f.probes[0].file,f.image);
  assert.equal(f.probes[0].started,Date.parse(f.s.startedAt));
  assert.doesNotMatch(JSON.stringify([value,detail]),/hidden-fixture|aaaaaaaaaaaa|lwc-ravens|\.exe/);
  f.clock+=4000;f.sample({players:0});
  assert.equal((await f.invoke('fleet')).value.servers[0].players,0);
  assert.equal((await f.invoke('detail',f.s.id)).value.players,0);
  f.clock+=16000;
  assert.equal((await f.invoke('fleet')).value.servers[0].players,null);
  assert.equal((await f.invoke('detail',f.s.id)).value.players,null);
});

test('stale, mismatched, future, corrupt and implausible scout reports do not imply zero players',async t=>{
  const f=fixture(t);
  for(const data of [{world:'other'},{players:-1},{players:11},{players:1.5},{players:'2'},
    {session:''},{session:123},{updated:f.clock/1000-16},{updated:f.clock/1000+2}]){
    f.sample(data);
    assert.equal((await f.reader().display(f.s)).players,null);
  }
  f.sample({},f.clock-16000);
  assert.equal((await f.reader().display(f.s)).players,null);
  fs.writeFileSync(f.file,'broken');
  assert.equal((await f.reader().display(f.s)).players,null);
  f.sample();
  const reader=f.reader();
  assert.equal((await reader.display(f.s)).players,2);
  f.clock+=4000;
  f.sample({session:'b'.repeat(32)});
  assert.equal((await reader.display(f.s)).players,null);
});

test('only a running confirmed matching PID, path, world and process lock can contribute',async t=>{
  const f=fixture(t);
  for(const patch of [{running:false},{confirmed:false},{stopping:true},{blocked:true},{pid:0},
    {pid:999},{archived:true},{id:'../other'},{startedAt:'invalid'},{startedAt:new Date(f.clock).toISOString()}]){
    assert.equal((await f.reader().display({...f.s,...patch})).players,null);
  }
  f.identity({id:randomUUID()});
  assert.equal((await f.reader().display(f.s)).players,null);
  f.identity();
  f.allowed=false;
  assert.equal((await f.reader().display(f.s)).players,null);
  f.allowed=true;
  for(const file of [f.file,f.lock,f.image]){
    const link=path.join(f.base,'alias');
    fs.linkSync(file,link);
    assert.equal((await f.reader().display(f.s)).players,null);
    fs.unlinkSync(link);
  }
  const dir=path.dirname(f.file),other=path.join(f.base,'other');
  fs.renameSync(dir,other);
  fs.symlinkSync(other,dir,process.platform==='win32'?'junction':'dir');
  try{assert.equal((await f.reader().display(f.s)).players,null);}
  finally{fs.unlinkSync(dir);fs.renameSync(other,dir);}
});

test('stop requires two independent advancing zero counts from one unchanged confirmed process',async t=>{
  const f=fixture(t);
  f.sample({players:0});
  await f.invoke('fleet');
  f.during=()=>f.sample({players:0});
  assert.equal((await f.act('stop')).value.id,f.s.id);
  assert.equal(f.probes.length,3);
  assert.deepEqual(f.actions.map(a=>a.action),['stop']);
});

test('stop is refused on joins, frozen reports, identity changes and stale or lost ownership',async t=>{
  for(const change of ['join','frozen','newSession','newLock','newPid','lostImage','revision','recentlyStopped']){
    const f=fixture(t);
    f.sample({players:0});
    await f.invoke('fleet');
    f.during=()=>{
      if(change==='frozen')return;
      f.sample({players:change==='join'?1:0,session:(change==='newSession'?'b':'a').repeat(32)});
      if(change==='newLock')f.identity({nonce:randomUUID()});
      if(change==='newPid'){f.s.pid++;f.identity();}
      if(change==='lostImage')f.allowed=false;
      if(change==='revision')f.s.revision++;
      if(change==='recentlyStopped')f.s.running=false;
    };
    assert.match((await f.act('stop')).error,/fresh empty/,change);
    assert.equal(f.actions.length,0);
  }
});

test('private statuses are allowlisted, timestamped and checked again at Start dispatch',async t=>{
  const f=fixture(t);
  f.park();
  await f.invoke('fleet');
  for(const wrong of [{owner:'windows'},{owner:'unknown'},{at:f.clock-90001},{at:f.clock+2000},
    {discord:{enabled:true,supported:true,status:'hidden-fixture-token'}},{sync:{status:'copying',revision:1}},
    {sync:{status:'conflict',revision:2}},{sync:{status:'blocked',revision:0}},{sync:{status:'synced',revision:-1}}]){
    f.info(wrong);
    assert.ok((await f.act('start')).error);
    const value=(await f.invoke('fleet')).value;
    assert.ok(value.servers[0].reason);
    assert.doesNotMatch(JSON.stringify(value),/hidden-fixture/);
  }
  f.info({},f.clock-91000);
  assert.equal(coordinator(f.base,()=>f.clock),null);
  fs.unlinkSync(f.statusFile);
  assert.ok((await f.act('start')).error);
  assert.equal(f.actions.length,0);
  f.info();
  assert.equal((await f.act('start')).value.id,f.s.id);
});

test('the private dashboard writes only the confirmed owner request after a fresh stopped check',async t=>{
  const f=fixture(t);
  f.park();
  const choose=()=>f.act('selectOwner',{owner:'windows',secret:'must not be retained'});
  assert.equal((await f.invoke('fleet')).value.canSelectOwner,true);
  f.confirm=()=>false;
  assert.equal((await choose()).value.cancelled,true);
  assert.equal(fs.existsSync(f.request),false);
  f.confirm=()=>true;
  assert.equal((await choose()).value.requested,true);
  assert.deepEqual(JSON.parse(fs.readFileSync(f.request,'utf8')),{owner:'windows',at:f.clock});
  assert.equal(fs.existsSync(f.request+'.tmp'),false);
  assert.ok((await choose()).error);
  assert.ok((await f.act('start')).error);
  assert.equal(f.actions.length,0);
  assert.deepEqual(f.confirmations,['windows','windows']);
});

test('ordinary service IPC rejects host selection, as do live games and races at confirmation',async t=>{
  const f=fixture(t);
  const body={action:'selectOwner',id:f.s.id,revision:f.s.revision,owner:'windows'};
  await f.invoke('fleet');
  assert.ok((await f.invoke('action',body)).error);
  assert.equal(f.confirmations.length,0);
  f.park();
  const normal=bridge(f.local,()=>{});
  assert.equal((await normal('fleet')).value.copyStatus,undefined);
  assert.ok((await normal('action',body)).error);
  assert.equal(f.actions.length,0);
  await f.invoke('fleet');
  f.confirm=()=>{f.fleet.host={external:[{name:'Valheim'}]};return true;};
  assert.ok((await f.invoke('action',body)).error);
  assert.equal(fs.existsSync(f.request),false);
  f.fleet.host=null;
  f.info({owner:'windows'});
  fs.unlinkSync(f.image);
  assert.equal((await f.invoke('fleet')).value.canSelectOwner,true);
  f.confirm=()=>{fs.writeFileSync(f.lock,'live');return true;};
  assert.ok((await f.act('selectOwner',{owner:'node'})).error);
  assert.equal(fs.existsSync(f.request),false);
});
