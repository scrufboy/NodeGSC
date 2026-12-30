'use strict';

// All three require a previously configured, licensed installation. No account,
// activation or EULA operation is performed here.
const fs=require('node:fs');
const path=require('node:path');
const catalogue=require('./builtins.json');
const configPath='ServerProfile/dedicated_server/dedicatedServerConfig.xml';
function entry(code,appId,program,files,defaultPort,defaultSlots,maxSlots,description){
  const row=catalogue.find(p=>p.code===code&&p.appId===appId);
  if(!row)throw Error('Check catalogue identity for '+code);
  return Object.freeze({id:code.toLowerCase(),code,name:row.name,appId,manual:true,storage:'installation',
    executable:Object.freeze({win32:program,linux:'unsupported'}),shutdown:Object.freeze({win32:'conpty',linux:'unsupported'}),
    required:Object.freeze(files),requiresPassword:false,passwordLabel:'Configured locally',slotMode:'display',
    defaultPort,defaultSlots,maxSlots,description,transport:'both',queryOffset:0});
}
const definitions=Object.freeze([
  ...['22','25'].map(v=>entry('FarmingSimulator'+v,null,'x64/FarmingSimulator20'+v+'Game.exe',
    [configPath,'ServerProfile/gameSettings.xml'],10823,8,16,
    'Import an activated standalone FS'+v+' installation with its configured profile under ServerProfile. Start only the game process. Disable web panel auto-start. Match the game port and capacity.')),
  entry('SCPSL',996560,'LocalAdmin.exe',['SCPSL.exe','hoster_policy.txt'],7777,20,64,
    'Import a prepared SCP server with local AppData, a port-specific config and completed first run. LocalAdmin owns the game process. Check for a clean child exit before relying on backups.'),
]);
function file(root,relative){
  const parts=relative.split('/');
  for(const part of parts){
    if(!fs.lstatSync(root).isDirectory())throw Error('Check the server INI folder.');
    root=path.join(root,part);
  }
  const stat=fs.lstatSync(root);
  if(!stat.isFile()||stat.size===0||stat.nlink!==1)throw Error('Check the server INI and runtime.');
  return root;
}
function contents(root,relative){
  const name=file(root,relative);
  if(fs.statSync(name).size>1024*1024)throw Error('Check the server INI size.');
  return fs.readFileSync(name,'utf8').replace(/^\uFEFF/,'');
}
function complete(root,d){
  const match=definitions.find(x=>x.id===d.id&&x.code===d.code&&x.appId===d.appId);
  if(!match)return false;
  try{
    for(const relative of [match.executable.win32,...match.required])file(root,relative);
    if(d.code==='SCPSL'){
      const policy=contents(root,'hoster_policy.txt').split(/\r?\n/).filter(l=>/^\s*gamedir_for_configs\s*:/i.test(l));
      return policy.length===1&&/^\s*gamedir_for_configs:\s*true\s*$/.test(policy[0])&&fs.lstatSync(path.join(root,'AppData')).isDirectory();
    }
    return true;
  }catch{return false;}
}
function launch({cwd,server},d){
  if(!complete(cwd,d))throw Error('Game files missing or incomplete.');
  if(d.code==='SCPSL'){
    const folder='AppData/config/'+server.port+'/';
    try{
      file(cwd,folder+'config_gameplay.txt');
      file(cwd,folder+'config_localadmin.txt');
    }catch{throw Error('Check the server INI. Expected prepared LocalAdmin and gameplay settings for the selected port.');}
    return {args:[String(server.port),'--noSetCursor','--noTerminalTitle','--config',path.join(cwd,folder,'config_localadmin.txt')],
      stopSignal:'CONPTY_EXIT',stopLine:'exit'};
  }
  const xml=contents(cwd,configPath).replace(/<!--[\s\S]*?-->/g,'');
  const matches=Array.from(xml.matchAll(/<port>\s*(\d+)\s*<\/port>/gi));
  if(matches.length!==1||Number(matches[0][1])!==server.port||/<!DOCTYPE|<!ENTITY/i.test(xml))
    throw Error('Check the server INI. Match the game port to dedicatedServerConfig.xml.');
  return {args:['-name','FarmingSimulator20'+d.code.slice(-2),'-profile',path.join(cwd,'ServerProfile'),'-server'],
    stopSignal:'CTRL_C_EVENT',timeoutMs:180000};
}
module.exports={definitions,complete,launch};
