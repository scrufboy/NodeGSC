'use strict';

// Only the main process supplies roots. Never load a DLL, invoke a package,
// unpack an archive, or use a renderer-provided string as a filesystem path.
const fs = require('node:fs/promises');
const {constants} = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');

const STATE = '.lwc-addons.json';
const LOCK = '.lwc-switch';
const AZUMATT = 'Azumatt-MaxPlayerCount';
const LIMIT_FILE = 'Azumatt.MaxPlayerCount.cfg';
const PRIVATE = {mode: 0o700};
const ID = /^[A-Za-z0-9_]{1,64}-[A-Za-z0-9_]{1,64}$/;
const VER = /^(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})$/;
const LOADER = /^(?:denikson|BepInEx)-BepInExPack(?:_Valheim)?$/i;
// Reserve whole namespace families, including release and test variants.
// An existing unowned package remains protected regardless of its name.
const SHARED = /^(?:localonly|lwc|livingworld|scru)/i;
const ASSET = /\.(dll|assetbundle|bundle|assets|unity3d|png|jpe?g|wav|ogg|ttf|bytes)$/i;
const MB = 1024 * 1024;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const lower = name => name.toLowerCase();
const valid = id => typeof id === 'string' && ID.test(id) && !/token|secret|password|apikey|webhook/i.test(id);
const pinned = name => name.split(/[\/._ -]+/).some(part => SHARED.test(part)) ||
  /livingworld/i.test(name.replace(/[^a-z]/ig,''));
const compare = (a,b) => {
  const x=a.split('.').map(Number), y=b.split('.').map(Number);
  return x[0]-y[0] || x[1]-y[1] || x[2]-y[2];
};

class AddonError extends Error {
  constructor(message) {
    super(message);
    this.expose=true;
  }
}
function check(ok, msg='Add-on files changed or could not be verified. Refresh the profile.') {
  if (!ok) throw new AddonError(msg);
}
function sanitized(error) {
  return error instanceof AddonError ? error : new AddonError('Unable to verify add-on files. Check access and refresh the profile.');
}
function legal(name) {
  return name.length <= 180 && !/[<>:"/\\|?*\x00-\x1f]|[. ]$|^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name);
}

async function stat(file, optional=false) {
  try {
    const s = await fs.lstat(file, {bigint:true});
    check(!s.isSymbolicLink() && (s.isDirectory() || s.isFile()), 'Links and special files are not allowed.');
    return s;
  } catch (error) {
    if (optional && error.code==='ENOENT') return null;
    throw error;
  }
}
async function directory(dir, optional=false) {
  const s=await stat(dir,optional);
  if (!s) return false;
  check(s.isDirectory() && path.relative(dir,await fs.realpath(dir))==='','Use an ordinary directory without links.');
  return true;
}
async function absolute(dir) {
  check(typeof dir==='string' && path.isAbsolute(dir) && !dir.startsWith('\\\\') && !dir.split(/[\\/]/).includes('..'),
    'Select a local profile directory.');
  dir=path.resolve(dir);
  let parent=path.parse(dir).root;
  check(dir!==parent);
  for (const part of dir.slice(parent.length).split(path.sep)) {
    check(legal(part));
    parent=path.join(parent,part);
    await directory(parent);
  }
  return dir;
}
async function names(dir) {
  const entries=(await fs.readdir(dir)).sort();
  check(entries.length<=4096 && entries.every(legal) && new Set(entries.map(lower)).size===entries.length,
    'A folder is too large or contains ambiguous filenames.');
  return entries;
}

// Gale shares cached files through hard links. Read those through a checked
// handle and always create fresh destination files. Server files must be private.
async function read(file, source, limit=MB) {
  const before=await stat(file);
  check(before.isFile() && (source || before.nlink===1n) && before.size<=BigInt(limit),
    'Refusing a shared server file or an oversized file.');
  const fd=await fs.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
  try {
    const same=s=>s.ino===before.ino && s.dev===before.dev && s.size===before.size &&
      s.mtimeNs===before.mtimeNs && s.ctimeNs===before.ctimeNs;
    check(same(await fd.stat({bigint:true})));
    const bytes=await fd.readFile();
    check(bytes.length===Number(before.size) && same(await fd.stat({bigint:true})) && same(await stat(file)));
    return bytes;
  } finally { await fd.close(); }
}
const parse = bytes => JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/,''));
async function write(file,bytes) {
  await fs.writeFile(file,bytes,{flag:'wx',mode:0o600,flush:true});
  check(digest(await read(file,false,Math.max(bytes.length,1)))===digest(bytes));
}

