'use strict';

// Opt-in metadata only. The fixed community index avoids sending filenames,
// installed packages, server names, paths or account data to the registry.
const {promisify}=require('node:util');
const gunzip=promisify(require('node:zlib').gunzip);
const {createHash}=require('node:crypto');
const {versions}=require('./mods');
const INDEX='https://thunderstore.io/c/valheim/api/v1/package-listing-index/';
const CDN=/^https:\/\/ccdn\.thunderstore\.io\/live\/blob-storage\/sha256\/[a-f0-9]{64}(?:\.[A-Za-z0-9_-]+)?\.blob$/;
const MINUTE=60000, MB=1024*1024;
const validVersion=s=>typeof s==='string' && /^(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})$/.test(s);
const newer=(a,b)=>{
  if(!validVersion(a)||!validVersion(b))return false;
  const x=a.split('.').map(Number),y=b.split('.').map(Number);
  return (x[0]-y[0] || x[1]-y[1] || x[2]-y[2])>0;
};
function ensure(ok){if(!ok) throw new Error('Invalid Thunderstore response.');}
async function json(fetch,url,signal,redirect=true){
  ensure(url===INDEX||CDN.test(url));
  const response=await fetch(url,{method:'GET',credentials:'omit',redirect:'manual',referrerPolicy:'no-referrer',signal});
  if(redirect && [301,302,303,307,308].includes(response.status)){
    const next=response.headers.get('location');
    await response.body?.cancel();
    ensure(CDN.test(next));
    return json(fetch,next,signal,false);
  }
  ensure(response.status===200 && response.body);
  const buffers=[];
  let size=0;
  for await(const chunk of response.body){
    size+=chunk.length;
    ensure(size<=24*MB);
    buffers.push(chunk);
  }
  const b=Buffer.concat(buffers);
  const plain=b[0]===31&&b[1]===139 ? await gunzip(b,{maxOutputLength:32*MB}) : b;
  return JSON.parse(plain.toString('utf8'));
}

function latest(list){
  ensure(Array.isArray(list)&&list.length>0&&list.length<=20000);
  const result=new Map();
  for(const row of list){
    if(row?.is_deprecated || !/^[\w]{1,64}-[\w]{1,64}$/.test(row?.full_name) || !Array.isArray(row.versions))continue;
    const key=row.full_name.toLowerCase();
    for(const release of row.versions){
      const version=release?.version_number;
      if(release?.is_active===false || !validVersion(version))continue;
      if(!result.has(key)||newer(version,result.get(key)))result.set(key,version);
    }
  }
  return result;
}

// Chunk URLs are content-addressed. Keep only version maps, never package
// bodies or download URLs. A failed refresh cannot replace the last good map.
function registry(fetch,clock) {
  let chunks=new Map(), cache=null, checked=0, next=0, active=null, failed=false;
  async function load(){
    const signal=AbortSignal.timeout(90000);
    const urls=await json(fetch,INDEX,signal);
    ensure(Array.isArray(urls)&&urls.length>0&&urls.length<=40&&urls.every(u=>typeof u==='string'&&CDN.test(u)));
    const nextChunks=new Map(), combined=new Map();
    for(const url of new Set(urls)){
      const index=chunks.get(url) || latest(await json(fetch,url,signal));
      nextChunks.set(url,index);
      for(const [id,version] of index)if(!combined.has(id)||newer(version,combined.get(id)))combined.set(id,version);
      ensure(combined.size<=100000);
    }
    ensure(combined.size>0);
    chunks=nextChunks;cache=combined;checked=clock();failed=false;
    next=checked+30*MINUTE;
  }
  return async function get(force){
    const now=clock();
    if(!active && (now>=next || (force && !failed && now-checked>=5*MINUTE))){
      active=load().catch(()=>{failed=true;next=clock()+10*MINUTE;}).finally(()=>{active=null;});
    }
    if(active)await active;
    return {cache,onlineAt:cache?new Date(checked).toISOString():null,failed};
  };
}

function createWatcher({onAlert=async()=>{},fetch=globalThis.fetch,clock=Date.now,readVersions=versions}={}){
  const get=registry(fetch,clock), linked=new Map();
  function forget(id){linked.delete(id);}
  function status(id){return linked.get(id)?.output||null;}
  async function check({id,root,profile,enabled,force=false,signatures=[]}){
    if(enabled!==true){forget(id);return null;}
    let entry=linked.get(id);
    if(!entry || entry.root!==root || entry.profile!==profile){
      entry={root,profile,next:0,seen:new Set(Array.isArray(signatures)?signatures.filter(v=>typeof v==='string'&&/^[\da-f]{64}$/.test(v)).slice(0,4096):[])};
      linked.set(id,entry);
    }
    if(entry.pending)return entry.pending;
    if(clock()<entry.next && !force)return entry.output;
    const live=()=>linked.get(id)===entry;
    async function run(){
      let items=[], error='', onlineAt=null;
      try{
        const local=await readVersions({root,profile});
        if(!live())return null;
        const remote=local.length?await get(force):{cache:null,failed:false,onlineAt:null};
        if(!live())return null;
        onlineAt=remote.onlineAt;
        if(remote.failed)error='Thunderstore is unavailable. Only local changes trigger new alerts until the next check.';
        items=local.map(({id,installed,staged})=>{
          const available=remote.cache?.get(id.toLowerCase())||null;
          const status=newer(staged,installed)?'staged':
            newer(available,installed||staged)&&newer(available,staged||installed)?'available':'current';
          return {id,installed,staged,available,status};
        });
      }catch{
        error='The linked profile or installation could not be read. Check access and try again.';
      }
      if(!live())return null;
      const updates=items.filter(i=>i.status!=='current');
      const signature=i=>createHash('sha256').update([i.id.toLowerCase(),i.status,i[i.status]].join('|')).digest('hex');
      const fresh=updates.filter(i=>!entry.seen.has(signature(i)) && (i.status==='staged'||!error));
      if(fresh.length){
        try {
          await onAlert({id,count:fresh.length,packages:fresh});
          for(const item of fresh)entry.seen.add(signature(item));
        }catch{error='The update alert could not be delivered. It will be retried.';}
      }
      if(!live())return null;
      while(entry.seen.size>4096)entry.seen.delete(entry.seen.values().next().value);
      entry.next=clock()+MINUTE;
      entry.output={checkedAt:new Date(clock()).toISOString(),onlineAt,error,count:updates.length,
        items,signatures:[...entry.seen]};
      return entry.output;
    }
    entry.pending=run().finally(()=>{entry.pending=null;});
    return entry.pending;
  }
  return {check,status,forget};
}

module.exports={createWatcher};
