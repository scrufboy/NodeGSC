'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict'),path=require('node:path'),crypto=require('node:crypto'),fs=require('node:fs');
const {decision,releasePriorBoot}=require('./copy-coordinator.cjs');
test('one activation per boot, never a parallel process or a manual-stop override',()=>{
 const state={owner:'node'},start=(s,prior,row)=>decision(s,123,prior,row);
 assert.equal(start(state,122,{}),true);
 for(const row of [{running:true},{blocked:true},{task:'backup'}])assert.equal(start(state,122,row),false);
 assert.equal(start(state,123,{}),false);
 assert.equal(start({owner:'windows'},122,{}),false);
 assert.equal(start({...state,transition:'windows'},122,{}),false);
});
test('keep ambiguous process locks, retire only prior-boot locks for the exact stopped instance',t=>{
 const base=fs.realpathSync.native(require('node:os').tmpdir()),dir=fs.mkdtempSync(path.join(base,'gsc-reboot-'));
 const id=crypto.randomUUID(),nonce=crypto.randomUUID(),boot=Date.now();
 const marker=path.join(dir,'.lwc-process.lock'),retired=path.join(dir,'.retired-'+nonce);
 t.after(()=>{for(const file of [marker,retired])if(fs.existsSync(file))fs.unlinkSync(file);fs.rmdirSync(dir);});
 const raw=JSON.stringify({id,nonce,owner:23,created:new Date(boot-50000).toISOString()})+'\n'+JSON.stringify({pid:24})+'\n';
 fs.writeFileSync(marker,raw);
 assert.throws(()=>releasePriorBoot(dir,id,boot-100000,()=>[]));
 const before=new Date(boot-48000);fs.utimesSync(marker,before,before);
 assert.throws(()=>releasePriorBoot(dir,crypto.randomUUID(),boot,()=>[]));
 assert.throws(()=>releasePriorBoot(dir,id,boot,()=>[24]));
 assert.equal(fs.readFileSync(marker,'utf8'),raw);
 releasePriorBoot(dir,id,boot,()=>[]);
 assert.equal(fs.existsSync(marker),false);assert.equal(fs.readFileSync(retired,'utf8'),raw);
});
