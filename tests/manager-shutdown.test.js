'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const games=require('../engine/games');
const installer=require('../engine/installer');
const storage=require('../engine/storage');
const supervisor=require('../engine/supervisor');
const zip=require('../engine/zip');

// A gate marks the exact point reached, without timing assumptions or sleeps.
function gate(){
  const entered=Promise.withResolvers(), resume=Promise.withResolvers();
  return {entered:entered.promise,release:resume.resolve,
    wait:()=>{entered.resolve();return resume.promise;}};
}
async function fixture(t){
  const home=fs.mkdtempSync(path.join(process.cwd(),'qa-shutdown-'));
  t.after(()=>{
    if(path.dirname(home)===process.cwd()&&fs.realpathSync.native(home)===home)
      fs.rmSync(home,{recursive:true,force:true,maxRetries:3});
  });
  const active=new Set(), events=[];
  const hooks={};
  const fake={
    status:id=>({running:active.has(id),pid:active.has(id)?123:null}),
    start:async id=>{events.push(['start',id]);active.add(id);},
    stop:async id=>{events.push(['stop',id]);await hooks.stop?.(id);active.delete(id);},
    shutdown:async()=>{assert.equal(active.size,0);events.push(['closed']);},
  };
  t.mock.method(supervisor,'createSupervisor',()=>fake);
  t.mock.method(games,'buildLaunch',async()=>({}));
  t.mock.method(games,'checkPorts',async()=>hooks.ports?.());
  t.mock.method(installer,'ready',()=>true);
  t.mock.method(installer,'install',async({root})=>{
    events.push(['install',path.basename(root)]);await hooks.install?.();
  });
  t.mock.method(storage,'backup',async root=>{
    const id=path.basename(root);
    assert.equal(active.has(id),false);
    events.push(['backup',id]);await hooks.backup?.();
    return {createdAt:new Date().toISOString()};
  });
  t.mock.method(zip,'writeZip',async root=>{events.push(['zip',path.basename(root)]);return {name:'fixture.zip'};});
  // Capture the injected imports only for this manager. No real process or network.
  const file=require.resolve('../engine/manager');
  const previous=require.cache[file];
  delete require.cache[file];
  const {createManager}=require(file);
  if(previous)require.cache[file]=previous;
  else delete require.cache[file];
  const m=await createManager({home,read:()=>null,write:async()=>{},live:true,timers:false,
    credentials:()=> 'fixture',steam:'fixture',verifySteam:async()=>{await hooks.verify?.();return true;}});
  let index=0;
  async function add(values={}){
    index++;
    const {id}=await m.act({action:'create',game:'zomboid',name:'Server '+index,world:'Test',
      port:18000+index*4,slots:10,autoStart:true,...values});
    return id;
  }
  return {m,active,add,events,hooks};
}

test('an unrelated Steam update cannot delay stops or let close abandon work',async t=>{
  const {m,active,add,events,hooks}=await fixture(t);
  const a=await add(), b=await add({backupOnStop:false}), c=await add();
  active.add(a);active.add(b);
  const installerGate=gate(), stopGate=gate();
  hooks.install=installerGate.wait;
  hooks.stop=id=>id===a?stopGate.wait():undefined;
  const update=m.act({action:'update',id:c});
  await installerGate.entered;
  const closing=m.close();
  assert.equal(m.close(),closing);
  try{
    assert.deepEqual(events,[['install',c],['stop',a],['stop',b]]);
    await assert.rejects(m.act({action:'start',id:c}),/closing/);
    assert.equal(active.has(b),false);
    assert.equal(active.has(a),true);
  }finally{stopGate.release();installerGate.release();}
  await Promise.all([closing,update]);
  assert.deepEqual(events.slice(3),[['backup',a],['zip',a],['closed']]);
  assert.equal(m.busy(),false);
});

test('shutdown during a scheduled restart preserves the ZIP and skips update and relaunch',async t=>{
  const {m,active,add,events,hooks}=await fixture(t);
  const id=await add({schedule:'0 4 * * *',updateOnRestart:true});
  active.add(id);
  const save=gate();
  hooks.backup=save.wait;
  const operation=m.act({action:'restart',id},'Schedule');
  await save.entered;
  const closing=m.close();
  save.release();
  await Promise.all([operation,closing]);
  assert.deepEqual(events,[['stop',id],['backup',id],['zip',id],['closed']]);
  assert.ok(m.fleet().events.some(e=>e.action==='restart'&&e.result==='skipped'));
});

test('a committed scheduled update can finish without a fresh launch during exit',async t=>{
  const {m,active,add,events,hooks}=await fixture(t);
  const id=await add({schedule:'0 4 * * *',updateOnRestart:true});
  active.add(id);
  const stage=gate();
  hooks.install=stage.wait;
  const operation=m.act({action:'restart',id},'Schedule');
  await stage.entered;
  const closing=m.close();
  stage.release();
  await Promise.all([operation,closing]);
  assert.deepEqual(events,[['stop',id],['backup',id],['zip',id],['install',id],['closed']]);
});

test('preflight returning after shutdown cannot start a game or installer',async t=>{
  const {m,add,events,hooks}=await fixture(t);
  const first=await add(), second=await add();
  const ports=gate(), signature=gate();
  hooks.ports=ports.wait;
  hooks.verify=signature.wait;
  const launch=m.act({action:'start',id:first});
  const install=m.act({action:'update',id:second});
  await Promise.all([ports.entered,signature.entered]);
  const closing=m.close();
  const failures=[assert.rejects(launch,/closing/),assert.rejects(install,/closing/)];
  ports.release();signature.release();
  await Promise.all([closing,...failures]);
  assert.deepEqual(events,[['closed']]);
});

for(const step of ['stop','backup']){
  test('a pending '+step+' failure reaches close without a duplicate stop or false success',async t=>{
    const {m,active,add,events,hooks}=await fixture(t);
    const id=await add();
    active.add(id);
    const blocked=gate();
    hooks[step]=async()=>{await blocked.wait();throw Error('fixture failure');};
    const operation=m.act({action:'stop',id});
    await blocked.entered;
    const closing=m.close();
    blocked.release();
    await Promise.all([assert.rejects(operation),assert.rejects(closing,AggregateError)]);
    assert.deepEqual(events,step==='stop'?[['stop',id]]:[['stop',id],['backup',id]]);
    assert.ok(m.fleet().events.some(e=>e.action==='stop'&&e.result==='failed'));
    delete hooks[step];
    await m.close();
    assert.equal(events.at(-1)[0],'closed');
  });
}

test('startup skips store known reasons and the original identity only',async t=>{
  const {m,add}=await fixture(t);
  const id=await add();
  const reason='Check the process or storage lock.';
  await m.startupSkipped({id,name:'private',password:'private'},reason);
  await m.startupSkipped({id},'private');
  const skipped=m.fleet().events.filter(e=>e.actor==='Startup');
  assert.deepEqual(skipped.map(e=>e.note),['Startup skipped.',reason]);
  assert.ok(skipped.every(e=>e.id===id&&e.name==='Server 1'&&e.action==='start'&&e.result==='skipped'));
  assert.doesNotMatch(JSON.stringify(skipped),/private/);
  await m.close();
});
