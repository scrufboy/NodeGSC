'use strict';
// The only release path for a standby game is a verified, offline handoff.
// This does not move the manager, the service, plugins or a running game.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {fingerprint,syncWorld}=require('./world-sync.cjs');
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const guard=(ok,code='BLOCKED')=>{if(!ok)throw Object.assign(Error('Check server ownership.'),{code});};
const exists=file=>!!fs.lstatSync(file,{throwIfNoEntry:false});
function regular(file){
  const st=fs.lstatSync(file);
  guard(st.isFile()&&!st.isSymbolicLink()&&st.nlink===1&&fs.realpathSync.native(file)===file);
  return st;
}
function read(file){
  guard(regular(file).size<32*1024*1024);
  return JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
}
function atomic(file,value,previous){
  const tmp=file+'.'+crypto.randomUUID()+'.tmp';
  if(exists(file))regular(file);
  fs.writeFileSync(tmp,value,{flag:'wx',mode:0o600,flush:true});
  try{
    if(previous)guard(fs.readFileSync(file).equals(previous),'CONFLICT');
    fs.renameSync(tmp,file);
  } catch(e){fs.unlinkSync(tmp);throw e;}
}
function save(file,value){atomic(file,JSON.stringify(value));}
function park(file,digest,standby){
  const held=file+'.node-gsc-standby';
  const from=standby?file:held, to=standby?held:file;
  guard(exists(from)!==exists(to),'CONFLICT');
  const current=exists(from)?from:to;
  regular(current);
  guard(hash(fs.readFileSync(current))===digest,'CONFLICT');
  if(current===from){
    guard(!exists(to));fs.renameSync(from,to);
    guard(!exists(from)&&exists(to));
  }
}
function startup(file,values){
  guard(regular(file).size<1024*1024);
  const original=fs.readFileSync(file);
  const text=original.toString('utf8');guard(Buffer.from(text).equals(original));
  const result={};let next=text;
  for(const field of ['autostart','autorestart']){
    const re=new RegExp('^'+field+'="([01])"$','gm');
    const rows=[...text.matchAll(re)];guard(rows.length===1);
    result[field]=rows[0][1];
    if(values){
      guard(['0','1'].includes(values[field]));
      next=next.replace(re,field+'="'+values[field]+'"');
    }
  }
  if(next!==text)atomic(file,Buffer.from(next),original);
  return result;
}
function gate(base){
  const priv=path.join(base,'private'),file=path.join(priv,'ownership.json');
  const setup=read(path.join(priv,'coordinator.json')),instance=read(path.join(priv,'instance.json'));
  guard(setup.revision===1&&setup.instance===instance.instance&&/^[a-f0-9-]{36}$/.test(instance.instance));
  const root=path.join(base,'fleet','instances',instance.instance);
  const dirs={node:path.join(root,'game'),windows:path.join(setup.original,'serverfiles')};
  const worlds={node:path.join(root,'data','worlds_local',instance.world),windows:setup.source};
  const exe=k=>path.join(dirs[k],'valheim_server.exe');
  const cfg=path.join(setup.original,'configs','WindowsGSM.cfg');
  const archive={node:path.join(base,'world-archive'),windows:path.join(path.dirname(path.dirname(worlds.windows)),'NodeGSC-archive')};
  const inactive=k=>k==='node'?'windows':'node';
  const idle=k=>!exists(exe(k)) && exists(exe(k)+'.node-gsc-standby') && (k==='windows'?
      fs.readFileSync(instance.sourcePid,'ascii').trim()==='-1':!exists(path.join(root,'.lwc-process.lock')));
  function validate(){
    guard(hash(fs.readFileSync(setup.ownerExe))===setup.release.toLowerCase());
    guard(hash(fs.readFileSync(path.join(base,'verified.json')))===setup.manifest.toLowerCase());
    guard(fs.realpathSync.native(base)===base&&fs.realpathSync.native(root)===root);
    guard(fs.realpathSync.native(setup.original)===setup.original);
  }
  function load(){
    const st=read(file);
    guard(['node','windows'].includes(st.owner)&&/^[a-f0-9]{64}$/.test(st.digest)&&Number.isSafeInteger(st.revision));
    return st;
  }
  function check(st){
    const other=inactive(st.owner);
    guard(!st.transition && exists(exe(st.owner))&&!exists(exe(st.owner)+'.node-gsc-standby')&&idle(other));
    guard(!exists(path.join(path.dirname(worlds[other]),'.'+instance.world+'.nodegsc-sync')),'INTERRUPTED');
  }
  async function initialize(assertOriginalStopped){
    validate();
    if(exists(file)){const st=load();check(st);return st;}
    const original=await fingerprint(worlds.windows);
    guard(original.digest===setup.initial.digest,'CONFLICT');
    const st={owner:'node',...original,settings:startup(cfg),updated:Date.now()};
    const other=await fingerprint(worlds.node);
    guard(other.revision>original.revision||other.digest===original.digest,'CONFLICT');
    await assertOriginalStopped();
    guard(fs.readFileSync(instance.sourcePid,'ascii').trim()==='-1');
    park(exe('node'),setup.digest,false);
    park(exe('windows'),setup.digest,true);
    startup(cfg,{autostart:'0',autorestart:'0'});
    check(st);save(file,st);return st;
  }
  async function mirror(st,assertStandby){
    check(st);
    const other=inactive(st.owner);
    const next=await fingerprint(worlds[st.owner]);
    const prior=await fingerprint(worlds[other]);
    // Recover an acknowledged copy if power failed between publish and journal.
    if(next.digest===prior.digest){
      guard(next.revision>st.revision||next.digest===st.digest,'CONFLICT');
    }else{
      guard(prior.digest===st.digest,'CONFLICT');
      await syncWorld({source:worlds[st.owner],destination:worlds[other],expectedDestination:st.digest,
        archiveDir:archive[other],assertIdle:async()=>{
          const live=load();guard(!live.transition&&live.owner===st.owner&&live.digest===st.digest&&idle(other));
          await assertStandby(other);return idle(other);
        }});
      const result=await fingerprint(worlds[other]);
      guard(result.digest===next.digest,'UNSTABLE');
    }
    if(st.digest!==next.digest){
      Object.assign(st,next,{updated:Date.now()});save(file,st);
    }
    return st;
  }
  async function handoff(target,assertStopped){
    validate();const st=load();check(st);
    guard(target===inactive(st.owner));
    await assertStopped();
    await mirror(st,assertStopped);
    await assertStopped();
    const first=await fingerprint(worlds[st.owner]),second=await fingerprint(worlds[target]);
    guard(first.digest===st.digest&&second.digest===st.digest,'CONFLICT');
    // Lock both launch paths before changing authority. Any interruption
    // leaves the transition recorded and prevents unattended startup.
    await assertStopped();
    park(exe(st.owner),setup.digest,true);
    save(file,{...st,transition:target});
    await assertStopped();
    guard(idle(target)&&idle(st.owner));
    guard((await fingerprint(worlds[st.owner])).digest===st.digest &&
          (await fingerprint(worlds[target])).digest===st.digest,'CONFLICT');
    startup(cfg,target==='windows'?st.settings:{autostart:'0',autorestart:'0'});
    park(exe(target),setup.digest,false);
    const next={...st,owner:target,updated:Date.now()};
    check(next);save(file,next);return next;
  }
  return {initialize,load,check,mirror,handoff,validate,worlds,root,exe,setup,cfg,instance};
}
module.exports={gate,read,save,guard,exists,regular,park,startup};
