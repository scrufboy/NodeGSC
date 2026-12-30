'use strict';
const fs=require('node:fs'),path=require('node:path');
const {randomUUID}=require('node:crypto');
const supported=s=>s && !s.archived && ['valheim','valheim-crossplay'].includes(s.game);
const fail=message=>{throw Object.assign(new Error(message),{expose:true});};

// Persist only explicit subscriptions. A one-off browse never grants a recurring
// check. Only the main process has access to native profile paths.
function createLinks({home,safeStorage,servers,createWatcher,alert}) {
  const file=path.join(home,'mod-links.protected');
  const saved=new Map(), picked=new Map(), pending=new Map();
  let closed=false,unreadable=false;
  const get=id=>servers().find(s=>s.id===id);
  const active=(id,link)=>!closed && saved.get(id)===link && supported(get(id));
  const profile=id=>picked.get(id)??saved.get(id)?.profile;
  function persist() {
    if(unreadable || !safeStorage.isEncryptionAvailable())fail('Cannot save monitoring settings. Check Windows account storage.');
    const temp=file+'.'+randomUUID()+'.tmp';
    const content=safeStorage.encryptString(JSON.stringify([...saved]));
    fs.writeFileSync(temp,content,{flag:'wx',flush:true});
    fs.renameSync(temp,file);
  }
  if(fs.existsSync(file)){
    try{
      const stat=fs.lstatSync(file);
      if(stat.isSymbolicLink()||!stat.isFile()||stat.size>4*1024*1024||stat.nlink!==1)throw Error();
      for(const [id,v] of JSON.parse(safeStorage.decryptString(fs.readFileSync(file)))){
        if(!/^[a-f0-9-]{36}$/.test(id)||!path.isAbsolute(v.profile)||!Array.isArray(v.signatures))throw Error();
        saved.set(id,v);
      }
    } catch {saved.clear();unreadable=true;}
  }
  const watcher=createWatcher({onAlert:async ({id,count,packages=[]})=>{
    const job=pending.get(id);
    if(job && active(id,job.link) && count>0)await alert(id,count,packages.filter(p=>p.status==='staged').length);
  }});
  function choose(id,folder){
    if(!supported(get(id))||!path.isAbsolute(folder))fail('Select a Valheim profile.');
    const link=saved.get(id);
    if(link && link.profile!==folder)fail('Disable monitoring before changing the linked profile.');
    picked.set(id,folder);
  }
  function status(id){
    const enabled=saved.has(id);
    return {enabled,linked:!!profile(id),watch:enabled ? watcher.status(id) : null,unreadable};
  }
  async function check(id,force=false){
    const link=saved.get(id);
    if(!link || !active(id,link))return status(id);
    if(pending.has(id))return pending.get(id).promise;
    const s=get(id);
    if(!s.installed||s.blocked||s.task)return status(id);
    const job={link};pending.set(id,job);
    job.promise=Promise.resolve().then(async()=>{
      if(!active(id,link))return status(id);
      const result=await watcher.check({id,profile:link.profile,root:path.join(home,'instances',id),
        enabled:true,force,signatures:link.signatures});
      if(!active(id,link)){watcher.forget(id);return status(id);}
      if(Array.isArray(result?.signatures) && JSON.stringify(result.signatures)!==JSON.stringify(link.signatures)){
        link.signatures=result.signatures;persist();
      }
      return status(id);
    }).finally(()=>pending.delete(id));
    return job.promise;
  }
  function set(id,value){
    if(typeof value!=='boolean'||!supported(get(id)))fail('Choose an active Valheim server.');
    const old=saved.get(id);
    if(value){
      if(!profile(id))fail('Choose a profile before enabling monitoring.');
      if(!old&&pending.has(id))fail('Please wait for the previous check to finish.');
      saved.set(id,old??{profile:profile(id),signatures:[]});
    }else saved.delete(id);
    try{persist();}catch(e){if(old)saved.set(id,old);else saved.delete(id);throw e;}
    if(!value)watcher.forget(id);
    return status(id);
  }
  async function tick(){
    for(const id of saved.keys())if(!closed)await check(id).catch(()=>{});
  }
  return {set,choose,profile,status,check,tick,close(){closed=true;}};
}
module.exports={createLinks};
