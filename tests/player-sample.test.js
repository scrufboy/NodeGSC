'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const {EventEmitter}=require('node:events');
const {PassThrough}=require('node:stream');
const games=require('../engine/games');
const supervisor=require('../engine/supervisor');
const terminal=require('../engine/terminal');
const status=require('../engine/srcds-status');
const close=require('../engine/hlds-close');

const windows={skip:process.platform!=='win32'};

function gate(){
  const entered=Promise.withResolvers(),resume=Promise.withResolvers();
  return {entered:entered.promise,release:resume.resolve,wait:()=>{entered.resolve();return resume.promise;}};
}

// Use the real manager and supervisor. Substitute only the OS, console and UDP
// boundaries. The synthetic child has no executable, socket or actual PID.
async function fixture(t){
  const parent=fs.realpathSync.native(process.cwd());
  const home=fs.mkdtempSync(path.join(parent,'qa-player-sample-'));
  const child=Object.assign(new EventEmitter(),{
    pid:process.pid+15,stdout:new PassThrough(),stderr:new PassThrough(),
  });
  const hooks={udp:()=>null,native:()=>0,quit:()=>{}};
  const create=supervisor.createSupervisor;
  let attached;
  t.mock.method(supervisor,'createSupervisor',options=>{
    attached=create(options);
    t.mock.method(attached,'sampleUsage',async()=>({}));
    return attached;
  });
  t.mock.method(terminal,'spawnTerminal',()=>{
    queueMicrotask(()=>child.emit('spawn'));
    return child;
  });
  const query=t.mock.method(games,'queryPlayers',async()=>hooks.udp());
  const native=t.mock.method(status,'readSrcdsPlayers',async()=>hooks.native());
  const quit=t.mock.method(close,'requestSrcdsClose',async()=>{
    await hooks.quit();
    child.emit('close',0,null);
  });
  const modulePath=require.resolve('../engine/manager');
  const previous=require.cache[modulePath];
  delete require.cache[modulePath];
  const {createManager}=require(modulePath);
  if(previous)require.cache[modulePath]=previous;
  else delete require.cache[modulePath];
  const manager=await createManager({home,read:()=>null,write:async()=>{},live:true,timers:false,
    credentials:()=>null,discord:{enabled:false}});
  t.after(async()=>{
    hooks.quit=()=>{};
    await manager.close();
    assert.equal(path.dirname(home),parent);
    assert.equal(fs.realpathSync.native(home),home);
    fs.rmSync(home,{recursive:true,maxRetries:3});
  });
  const server={game:'hl2dm',name:'Local',world:'Sample',port:39014,slots:2,backupOnStop:false};
  const {id}=await manager.act({action:'create',...server});
  const root=path.join(home,'instances',id),cwd=path.join(root,'game');
  await attached.start(id,{cwd,lockRoot:root,file:path.join(cwd,'srcds.exe'),stopSignal:'CONPTY_QUIT',
    stopLine:'quit',srcds:{name:server.name,map:'dm_lockdown',port:server.port,slots:server.slots}});
  const row=()=>manager.fleet().servers[0];
  const ready=()=>manager.fleet().events.filter(event=>event.action==='ready');
  return {manager,id,row,ready,hooks,query,native,quit};
}

test('a newer A2S sample invalidates the prior console count, including zero',windows,async t=>{
  const {manager,row,ready,hooks,native}=await fixture(t);
  await manager.sample();
  assert.equal(row().players,0);
  assert.equal(row().responding,true);
  await manager.sample();
  assert.equal(native.mock.callCount(),1);
  hooks.udp=()=>2;
  await manager.sample();
  assert.equal(row().players,2);
  hooks.udp=()=>null;
  hooks.native=()=>1;
  await manager.sample();
  assert.equal(native.mock.callCount(),2);
  assert.equal(row().players,1);
  assert.equal(ready().length,1);
});

test('a delayed UDP reply during stop cannot post a ready event or count',windows,async t=>{
  const {manager,id,hooks,row,ready,query}=await fixture(t);
  const udp=gate(),quit=gate();
  hooks.udp=udp.wait;
  hooks.quit=quit.wait;
  const pending=manager.sample();
  await udp.entered;
  const stopping=manager.act({action:'stop',id});
  await quit.entered;
  try {
    udp.release(0);
    await pending;
    await manager.sample();
    assert.equal(query.mock.callCount(),1);
    assert.equal(row().players,null);
    assert.equal(ready().length,0);
  } finally {quit.release();await stopping;}
});

test('closing waits for an in-flight console read and discards its result',windows,async t=>{
  const {manager,hooks,row,ready,quit}=await fixture(t);
  const probe=gate();
  hooks.native=probe.wait;
  const pending=manager.sample();
  await probe.entered;
  const closing=manager.close();
  assert.equal(row().stopping,true);
  assert.equal(quit.mock.callCount(),0);
  probe.release(0);
  await Promise.all([pending,closing]);
  assert.equal(quit.mock.callCount(),1);
  assert.equal(ready().length,0);
  assert.equal(row().players,null);
});
