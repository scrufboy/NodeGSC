'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'), path=require('node:path');
const {createCrossplay}=require('../engine/crossplay');
const {createSupervisor}=require('../engine/supervisor');
const {createManager}=require('../engine/manager');
const active='12/29/2026 18:42:07: Session "Island" with join code 012345 and IP 192.0.2.1 is active with 0 player(s)';
function fixture(t){
  const dir=fs.mkdtempSync(path.join(process.cwd(),'qa-'));
  t.after(()=>{if(fs.realpathSync.native(dir)===dir && path.dirname(dir)===process.cwd())fs.rmSync(dir,{recursive:true,force:true});});
  return dir;
}
test('only confirmed PlayFab session lines supply the current code',()=>{
  const relay=createCrossplay('Island');
  for(const s of ['Game server connected','Created new join code 012345 for session "Island"',
    '[Chat] '+active,active.replace('Island','Other'),active.replace('012345','1234567')]){
    relay.accept(s);assert.equal(relay.code,null);
  }
  assert.equal(relay.accept(active),true);assert.equal(relay.code,'012345');
  relay.accept('Deactivated PlayFab lobby');assert.equal(relay.code,null);
  relay.accept(active.replace('012345','246802'));assert.equal(relay.code,'246802');
  relay.accept('Created new join code 543210 for session "Island"');assert.equal(relay.code,null);
  relay.accept(active);
  relay.accept('Lost connection to PlayFab relay');assert.equal(relay.code,null);
});
test('code is bound to the owned PID and excluded from history on split writes',async t=>{
  const cwd=fixture(t);
  const supervisor=createSupervisor();
  const source="process.stdin.once('data',()=>process.exit(0));console.log('Game server connected');"+
    "console.log('Created PlayFab lobby with ID hiddenLobby, ConnectionString hiddenToken');"+
    "process.stdout.write("+JSON.stringify(active.slice(0,49))+");setTimeout(()=>console.log("+JSON.stringify(active.slice(49))+"),25)";
  const {pid}=await supervisor.start('fixture',{cwd,file:process.execPath,args:['-e',source],crossplay:'Island',stopLine:'quit'});
  try{
    // Starting a real child can exceed four seconds under heavy disk load.
    // Bound the wait and still require a complete relay line from the exact PID.
    const deadline=Date.now()+30000;
    while(!supervisor.status('fixture').confirmed && Date.now()<deadline){
      assert.equal(supervisor.status('fixture').running,true,'Fixture exited before reporting its relay code.');
      await new Promise(r=>setTimeout(r,40));
    }
    assert.equal(supervisor.joinCode('fixture',pid),'012345');
    assert.equal(supervisor.joinCode('fixture',pid+1),null);
    assert.doesNotMatch(JSON.stringify([supervisor.logs('fixture'),supervisor.status('fixture')]),/hiddenLobby|hiddenToken|012345|192\.0\.2\.1/);
  }finally{await supervisor.shutdown();}
  assert.equal(supervisor.joinCode('fixture',pid),null);
});
test('crossplay has its own profile and unavailable sessions cannot reveal codes or change mods',async t=>{
  const m=await createManager({home:fixture(t),read:()=>null,write:()=>{},timers:false});
  const config={action:'create',game:'valheim-crossplay',name:'Fixture',world:'Island',port:2456,slots:10};
  await assert.rejects(m.act({...config,slots:11}),/10 slots/);
  const {id}=await m.act(config);
  assert.equal(m.joinCode(id,123),null);
  await assert.rejects(m.modAction(id,'dummy','apply',{}),/active Valheim/);
  await m.close();
});
