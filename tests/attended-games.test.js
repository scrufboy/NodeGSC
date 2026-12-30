'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs');
const path=require('node:path');
const {once}=require('node:events');
const {definitions,launch,complete}=require('../engine/attended-games');
const {createManager,settings}=require('../engine/manager');
const {createSupervisor}=require('../engine/supervisor');
const {profiles}=require('../engine/games');
const {collect}=require('../engine/library');
function temp(t){
  const cwd=fs.mkdtempSync(path.join(__dirname,'operator-fixture-'));
  t.after(()=>{assert.equal(path.dirname(cwd),__dirname);assert.match(path.basename(cwd),/^operator-fixture-\w{6}$/);fs.rmSync(cwd,{recursive:true,maxRetries:3});});
  return cwd;
}
function write(root,p,body='fixture'){
  const target=path.join(root,p);
  fs.mkdirSync(p.endsWith('/')?target:path.dirname(target),{recursive:true});
  if(!p.endsWith('/'))fs.writeFileSync(target,body);
}
test('all 99 catalogue identities reach a distinct edition or validated alias',async()=>{
  const {local}=await collect();
  assert.equal(local.length,99);
  assert.equal(profiles.length,98);
  const dup=new Map();
  for(const p of local){
    const d=profiles.find(x=>x.id===p.adapter);
    assert.ok(d,p.code);
    assert.equal(d.appId,p.appId);
    if(d.code)assert.equal(d.code,p.code);
    if(dup.has(d.id))assert.equal(d.id,'zomboid');
    dup.set(d.id,true);
    assert.equal(settings({game:d.id,port:d.defaultPort,slots:d.defaultSlots,world:'Lab',name:'Lab'}).game,d.id);
  }
  assert.equal(dup.size,98);
});
for(const d of definitions)test(d.code+' verifies its local package and requires an operator',async t=>{
  const home=temp(t),cwd=path.join(home,'game');
  const server={game:d.id,name:'Test',slots:d.defaultSlots,port:d.defaultPort,world:'Lab'};
  const run=()=>launch({cwd,server},d);
  write(cwd,d.executable.win32);
  assert.equal(complete(cwd,d),false);
  d.required.forEach(f=>write(cwd,f));
  if(d.launcherJob){
    const cfg='Configuration/ConsoleSettings.cfg';
    const text="autoUpdate = 'False'\nautoRestartTime = '0'\n";
    assert.throws(run,/autoUpdate/);
    write(cwd,cfg,text);
    assert.throws(run,/portNumber/);
    write(cwd,'Configuration/ServerSettings.cfg','portNumber = '+server.port);
    assert.equal(run().launcherJob,true);
    for(const extra of ['script = start.bat','autoUpdate = True','autoRestartTime = 10','remoteConsole = True']){
      write(cwd,cfg,text+extra);
      assert.throws(run,/server INI/);
    }
    write(cwd,cfg,text);
  }
  assert.equal(complete(cwd,d),true);
  assert.equal(complete(cwd,{...d,executable:{win32:'Fake.exe'}}),false);
  for(const other of definitions.filter(g=>g!==d))assert.equal(complete(cwd,other),false);
  assert.equal(run().stopSignal,'OPERATOR_EXIT');
  if(process.platform!=='win32')return;
  for(const patch of [{autoStart:true},{schedule:'0 2 * * *'},{backupSchedule:'0 3 * * *'}])
    assert.throws(()=>settings({...server,...patch}),/operator/);
  const manager=await createManager({home,timers:false,read:()=>null,write:()=>{},chooseFolder:async()=>({folder:cwd})});
  try{
    const {id}=await manager.act({action:'create',...server});
    await manager.act({action:'importFolder',id},'Desktop');
    const row=manager.fleet().servers.find(s=>s.id===id);
    assert.ok(row.installed&&!row.blocked);
    assert.equal(row.backupOnStop,!d.externalSaves);
    await assert.rejects(manager.act({action:'start',id},'Discord'),/operator/);
    await assert.rejects(manager.act({action:'stop',id},'Desktop'),/game server window/);
    if(d.externalSaves)await assert.rejects(manager.act({action:'backup',id},'Desktop'),/outside/);
  }finally{await manager.close();}
});
if(process.platform==='win32')test('operator exit retains the lock until an owned visible child closes on its own',async t=>{
  const cwd=temp(t);
  const event=new (require('node:events').EventEmitter)();
  const done=once(event,'done');
  const m=createSupervisor({onExit:(_id,data)=>event.emit('done',data)});
  const id='operator';
  await m.start(id,{file:process.execPath,args:['-e','setTimeout(()=>{},350)'],cwd,stopSignal:'OPERATOR_EXIT'});
  assert.ok(m.status(id).running);
  await assert.rejects(m.stop(id),/No graceful/);
  assert.ok(fs.existsSync(path.join(cwd,'.lwc-process.lock')));
  const [result]=await done;
  assert.equal(result.expected,true);
  assert.equal(result.code,0);
  assert.equal(m.status(id,cwd).blocked,false);
  await m.shutdown();
});
