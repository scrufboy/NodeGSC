'use strict';
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {createManager}=require('../engine/manager');
const {createObserver}=require('../engine/observer');
const {readiness}=require('../engine/readiness');
const {signedSteamTool}=require('../engine/steam-tool');
const {runStartup}=require('../engine/startup-plan');

const games=new Set(['practice','valheim','valheim-crossplay']);
const actions=new Set(['create','edit','preview','policy','start','stop','restart','backup','restore','recover','archive','command','password','install','update']);
function check(ok,message='This action is unavailable in service mode.'){
  if(!ok)throw Object.assign(Error(message),{expose:true});
}
function fileBytes(name,max){
  const info=fs.lstatSync(name);
  if(!info.isFile()||info.nlink!==1||info.size>max||fs.realpathSync.native(name)!==name)throw Error('Unsafe service file.');
  return fs.readFileSync(name);
}
function save(file,value){
  const next=file+'.'+crypto.randomUUID()+'.tmp';
  fs.writeFileSync(next,value,{flag:'wx',mode:0o600,flush:true});
  try{fs.renameSync(next,file);}
  catch(error){fs.unlinkSync(next);throw error;}
}
// No access to Electron user profiles, DPAPI records or renderer key files.
function vault(home,key){
  if(key.length!==32)throw Error('Invalid private key.');
  const records=new Map();
  const filename=id=>path.join(home,'instances',id,'service.credential');
  return {
    read(id){
      if(!records.has(id)){
        if(!fs.existsSync(filename(id)))return;
        const bytes=fileBytes(filename(id),100);
        const d=crypto.createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));
        d.setAAD(Buffer.from(id));d.setAuthTag(bytes.subarray(12,28));
        records.set(id,Buffer.concat([d.update(bytes.subarray(28)),d.final()]).toString('utf8'));
      }
      return records.get(id);
    },
    write(id,value){
      check(typeof value==='string'&&/^[a-zA-Z0-9_][a-zA-Z0-9_.-]{7,63}$/.test(value),'Choose a password of 8 to 64 letters, digits, underscores, periods or hyphens.');
      const iv=crypto.randomBytes(12);
      const c=crypto.createCipheriv('aes-256-gcm',key,iv);
      c.setAAD(Buffer.from(id));
      const encrypted=Buffer.concat([c.update(value,'utf8'),c.final()]);
      save(filename(id),Buffer.concat([iv,c.getAuthTag(),encrypted]));
      records.set(id,value);
    }
  };
}
async function runtime(root,{fixture=false,verifiedCopy}={}){
  const home=path.join(root,'fleet');
  if(fs.realpathSync.native(home)!==home)throw Error('Unexpected service home.');
  const store=path.join(home,'fleet.json');
  const credentials=vault(home,fileBytes(path.join(root,'private','vault.key'),32));
  const tool=path.join(root,'tools','steamcmd.exe');
  const steam=!fixture&&await signedSteamTool(tool)?tool:undefined;
  let closing=false,tail=Promise.resolve(),queued=0;
  function enqueue(fn){
    if(closing||queued>=32)return Promise.reject(Error('Queue unavailable.'));
    queued++;
    const task=tail.then(()=>{check(!closing,'Service is stopping.');return fn();});
    tail=task.then(()=>{queued--;},()=>{queued--;});
    return task;
  }
  function read(){
    if(!fs.existsSync(store))return null;
    const data=JSON.parse(fileBytes(store,16*1024*1024));
    const ids=new Set();
    if(!Array.isArray(data.servers)||data.servers.length>200||!Array.isArray(data.events))throw Error('Invalid service storage.');
    for(const s of data.servers){
      check(games.has(s.game)&&(!fixture||s.game==='practice')&&!s.branch&&
        /^[0-9a-f-]{36}$/.test(s.id)&&!ids.has(s.id),'Unsupported service profile.');
      ids.add(s.id);
    }
    return data;
  }
  const manager=await createManager({
    home,read,timers:!fixture,write:data=>save(store,JSON.stringify(data)),live:!fixture,steam,verifySteam:signedSteamTool,
    verifiedCopy,credentials:verifiedCopy ? verifiedCopy.credentials : credentials.read,enqueue,paused:()=>closing,logger:{warn(){},error(){}}
  });
  const observer=createObserver(fixture?{platform:'test'}:{});
  let host,reading,last=0;
  const version=require('../package.json').version;
  function fleet(){
    const data=manager.fleet();
    if(!reading&&Date.now()-last>2500){
      last=Date.now();
      reading=observer.sample().then(v=>{host=v;}).catch(()=>{}).finally(()=>{reading=null;});
    }
    const external=host?.external?.filter(p=>!data.servers.some(s=>s.pid===p.pid))||[];
    return {...data,servers:data.servers.map(s=>({...s,serviceManaged:true})),
      games:data.games.filter(g=>games.has(g.id)&&(!fixture||g.id==='practice')),
      portable:false,service:true,version,host:host&&{...host,external},
      metrics:{memoryMB:process.memoryUsage().rss/1048576,cpuPercent:null}};
  }
  function action(body){
    check(body&&Object.getPrototypeOf(body)===Object.prototype&&actions.has(body.action));
    const {action,id}=body;
    if(verifiedCopy)check(['start','stop','backup'].includes(action),'Use the original manager for settings on a linked copy.');
    const existing=manager.fleet().servers.find(s=>s.id===id);
    if(action==='preview')return manager.act({action,schedule:body.schedule},'Desktop');
    if(action!=='create')check(existing,'Unknown service instance.');
    const game=action==='create'?body.game:existing.game;
    check(games.has(game)&&(!fixture||game==='practice'));
    if(body.revision!==undefined&&action!=='create')check(existing.revision===body.revision,'Settings changed. Refresh before continuing.');
    if(action==='command')check(game==='practice');
    if(action==='install'||action==='update'||(action==='create'&&game!=='practice'))check(steam&&game!=='practice','Service SteamCMD is unavailable.');
    if(action==='password'){
      check(game!=='practice'&&!existing.archived&&!existing.running&&!existing.blocked&&!existing.task);
      credentials.write(id,body.password);
      return {id};
    }
    check(!body.branch||body.branch==='public','Only the public branch is enabled.');
    return manager.act({...body,branch:undefined},'Desktop');
  }
  async function dispatch(method,...args){
    check(!closing,'Service is stopping.');
    switch(method){
      case 'fleet':return fleet();
      case 'detail':return manager.detail(args[0]);
      case 'action':return enqueue(()=>action(args[0]));
      case 'readiness':return readiness({home,fleet:manager.fleet(),steam,verifySteam:signedSteamTool,encryption:true});
      case 'library':return {catalog:{local:[],more:[],installedCount:0,builtInCount:0},legacy:[]};
      case 'startupStatus':return {supported:false,service:true};
      case 'discord':case 'control':case 'watch':return {enabled:false,supported:false};
      default:check(false);
    }
  }
  return {dispatch,
    startup:()=>enqueue(()=>runStartup({
      fleet:()=>manager.fleet(),paused:()=>closing,
      start:s=>manager.act({action:'start',id:s.id,revision:s.revision},'Startup'),
      onSkip:(s,reason)=>manager.startupSkipped(s,reason)
    })),
    async close(){
      closing=true;observer.close();
      await manager.close();
      await tail;
    }};
}
module.exports={runtime};