async function profileState(profile) {
  const disabled=new Set(), listed=new Set();
  const yml=path.join(profile,'mods.yml');
  const gale=path.join(profile,'profile.json');
  let manager='Gale / r2modman';
  if (await stat(yml,true)) {
    manager='r2modman';
    const text=(await read(yml,true,8*MB)).toString('utf8').replace(/^\uFEFF/,'');
    // Older r2modman profiles serialize the same list as a JSON array
    // in mods.yml. Keep only the package name and exact enabled flag.
    function remember(name,enabled){
      if(!valid(name))return;
      const key=lower(name);
      if(listed.has(key)||enabled!==true)disabled.add(key);
      listed.add(key);
    }
    if(text.trimStart().startsWith('[')){
      let items;
      try{items=JSON.parse(text);}catch{check(false,'The r2modman package list could not be verified.');}
      check(Array.isArray(items)&&items.length<=4096,'The r2modman package list could not be verified.');
      for(const item of items)remember(item?.name,item?.enabled);
      if(!items.length)listed.add(''); // Explicitly empty means no eligible items.
    }else{
      for (const block of text.split(/^- /m)) {
        const name=/^(?:  )?name:[ \t]*["']?([\w]+-[\w]+)["']?[ \t]*\r?$/m.exec(block)?.[1];
        remember(name,/^  enabled:[ \t]*true[ \t]*\r?$/m.test(block));
      }
    }
    check(listed.size>0,'The r2modman package list could not be verified.');
  } else if (await stat(gale,true)) {
    manager='Gale';
    const info=parse(await read(gale,true,8*MB));
    if (Array.isArray(info?.mods)) for (const mod of info.mods) {
      if (mod?.enabled!==false && mod?.isEnabled!==false) continue;
      for (const label of [mod.fullName,mod.full_name,mod.name,mod.source?.name]) {
        if (typeof label==='string' && /^[\w-]{1,130}$/.test(label)) disabled.add(lower(label));
      }
    }
  } else if (await stat(path.join(profile,'profile.yml'),true)) manager='Gale';
  return {manager,disabled,listed};
}

function dependencies(raw) {
  if (!Array.isArray(raw) || raw.length>100) return null;
  const result=[];
  for (const dep of raw) {
    if (typeof dep!=='string') return null;
    const at=dep.lastIndexOf('-'), id=dep.slice(0,at), version=dep.slice(at+1);
    if (!valid(id) || !VER.test(version)) return null;
    if (!LOADER.test(id)) result.push({id,version});
  }
  return result;
}

// Stream server assets instead of allocating an entire large DLL. The
// pre/post identity checks match the manifest reader, including hard links.
const maxAsset=512*MB;
async function streamAsset(file,source,target=null) {
  const before=await stat(file);
  check(before.isFile() && (source || before.nlink===1n) && before.size<=BigInt(maxAsset),
    'Refusing a shared server file or an oversized file.');
  const same=s=>s.ino===before.ino && s.dev===before.dev && s.size===before.size &&
    s.mtimeNs===before.mtimeNs && s.ctimeNs===before.ctimeNs && s.nlink===before.nlink;
  const input=await fs.open(file,constants.O_RDONLY | (constants.O_NOFOLLOW||0));
  let output;
  try {
    check(same(await input.stat({bigint:true})));
    if(target)output=await fs.open(target,'wx',0o600);
    const len=Number(before.size),hash=createHash('sha256');
    const buffer=Buffer.allocUnsafe(Math.min(len,MB));
    let offset=0;
    while(offset<len){
      const {bytesRead:n}=await input.read(buffer,0,Math.min(buffer.length,len-offset),offset);
      check(n>0);
      hash.update(buffer.subarray(0,n));
      if(output){
        let done=0;
        while(done<n){
          const {bytesWritten}=await output.write(buffer,done,n-done,offset+done);
          check(bytesWritten>0);
          done+=bytesWritten;
        }
      }
      offset+=n;
    }
    if(output)await output.sync();
    check(same(await input.stat({bigint:true})) && same(await stat(file)));
    return {size:offset,sha:hash.digest('hex')};
  } finally {
    try{if(output)await output.close();} finally{await input.close();}
  }
}

async function inventory(dir,source,budget) {
  const files=[];
  let disabled=false, protectedFile=false, ignored=0;
  async function walk(folder,prefix,depth) {
    check(depth<=8,'Nested plugin folders exceed the review limit.');
    for (const name of await names(folder)) {
      check(++budget.count<=12000,'Too many plugin files to review.');
      const file=path.join(folder,name), rel=prefix+name;
      const s=await stat(file);
      if (/\.(?:old|disabled)(?:\.|$)/i.test(name)) disabled=true;
      if (pinned(name)) protectedFile=true;
      if (s.isDirectory()) {
        if (source && /^(config|configs|core|patchers|cache|logs?|saves?|worlds?)$/i.test(name)) {
          ignored++;
          continue;
        }
        if (!source) files.push({rel:rel+'/'});
        await walk(file,rel+'/',depth+1);
      } else {
        if (source && (!ASSET.test(name) || /^icon\.png$/i.test(name))) {
          if (!/^(?:manifest\.json|readme\.md|changelog\.md|icon\.png)$/i.test(name)) ignored++;
          continue;
        }
        budget.bytes+=Number(s.size);
        check(budget.bytes<=4096*MB && s.size<=BigInt(maxAsset),'Plugin review exceeds the file size limit.');
        files.push({rel,...await streamAsset(file,source)});
      }
    }
  }
  await walk(dir,'',0);
  return {files,disabled,protectedFile,ignored};
}

function fingerprint(files) {
  const paths=new Map();
  for (const entry of files) {
    paths.set(entry.rel,entry.sha || '');
    const parts=entry.rel.split('/');
    for(let i=1;i<parts.length;i++) paths.set(parts.slice(0,i).join('/')+'/','');
  }
  return digest(JSON.stringify([...paths].sort(([a],[b])=>a<b?-1:a>b?1:0)));
}
const freshBudget=()=>({bytes:0,count:0});
async function loadState(root) {
  const file=path.join(root,STATE);
  if(!await stat(file,true)) return {records:new Map(), hash:null};
  const data=await read(file,false,4*MB), raw=parse(data);
  check(raw?.schema===1 && Array.isArray(raw.items) && raw.items.length<=1024);
  const records=new Map();
  for(const item of raw.items) {
    check(valid(item?.id) && typeof item.version==='string' && VER.test(item.version) &&
      /^[a-f0-9]{64}$/.test(item.hash) && !records.has(lower(item.id)));
    records.set(lower(item.id),{id:item.id,version:item.version,hash:item.hash});
  }
  return {records,hash:digest(data)};
}

async function context(root,profile,locked=false,running=false) {
  root=await absolute(root);
  profile=await absolute(profile);
  check(![path.relative(root,profile),path.relative(profile,root)].some(p=>!p || (!p.startsWith('..'+path.sep) && p!=='..' && !path.isAbsolute(p))),
    'Choose a profile outside this server instance.');
  check((running || !await stat(path.join(root,'.lwc-process.lock'),true)) && (locked || !await stat(path.join(root,LOCK),true)),
    'Stop the server and resolve outstanding storage locks first.');
  const game=path.join(root,'game');
  await directory(game);
  const src=path.join(profile,'BepInEx'), input=path.join(src,'plugins');
  check(await directory(src,true) && await directory(input,true),'Select the profile folder containing BepInEx and its plugins.');
  const bep=path.join(game,'BepInEx'), dest=path.join(bep,'plugins');
  const exists=await directory(bep,true), plugins=exists && await directory(dest,true);
  const core=path.join(bep,'core');
  const loader=!!(exists && await directory(core,true) && (await stat(path.join(core,'BepInEx.dll'),true))?.isFile());
  return {root,profile,input,bep,dest,exists,plugins,loader};
}

async function inspect(root,profile,locked=false,running=false) {
  const ctx=await context(root,profile,locked,running);
  const state=await loadState(ctx.root), flags=await profileState(ctx.profile);
  const budget=freshBudget(), current=new Map(), dlls=new Map();
  const rows=[], details=new Map();
  let skipped=0,limitDlls=0;
  if (ctx.plugins) for (const name of await names(ctx.dest)) {
    const file=path.join(ctx.dest,name), key=lower(name);
    const s=await stat(file);
    if (s.isDirectory()) {
      await directory(file);
      const tree=await inventory(file,false,budget);
      for (const f of tree.files) if (/\.dll$/i.test(f.rel)) {
        const dll=lower(path.basename(f.rel));
        dlls.set(dll,key);
        if(dll==='maxplayercount.dll')limitDlls++;
      }
      const hash=fingerprint(tree.files), owned=state.records.get(key);
      const version=owned?.id===name && owned.hash===hash && !tree.protectedFile ? owned.version : null;
      current.set(key,{hash,version});
      if(version && name===AZUMATT && !tree.disabled && tree.files.some(f=>f.rel==='MaxPlayerCount.dll' && f.size>0))
        ctx.limitInstalled=true;
    } else {
      if (/\.dll$/i.test(name)) dlls.set(key,key);
      if(key==='maxplayercount.dll')limitDlls++;
      current.set(key,{hash:null,version:null});
    }
  }
  for (const name of await names(ctx.input)) {
    const folder=path.join(ctx.input,name), key=lower(name);
    const s=await stat(folder);
    if(!s.isDirectory() || !valid(name)){skipped++;continue;}
    await directory(folder);
    const item={id:name,version:null,installed:current.get(key)?.version||null,status:'unsupported',dependencies:[],files:0,ignored:0};
    rows.push(item);
    if (pinned(name) || LOADER.test(name)) {item.status='pinned';continue;}
    if (flags.disabled.has(key) || flags.disabled.has(key.split('-')[1]) ||
        (flags.listed.size && !flags.listed.has(key))) {item.status='disabled';continue;}
    const manifest=path.join(folder,'manifest.json');
    if(!await stat(manifest,true)) {
      if((await names(folder)).some(f=>/\.(?:old|disabled)$/i.test(f))) item.status='disabled';
      continue;
    }
    let meta;
    try {meta=parse(await read(manifest,true));} catch(error) {
      if (error instanceof SyntaxError) continue;
      throw error;
    }
    const deps=dependencies(meta?.dependencies);
    if(meta?.name!==name.split('-')[1] || typeof meta.version_number!=='string' || !VER.test(meta.version_number) || !deps) continue;
    item.version=meta.version_number;
    item.dependencies=deps;
    const tree=await inventory(folder,true,budget);
    item.ignored=tree.ignored;
    item.files=tree.files.length;
    if(tree.disabled || meta.enabled===false){item.status='disabled';continue;}
    if(tree.protectedFile){item.status='pinned';continue;}
    if(!tree.files.some(f=>/\.dll$/i.test(f.rel) && f.size>0)) continue;
    const hash=fingerprint(tree.files), existing=current.get(key);
    const collision=tree.files.some(f=>/\.dll$/i.test(f.rel) && dlls.has(lower(path.basename(f.rel))) && dlls.get(lower(path.basename(f.rel)))!==key);
    if(collision || (existing && (!item.installed || state.records.get(key)?.id!==name)) || (!existing && state.records.has(key))){
      item.status='protected'; continue;
    }
    if(!existing) item.status='install';
    else if(existing.hash===hash && item.installed===item.version) item.status='current';
    else if(compare(item.version,item.installed)>0) item.status='update';
    else item.status='protected';
    details.set(key,{item,folder,files:tree.files,hash});
  }
  const available=new Map([...current].filter(([,x])=>x.version).map(([k,x])=>[k,x.version]));
  const revision=digest(JSON.stringify([ctx.root,ctx.profile,ctx.loader,state.hash,[...current],rows,[...details].map(([k,v])=>[k,v.hash])]));
  for(const item of rows) {
    item.required=item.dependencies.filter(d=>!available.has(lower(d.id)) || compare(available.get(lower(d.id)),d.version)<0);
    if(!['install','update'].includes(item.status)) continue;
    item.missing=item.required.filter(d=>{
      const dependency=details.get(lower(d.id))?.item;
      return !dependency || !['install','update'].includes(dependency.status) || compare(dependency.version,d.version)<0;
    });
  }
  ctx.limitInstalled=ctx.limitInstalled && limitDlls===1;
  return {ctx,state,details,output:{revision,manager:flags.manager,loader:ctx.loader,items:rows,skipped}};
}

// This is a separate approval. Never copy profile configuration, create a
// missing setting or accept the new count from a renderer or a manifest.
async function capacityPlan(review,capacity) {
  const {ctx,details,output}=review;
  const {slots,game,revision}=capacity||{};
  const max=game==='valheim-crossplay'?10:game==='valheim'?64:0;
  const installed=details.get(lower(AZUMATT))?.item;
  if(!max || !Number.isSafeInteger(slots) || slots<1 || !Number.isSafeInteger(revision) || revision<0 ||
     !ctx.limitInstalled || installed?.id!==AZUMATT || !['current','update'].includes(installed.status)) return null;
  const summary={slots,max,serverRevision:revision,status:'unavailable'};
  try {
    const dir=path.join(ctx.bep,'config'), file=path.join(dir,LIMIT_FILE);
    await directory(dir);
    check((await names(dir)).includes(LIMIT_FILE));
    const before=await read(file,false);
    const text=before.toString('utf8');
    check(Buffer.from(text,'utf8').equals(before) && !/[\0]|\r(?!\n)/.test(text));
    const lines=text.split('\n');
    let previous;
    for(let i=0;i<lines.length;i++){
      if(!/^\s*MaxPlayerCount\s*=/i.test(lines[i]))continue;
      const field=/^([\t \uFEFF]*MaxPlayerCount[\t ]*=[\t ]*)([1-9]\d?)([\t ]*\r?)$/.exec(lines[i]);
      check(field && previous===undefined && Number(field[2])<=64);
      previous=Number(field[2]);
      lines[i]=field[1]+slots+field[3];
    }
    check(previous!==undefined);
    summary.current=previous;
    if(slots>max)summary.status='range';
    else if(previous===slots)summary.status='matched';
    else if(ctx.loader && ((await stat(file)).mode & 0o222n)!==0n){
      const hash=digest(before), after=Buffer.from(lines.join('\n'),'utf8');
      check(after.length<=MB);
      summary.status='ready';
      summary.revision=digest(JSON.stringify(['capacity',output.revision,game,slots,revision,hash]));
      return {summary,file,hash,after};
    }
  }catch{ /* A protected or unreadable setting must never block normal package review. */ }
  return {summary};
}

async function preview({root,profile,running=false,capacity}) {
  try{
    const review=await inspect(root,profile,false,running===true);
    if(capacity && running!==true) {
      const limit=await capacityPlan(review,capacity);
      if(limit)review.output.capacity=limit.summary;
    }
    return review.output;
  }catch(error){throw sanitized(error);}
}

// Background read-only checks use the last verified installation receipts and
// profile manifests. No DLL, server configuration or world access is needed.
async function versions({root,profile}) {
  try {
    const ctx=await context(root,profile,false,true);
    const {records}=await loadState(root), flags=await profileState(profile);
    const result=new Map();
    if(ctx.plugins) for(const entry of records.values()){
      if(!pinned(entry.id) && await directory(path.join(ctx.dest,entry.id),true))
        result.set(lower(entry.id),{id:entry.id,installed:entry.version,staged:null});
    }
    for(const name of await names(ctx.input)){
      const key=lower(name), folder=path.join(ctx.input,name);
      if(!valid(name) || pinned(name) || LOADER.test(name) || flags.disabled.has(key) ||
        flags.disabled.has(key.split('-')[1]) || (flags.listed.size && !flags.listed.has(key))) continue;
      if(!(await stat(folder)).isDirectory()) continue;
      await directory(folder);
      const file=path.join(folder,'manifest.json');
      if(!await stat(file,true) || (await names(folder)).some(f=>/\.(?:old|disabled)$/i.test(f))) continue;
      let meta;
      try {meta=parse(await read(file,true));} catch(error) {
        if(error instanceof SyntaxError) continue;
        throw error;
      }
      if(meta?.enabled===false || meta?.name!==name.split('-')[1] ||
        typeof meta.version_number!=='string' || !VER.test(meta.version_number)) continue;
      result.set(key,{id:name,installed:result.get(key)?.installed||null,staged:meta.version_number});
    }
    check(!await stat(path.join(root,LOCK),true),'A storage operation is in progress.');
    return [...result.values()];
  }catch(error){throw sanitized(error);}
}

function approvedPlan(details,packages) {
  check(Array.isArray(packages) && packages.length>0 && packages.length<=512 &&
    packages.every(valid) && new Set(packages.map(lower)).size===packages.length,
    'Choose one or more distinct packages from this review.');
  const wanted=new Set(packages);
  const seen=new Set(), stack=new Set(), dlls=new Set(), order=[];
  function visit(id) {
    if (seen.has(id)) return;
    const d=details.get(lower(id));
    check(wanted.has(id) && d?.item.id===id && ['install','update'].includes(d.item.status),
      'Only reviewed, enabled packages and approved dependencies can be applied.');
    check(!stack.has(id),'A dependency cycle prevents this selection.');
    check(!d.item.missing.length,'A required dependency is missing, disabled, protected or too old.');
    stack.add(id);
    for (const dep of d.item.required) visit(details.get(lower(dep.id)).item.id);
    stack.delete(id);
    for(const f of d.files) if (/\.dll$/i.test(f.rel)) {
      const name=lower(path.basename(f.rel));
      check(!dlls.has(name),'Two selected packages contain a DLL with the same filename.');
      dlls.add(name);
    }
    order.push(d);
    seen.add(id);
  }
  for (const id of packages) visit(id);
  return order;
}

async function stage(d,dir) {
  await fs.mkdir(dir,PRIVATE);
  await directory(d.folder);
  for (const f of d.files) {
    const parts=f.rel.split('/'), file=parts.pop();
    let src=d.folder, dst=dir;
    for(const part of parts) {
      src=path.join(src,part);
      dst=path.join(dst,part);
      await directory(src);
      if(!await directory(dst,true)) await fs.mkdir(dst,PRIVATE);
    }
    const copied=await streamAsset(path.join(src,file),true,path.join(dst,file));
    check(copied.size===f.size && copied.sha===f.sha,'A profile file changed. Refresh before applying.');
  }
  await verifyTree(dir,d.hash);
}
async function verifyTree(dir,hash) {
  await directory(dir);
  const checkTree=await inventory(dir,false,freshBudget());
  check(fingerprint(checkTree.files)===hash,'A package changed during installation.');
}

async function commit(review,order,repair=null) {
  const {ctx,state,output}=review;
  // The existing storage guard prevents launch during a switch and after an
  // interruption. Keep both trees if a rollback cannot be proved complete.
  const work=path.join(ctx.root,LOCK), added=path.join(work,'new'), previous=path.join(work,'prior');
  const journal=[], created=[];
  const sidecar=path.join(ctx.root,STATE);
  let done=false;
  await fs.mkdir(work,PRIVATE);
  async function swap(from,to,old,exists){
    const step={from,to,old,backed:false,switched:false};
    journal.push(step);
    if(exists) {
      await fs.rename(to,old);
      step.backed=true;
      if(repair){
        check(digest(await read(old,false))===repair.plan.hash,'The slot settings changed. Refresh and compare again.');
        check(!await stat(path.join(ctx.root,'.lwc-process.lock'),true),'Server is no longer stopped.');
      }
    }
    check(!await stat(to,true));
    await fs.rename(from,to);
    step.switched=true;
  }
  try {
    await fs.mkdir(added,PRIVATE);
    await fs.mkdir(previous,PRIVATE);
    if(repair){
      // Reuse the package switch lock, verification, rollback and cleanup.
      // No plugin tree or receipt is changed by a limit-only operation.
      const {capacity,plan}=repair;
      const staged=path.join(added,LIMIT_FILE), old=path.join(previous,LIMIT_FILE);
      await write(staged,plan.after);
      const fresh=await inspect(ctx.root,ctx.profile,true);
      const now=await capacityPlan(fresh,capacity);
      check(now?.summary.status==='ready' && now.summary.revision===plan.summary.revision,
        'The server, profile or slot settings changed. Refresh before approving again.');
      check(!await stat(path.join(ctx.root,'.lwc-process.lock'),true),'Server is no longer stopped.');
      await swap(staged,plan.file,old,true);
      check(digest(await read(old,false))===plan.hash);
      await directory(path.dirname(plan.file));
      check((await read(plan.file,false)).equals(plan.after),'Could not verify the saved slot limit.');
      done=true;
      return;
    }
    const records=new Map(state.records);
    for (const d of order) {
      await stage(d,path.join(added,d.item.id));
      records.set(lower(d.item.id),{id:d.item.id,version:d.item.version,hash:d.hash});
    }
    check(records.size<=1024);
    const body=Buffer.from(JSON.stringify({schema:1,items:[...records.values()]}));
    await write(path.join(added,STATE),body);
    // Repeat the review under the switch lock to catch changed inputs, held
    // process locks, new custom files, and edits after approval.
    const again=await inspect(ctx.root,ctx.profile,true);
    check(again.output.revision===output.revision,'Profile or server changed. Review the selection again.');
    for (const dir of [ctx.bep,ctx.dest]) if(!await directory(dir,true)) {
      await fs.mkdir(dir,PRIVATE);
      created.push(dir);
    }
    for(const d of order){
      check(!await stat(path.join(ctx.root,'.lwc-process.lock'),true),'Server is no longer stopped.');
      await directory(ctx.bep);
      await directory(ctx.dest);
      const id=d.item.id, dest=path.join(ctx.dest,id), old=path.join(previous,id);
      const updating=d.item.status==='update';
      if(updating) await verifyTree(dest,state.records.get(lower(id)).hash);
      await swap(path.join(added,id),dest,old,updating);
      await verifyTree(dest,d.hash);
      if(updating) await verifyTree(old,state.records.get(lower(id)).hash);
    }
    check((await loadState(ctx.root)).hash===state.hash);
    await swap(path.join(added,STATE),sidecar,path.join(previous,STATE),state.hash!==null);
    check((await loadState(ctx.root)).hash===digest(body));
    for(const d of order) await verifyTree(path.join(ctx.dest,d.item.id),d.hash);
    done=true;
  } catch(error) {
    try {
      for(const step of journal.reverse()) {
        if(repair){
          await directory(path.dirname(step.to));
          // Preserve both versions for recovery on a competing edit.
          if(step.switched)check((await read(step.to,false)).equals(repair.plan.after));
          else if(step.backed)check(!await stat(step.to,true));
        }
        if(step.switched) await fs.rename(step.to,step.from);
        if(step.backed) await fs.rename(step.old,step.to);
      }
      for(const dir of created.reverse()) await fs.rmdir(dir);
      check((await loadState(ctx.root)).hash===state.hash);
      for(const d of order) {
        const dest=path.join(ctx.dest,d.item.id);
        if(d.item.status==='update') await verifyTree(dest,state.records.get(lower(d.item.id)).hash);
        else check(!await stat(dest,true));
      }
      done=true;
    } catch {
      throw new AddonError('Recovery required. Keep the server stopped and preserve the storage switch folder.');
    }
    throw error;
  } finally {
    if(done) {
      try {await fs.rm(work,{recursive:true,force:false});}
      catch {throw new AddonError('File cleanup needs review. Keep the server stopped until the storage lock is resolved.');}
    }
  }
}

async function apply({root,profile,revision,packages,stopped,capacity,approveCapacity=false}) {
  try {
    check(stopped===true,'Stop the Valheim server before applying add-ons.');
    const review=await inspect(root,profile);
    if(approveCapacity===true){
      check(Array.isArray(packages) && packages.length===0,'Review the slot change separately from package updates.');
      const plan=await capacityPlan(review,capacity);
      check(plan?.summary.status==='ready' && plan.summary.revision===revision,
        'The server, profile or slot settings changed. Refresh before approving again.');
      await commit(review,[],{capacity,plan});
      return {installed:0,updated:0,files:1,slots:plan.summary.slots};
    }
    check(review.output.revision===revision,'Profile or server changed. Refresh and review the selection again.');
    const order=approvedPlan(review.details,packages);
    await commit(review,order);
    const installed=order.filter(d=>d.item.status==='install').length;
    return {installed,updated:order.length-installed,files:order.reduce((sum,d)=>sum+d.files.length,0)};
  } catch(error) { throw sanitized(error); }
}

// A loader may only be activated alongside explicitly approved plugins.
// The caller holds the instance/switch lock while checking this condition.
async function verifyManagedPlugins(root){
  try {
    root=await absolute(root);
    const game=path.join(root,'game'), bep=path.join(game,'BepInEx'), dest=path.join(bep,'plugins');
    await directory(game);
    const {records}=await loadState(root);
    if(!await directory(bep,true)||!await directory(dest,true))return records.size===0;
    const list=await names(dest);
    if(records.size!==list.length)return false;
    const budget=freshBudget();
    for(const name of list){
      const record=records.get(lower(name)), folder=path.join(dest,name);
      if(!record || record.id!==name || pinned(name) || !await directory(folder))return false;
      const tree=await inventory(folder,false,budget);
      if(tree.protectedFile || tree.disabled || !tree.files.some(f=>/\.dll$/i.test(f.rel)&&f.size>0) ||
         fingerprint(tree.files)!==record.hash)return false;
    }
    return true;
  }catch{return false;}
}

module.exports={preview,apply,versions,verifyManagedPlugins};
