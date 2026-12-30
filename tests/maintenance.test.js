'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs');
const {createManager,settings}=require('../engine/manager');
const config={name:'Island',world:'Cove',game:'valheim',slots:10,port:2456};
async function fixture(t,overrides={}){
 const home=fs.mkdtempSync(path.join(process.cwd(),'qa-'));
 let saved=null;
 const manager=await createManager({home,timers:false,read:()=>saved,write:s=>{saved=s},...overrides});
 t.after(async()=>{await manager.close();if(path.dirname(home)===process.cwd()&&fs.realpathSync.native(home)===home)fs.rmSync(home,{recursive:true,force:true,maxRetries:3});});
 return manager;
}
test('catalogue checks require SteamCMD and do not create or change instances',async t=>{
 const m=await fixture(t);
 await assert.rejects(m.act({action:'catalogBranches',code:'RUST',appId:258550}),/SteamCMD/);
 assert.deepEqual(m.fleet().servers,[]);
});

test('a standalone branch query blocks exit until success or failure even without a server row',async t=>{
 const m=await fixture(t,{live:true,steam:'fixture'});
 const installer=require('../engine/installer');
 let complete;
 t.mock.method(installer,'catalogBranches',()=>new Promise((resolve,reject)=>{complete={resolve,reject};}));
 for(const fail of [false,true]){
  assert.equal(m.busy(),false);
  const request=m.act({action:'catalogBranches',code:'RUST',appId:258550});
  assert.equal(m.fleet().servers.length,0);
  assert.equal(m.busy(),true);
  if(fail){complete.reject(Error('offline'));await assert.rejects(request);}
  else{complete.resolve([]);assert.deepEqual(await request,[]);}
  assert.equal(m.busy(),false);
 }
});
test('the assigned Steam branch is fixed for each instance and distribution cannot cross it',async t=>{
 const m=await fixture(t);
 const a=await m.act({...config,action:'create',branch:'default_old'});
 const b=await m.act({...config,name:'Stable',port:2556,action:'create',branch:'public'});
 assert.equal(m.fleet().servers[0].branch,'default_old');
 assert.equal(m.fleet().servers[1].branch,'');
 await assert.rejects(m.act({...config,action:'edit',id:a.id,branch:''}),/new instance/);
 await assert.rejects(m.act({action:'distribute',id:b.id,source:a.id}),/same Steam branch/);
 await assert.rejects(m.act({action:'branches',game:'valheim'}),/SteamCMD/);
 assert.throws(()=>settings({...config,branch:'other -flag'}),/branch names/);
 assert.throws(()=>settings({...config,game:'practice',schedule:'0 2 * * *',updateOnRestart:true}),/Steam/);
});
test('maintenance can change while running without turning a standalone backup into a restart',async t=>{
 const m=await fixture(t);
 const {id}=await m.act({...config,game:'practice',action:'create'});
 const server=()=>m.fleet().servers[0];
 await m.act({action:'start',id});
 const pid=server().pid;
 await m.act({action:'policy',id,revision:1,backupSchedule:'30 3 * * *',backupOnStop:true});
 await m.tick(new Date(server().nextBackup));
 assert.equal(server().pid,pid);
 assert.equal(m.fleet().events[0].result,'skipped');
 assert.equal((await m.detail(id)).backups.length,0);
 await m.act({action:'stop',id});
 const when=server().nextBackup;
 await m.tick(new Date(when));
 for(let i=0;i<100&&server().task;i++)await new Promise(r=>setTimeout(r,70));
 assert.equal(server().running,false);
 assert.equal((await m.detail(id)).backups.length,2);
 await m.tick(new Date(when));
 assert.equal((await m.detail(id)).backups.length,2);
 await m.act({action:'archive',id});
 assert.equal(server().nextBackup,null);
 await m.act({action:'recover',id});
 assert.ok(server().nextBackup);
});
test('deferred dispatch skips changed settings before the queued job runs',async t=>{
 let release;
 const m=await fixture(t,{enqueue:fn=>new Promise(resolve=>{release=()=>resolve(fn())})});
 const {id}=await m.act({...config,game:'practice',action:'create',backupSchedule:'25 4 * * *'});
 await m.tick(new Date(m.fleet().servers[0].nextBackup));
 await m.act({action:'policy',id,revision:1,backupSchedule:'',backupOnStop:true});
 release();await new Promise(r=>setTimeout(r,45));
 assert.equal(m.fleet().events[0].result,'skipped');
 assert.equal((await m.detail(id)).backups.length,0);
});
