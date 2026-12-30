'use strict';
// One sign-in coordinator supervises the selected profile, never a second game.
const fs=require('node:fs'),path=require('node:path'),net=require('node:net');
const {spawn,execFileSync}=require('node:child_process');
const {gate,read,save,guard,exists,regular}=require('./ownership.cjs');
const {createCopyAlerts}=require('./copy-alerts.cjs');
const {client}=require('./client.cjs');
const wait=ms=>new Promise(done=>setTimeout(done,ms));
function stamp(dir){
  return fs.readdirSync(dir).sort().map(n=>{
    const s=fs.lstatSync(path.join(dir,n),{bigint:true});
    return n+'|'+s.size+'|'+s.mtimeNs+'|'+s.ino;
  }).join(';');
}
function sessions(){
  const ps=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
  const cmd="$ErrorActionPreference='Stop';$a=@(Get-Process -Name valheim_server,steamcmd -ErrorAction SilentlyContinue|ForEach-Object { $_.Id });[Console]::Write((ConvertTo-Json -InputObject $a -Compress))";
  const list=JSON.parse(execFileSync(ps,['-NoProfile','-NonInteractive','-Command',cmd],{windowsHide:true,timeout:15000,encoding:'utf8'}));
  guard(Array.isArray(list)&&list.every(Number.isSafeInteger));
  return list;
}
function releasePriorBoot(root,id,boot,processes=sessions){
  const file=path.join(root,'.lwc-process.lock');
  if(!exists(file))return;
  guard(regular(file).size<=2048);
  const raw=fs.readFileSync(file,'utf8');
  const lines=raw.trim().split('\n'),prior=JSON.parse(lines[0]);
  guard(lines.length<=2 && prior.id===id && /^[a-f0-9-]{36}$/.test(prior.nonce) &&
    Number.isSafeInteger(prior.owner) && Date.parse(prior.created)<boot && fs.statSync(file).mtimeMs<boot &&
    (lines.length===1 || Number.isSafeInteger(JSON.parse(lines[1]).pid)));
  guard(!processes().length&&raw===fs.readFileSync(file,'utf8'));
  const retired=path.join(root,'.retired-'+prior.nonce);
  guard(!exists(retired));
  fs.renameSync(file,retired);
}
function decision(state,boot,prior,row){
  return state.owner==='node'&&!state.transition&&prior!==boot&&!row.running&&!row.blocked&&!row.task;
}
async function main(base,boot){
  guard(Number.isSafeInteger(boot)&&boot>0&&boot<=Date.now());
  const g=gate(base),call=client(base),priv=path.join(base,'private');
  const statusFile=path.join(base,'status.json'),request=path.join(priv,'select.json'),session=path.join(priv,'boot.json');
  const mutex=net.createServer(c=>c.destroy());
  await new Promise((ok,bad)=>mutex.once('error',bad).listen('\\\\.\\pipe\\NodeGSC-Copy-'+g.instance.instance,ok));
  g.validate();
  const alerts=createCopyAlerts({configFile:g.cfg});
  const fleet=async()=>{
    const f=await call('fleet');
    guard(f.service && f.servers.length===1 && f.servers[0].id===g.instance.instance);
    return f.servers[0];
  };
  let lastFingerprint='',lastCheck=0,lastVerify=0,delay=0;
  const publish=(st,status)=>save(statusFile,{at:Date.now(),owner:st.owner,sync:{revision:st.revision,status},discord:alerts.status()});
  async function ensureWorker(){
    try{return await fleet();}catch{}
    const args=[path.join(__dirname,'copied-valheim.cjs'),base];
    const child=spawn(process.execPath,args,{cwd:base,stdio:'ignore',windowsHide:true,detached:true});
    child.on('error',()=>{});child.unref();
    for(let i=0;i<18;i++){
      await wait(1000);
      try{return await fleet();}catch{}
    }
    throw Error('Unable to start the private worker.');
  }
  const offline=async()=>{
    const r=await fleet();
    guard(!r.running&&!r.task&&!r.blocked&&!sessions().length &&
      fs.readFileSync(g.instance.sourcePid,'ascii').trim()==='-1' &&
      !exists(path.join(g.root,'.lwc-process.lock'))&&!exists(path.join(g.root,'.lwc-switch')),'IN_USE');
  };
  async function tick(){
    const st=g.load();
    try{
      if(Date.now()-lastVerify>300000){g.validate();lastVerify=Date.now();}
      g.check(st);
      const previous=exists(session)?read(session).boot:0;
      if(previous!==boot && exists(path.join(g.root,'.lwc-process.lock'))){
        const prior=JSON.parse(fs.readFileSync(path.join(g.root,'.lwc-process.lock'),'utf8').split('\n')[0]);
        if(Date.parse(prior.created)<boot)releasePriorBoot(g.root,g.instance.instance,boot);
      }
      const r=await ensureWorker();
      const history=read(path.join(base,'fleet','fleet.json'));
      await alerts.poll({events:history.events,ready:!!(r.confirmed&&r.running),owner:st.owner,server:r,now:Date.now()});
      const key=()=>stamp(g.worlds.node)+'#'+stamp(g.worlds.windows);
      const before=key();
      if(lastFingerprint!==before||Date.now()-lastCheck>=300000){
        publish(st,'copying');
        await g.mirror(st,async other=>{
          const list=sessions();
          guard(other==='windows'?(!list.length || (r.running && list.length===1 && list[0]===r.pid)):
            (!r.running&&(!list.length||(list.length===1&&list[0]===Number(fs.readFileSync(g.instance.sourcePid,'utf8'))))),'IN_USE');
        });
        lastFingerprint=key();lastCheck=Date.now();
      }
      if(exists(request)){
        const choice=read(request);
        guard(Number.isSafeInteger(choice.at)&&['windows','node'].includes(choice.owner));
        const consumed=path.join(priv,'selection-'+choice.at+'.json');
        guard(!exists(consumed));fs.renameSync(request,consumed);
        if(choice.at<=Date.now() && choice.at>Date.now()-60000 && st.owner!==choice.owner){
          const next=await g.handoff(choice.owner,offline);
          save(session,{boot});lastFingerprint='';publish(next,'synced');return;
        }
      }
      if(decision(st,boot,previous,r)){
        await offline();g.check(st);
        guard(!r.reason && r.installed);
        // One request per boot. A manual stop is never treated as a crash.
        await call('action',{action:'start',id:r.id,revision:r.revision});
        guard((await fleet()).running);
      }
      if(previous!==boot)save(session,{boot});
      publish(st,'synced');
    }catch(e){
      publish(st,['UNSTABLE','INCOMPLETE','IN_USE'].includes(e.code)?'waiting':
        ['CONFLICT','OLDER'].includes(e.code)?'conflict':'blocked');
      throw e;
    }
  }
  for(;;){
    try{await tick();delay=5000;}catch{delay=Math.min(30000,Math.max(5000,delay*2));}
    await wait(delay);
  }
}
if(require.main===module)main(path.resolve(process.argv[2]),Number(process.argv[3])).catch(()=>process.exit(1));
module.exports={decision,releasePriorBoot,stamp};
