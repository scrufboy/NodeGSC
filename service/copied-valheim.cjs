'use strict';
// Optional private operator worker. Same manager, ConPTY, state, TLS and dashboard
// as the Windows service. A copied game stays isolated from managed Steam installs.
const fs=require('node:fs'), path=require('node:path');
const {execFileSync}=require('node:child_process');
const {verifyCopy}=require('../engine/verified-copy');
function check(ok){if(!ok)throw Error('Copy preflight failed.');}
function copyProfile(base){
  check(process.platform==='win32' && fs.realpathSync.native(base)===base);
  const config=JSON.parse(fs.readFileSync(path.join(base,'private','instance.json'),'utf8'));
  const {instance,world,port,manifest,slots}=config;
  check(/^[a-f0-9-]{36}$/.test(instance)&&/^[a-zA-Z0-9_-]{1,48}$/.test(world)&&
    Number.isInteger(port)&&port>=1024&&port<=65534&&Number.isInteger(slots)&&slots>=1&&slots<=254);
  const expected=path.join(base,'fleet','instances',instance);
  const credentials=id=>id===instance ? fs.existsSync(path.join(base,'private','join.dpapi')) : false;
  const owns=(root,s)=>root===expected && s.id===instance&&s.game==='valheim-crossplay'&&s.world===world&&s.port===port&&s.slots===slots;
  const optional=['public','saveinterval','backups','backupshort','backuplong'];
  function launchAllowed(){
    if(fs.existsSync(path.join(base,'private','coordinator.json'))){
      const g=require('./ownership.cjs').gate(base),state=g.load();
      g.check(state);
      check(state.owner==='node'&&!fs.existsSync(path.join(base,'private','select.json')));
    }
    check(fs.readFileSync(config.sourcePid,'ascii').trim()==='-1');
    check(!fs.existsSync(path.join(expected,'.lwc-process.lock')) && !fs.existsSync(path.join(expected,'.lwc-switch')));
    const folder=path.join(expected,'data','worlds_local',world);
    check(fs.realpathSync.native(folder)===folder);
    const names=new Set(fs.readdirSync(folder));
    check([...names].some(n=>/^_main\.\d+\.ok$/.test(n) && ['db2','fwl2','chunks'].every(ext=>names.has(n.slice(0,-2)+ext))) &&
      [...names].some(n=>n.endsWith('.chunk')));
  }
  async function launch(root,s){
    check(owns(root,s)&&typeof s.name==='string'&&s.name.length>0&&s.name.length<=100&&!/["\x00-\x1f]/.test(s.name));
    launchAllowed();
    check(await verifyCopy(root,path.join(base,'verified.json'),manifest));
    const cwd=path.join(root,'game'),data=path.join(root,'data');
    const cmd="$ErrorActionPreference='Stop';Add-Type -AssemblyName System.Security;if(Get-Process valheim_server -ErrorAction SilentlyContinue){exit 2};"+
      "$secret=[Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes('private\\join.dpapi'),$null,[Security.Cryptography.DataProtectionScope]::CurrentUser);[Console]::OpenStandardOutput().Write($secret,0,$secret.Length)";
    const buf=execFileSync(path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),
      ['-NoProfile','-NonInteractive','-Command',cmd],{cwd:base,windowsHide:true,timeout:30000,stdio:['ignore','pipe','ignore']});
    const pw=buf.toString('utf8');buf.fill(0);
    check(pw.length>=5&&pw.length<=128&&!/[\x00-\x1f"]/.test(pw));
    const args=['-nographics','-batchmode','-name',s.name,'-world',world,'-port',String(port),'-savedir',data,'-password',pw,'-crossplay','-logFile','-'];
    for(const k of optional){
      const v=config[k];check(Number.isSafeInteger(v)&&v>=0&&v<=(k==='public'?1:31536000));
      args.push('-'+k,String(v));
    }
    launchAllowed();
    return {file:path.join(cwd,'valheim_server.exe'),cwd,lockRoot:root,args,timeoutMs:120000,
      env:{SteamAppId:'892970'},stopSignal:'CTRL_C_EVENT',redact:[pw]};
  }
  return {owns,launch,credentials};
}
async function main(){
  process.env.LWC_VALHEIM_CONPTY='1';
  const base=path.resolve(process.argv[2]);
  const verifiedCopy=copyProfile(base);
  const socket=await require('./transport.cjs').bind(base);
  const worker=await require('./runtime.cjs').runtime(base,{verifiedCopy});
  socket.activate(worker.dispatch);
  // No automatic start on worker creation. Require a deliberate dashboard command.
}
if(require.main===module)main().catch(()=>{process.exitCode=1;process.exit(1);});
module.exports={copyProfile};
