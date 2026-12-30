'use strict';
// Local dashboard only. No service privileges, writes, imports or control of an external server.
const fs=require('node:fs');
const path=require('node:path');
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');

function check(ok){if(!ok)throw Error('Source unavailable');}
function plain(file,dir=false){
  const stat=fs.lstatSync(file);
  check((dir?stat.isDirectory():stat.isFile()&&stat.nlink===1)&&!stat.isSymbolicLink());
  check(path.relative(path.resolve(file),fs.realpathSync.native(file))==='');
  return stat;
}
function read(file,max=4096){
  check(plain(file).size<=max);
  return fs.readFileSync(file,'utf8').trim();
}
function count(dir,pattern,depth=0){
  plain(dir,true);
  const items=fs.readdirSync(dir,{withFileTypes:true});
  check(depth<10&&items.length<10000);
  let total=0;
  for(const item of items){
    check(!item.isSymbolicLink());
    if(item.isDirectory())total+=count(path.join(dir,item.name),pattern,depth+1);
    else if(item.isFile()&&pattern.test(item.name))total++;
  }
  return total;
}
async function probe(pid){
  if(pid<1)return null;
  const list=path.join(process.env.SystemRoot,'System32','tasklist.exe');
  const {stdout}=await promisify(execFile)(list,['/FI','PID eq '+pid,'/FO','CSV','/NH'],{windowsHide:true,timeout:3500});
  return new RegExp('^"valheim_server\\.exe","'+pid+'",','im').test(stdout)?true:null;
}
async function inspect(profile,alive=probe){
  if(!fs.existsSync(profile))return null;
  try{
    const {slot,serverRoot,saveRoot}=JSON.parse(read(profile));
    check(Number.isSafeInteger(slot)&&slot>0&&slot<10000);
    for(const dir of [serverRoot,saveRoot]){
      check(path.isAbsolute(dir)&&!/^[/\\]{2}/.test(dir));
      plain(dir,true);
    }
    const source=path.join(serverRoot,String(slot)), game=path.join(source,'serverfiles');
    plain(path.join(game,'valheim_server.exe'));
    const cfg=read(path.join(source,'configs','WindowsGSM.cfg'),1024*1024);
    function field(key){
      const lines=cfg.split(/\r?\n/).filter(line=>line.startsWith(key+'='));
      check(lines.length===1);
      return lines[0].slice(key.length+1).replace(/^"(.*)"$/,'$1');
    }
    const name=field('servername'),world=field('servermap'),port=Number(field('serverport'));
    check(/^[\p{L}\p{N} _.,!#()'’&+~-]{1,96}$/u.test(name)&&/^[\p{L}\p{N}_ !-]{1,80}$/u.test(world));
    check(Number.isInteger(port)&&port>0&&port<65535);
    const args=field('serverparam');
    const saves=[...args.matchAll(/(?:^|\s)-savedir\s+(?:"([^"]+)"|([^\s"]+))/ig)];
    check(saves.length===1&&!/(?:^|\s)-(?:world|port)\s/i.test(args));
    const active=saves[0][1]||saves[0][2];
    check(path.isAbsolute(active)&&path.relative(saveRoot,active)==='');
    const folder=path.join(saveRoot,'worlds_local',world);
    plain(folder,true);
    const files=fs.readdirSync(folder,{withFileTypes:true});
    check(files.length>0&&files.every(f=>f.isFile()&&!f.isSymbolicLink()));
    const names=new Set(files.map(f=>f.name));
    check(files.some(f=>/^_main\.\d+\.db2$/.test(f.name)&&names.has(f.name.slice(0,-3)+'fwl2')));
    const plugins=count(path.join(game,'BepInEx','plugins'),/\.dll$/i);
    const patchers=count(path.join(game,'BepInEx','patchers'),/\.dll$/i);
    let running=null;
    try{
      const dir=path.join(source,'cache');
      const pid=Number(read(path.join(dir,'pid'),64));
      if(Number.isSafeInteger(pid)&&pid>0&&pid<4294967296&&/^valheim_server(?:\.exe)?$/i.test(read(path.join(dir,'processName'),128)))
        running=(await alive(pid))===true?true:null;
    }catch{}
    return {available:true,managedBy:'WindowsGSM',slot,name,world,port,running,plugins,patchers,
      worldFiles:files.length,autoStart:field('autostart')==='1',crossplay:/(?:^|\s)-crossplay(?:\s|$)/i.test(args)};
  }catch{return {available:false};}
}
function reader(profile){
  let expires=0,pending;
  return ()=>{
    if(!pending||Date.now()>=expires){pending=inspect(profile);expires=Date.now()+15000;}
    return pending;
  };
}
module.exports={inspect,reader};
