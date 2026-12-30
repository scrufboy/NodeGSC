'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {createLinks}=require('../engine/mod-links');
const id=require('node:crypto').randomUUID();
function sample(t){
  const home=fs.mkdtempSync(path.join(process.cwd(),'qa-'));
  t.after(()=>{if(fs.realpathSync.native(home)===home && path.dirname(home)===process.cwd())fs.rmSync(home,{recursive:true,force:true});});
  const s={id,game:'valheim-crossplay',running:true,installed:true};
  const queued=[],alerts=[];
  const safeStorage={isEncryptionAvailable:()=>true,encryptString:x=>Buffer.from(x).reverse(),decryptString:b=>Buffer.from(b).reverse().toString()};
  const options={home,servers:()=>[s],safeStorage,alert:(...args)=>alerts.push(args),
    createWatcher:({onAlert})=>({status:()=>null,forget(){},check:async args=>{
      queued.push(args);
      await onAlert({id,count:2,packages:[{id:'private-package',status:'staged'},{id:'other',status:'available'}]});
      return {signatures:['digest']};
    }})};
  return {options,s,home,alerts,queued};
}
test('browsing alone does not subscribe and encrypted links restore only after explicit opt in',async t=>{
  const {options,s,home,alerts,queued}=sample(t);
  const links=createLinks(options);
  const folder=path.join(home,'private-folder');
  links.choose(id,folder);
  await links.tick();
  assert.equal(queued.length,0);
  assert.equal(fs.readdirSync(home).length,0);
  links.set(id,true);
  assert.throws(()=>links.choose(id,folder+'2'),/Disable/);
  await Promise.all([links.tick(),links.check(id,true)]);
  assert.equal(queued.length,1);assert.deepEqual(alerts,[[id,2,1]]);
  assert.doesNotMatch(JSON.stringify(links.status(id)),/private/);
  assert.doesNotMatch(fs.readFileSync(path.join(home,'mod-links.protected'),'utf8'),/private/);
  links.close();
  const reopen=createLinks(options);
  assert.equal(reopen.profile(id),folder);
  s.archived=true;await reopen.tick();assert.equal(queued.length,1);
  s.archived=false;await reopen.tick();assert.deepEqual(queued[1].signatures,['digest']);
  reopen.set(id,false);await reopen.tick();assert.equal(queued.length,2);
  assert.equal(createLinks(options).profile(id),undefined);
});
test('storage unavailable never enables a network subscription',async t=>{
  const {home,options,queued}=sample(t);
  options.safeStorage.isEncryptionAvailable=()=>false;
  const links=createLinks(options);
  links.choose(id,home);
  assert.throws(()=>links.set(id,true),/storage/);
  await links.tick();assert.equal(queued.length,0);
});
test('opting out suppresses late alerts',async t=>{
  const {home,options,alerts}=sample(t);
  let release;
  options.createWatcher=({onAlert})=>({status:()=>null,forget(){},check:async()=>{
    await new Promise(resolve=>{release=resolve;});await onAlert({id,count:3});
  }});
  const links=createLinks(options);
  links.choose(id,home);links.set(id,true);
  const result=links.check(id);
  await Promise.resolve();
  links.set(id,false);release();await result;
  assert.deepEqual(alerts,[]);
});
