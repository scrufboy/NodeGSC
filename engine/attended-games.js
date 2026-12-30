'use strict';

// Foreground Windows games that require an operator at the machine.
// Server control stays local. No configuration is accepted from IPC.
const fs=require('node:fs');
const path=require('node:path');
const catalogue=require('./builtins.json');
function define(code,appId,exe,required,defaultPort,defaultSlots,description,extra={}){
  const match=catalogue.find(p=>p.code===code&&p.appId===appId);
  if(!match)throw Error('Check the attended game identity.');
  return Object.freeze({id:code.toLowerCase(),code,name:match.name,appId,defaultPort,defaultSlots,
    shutdown:Object.freeze({win32:'operator',linux:'unsupported'}),manual:true,
    storage:'installation',transport:'both',queryOffset:0,slotMode:'display',passwordLabel:'Local settings',
    requiresPassword:false,executable:Object.freeze({win32:exe,linux:'unsupported'}),
    required:Object.freeze(required),description,...extra});
}
const settings=['Configuration/ServerSettings.cfg','Configuration/ConsoleSettings.cfg'];
const direct=' Import a prepared server, disable automatic updates, scripts, remote control and restart hooks. Use the native server console to save and exit.';
const external=' External saves are outside manager backups. Use a dedicated Windows account and back up the game profile separately.';
const definitions=Object.freeze([
  define('HEAT',996600,'Server.exe',['Heat.exe',...settings],7450,12,'Heat with the original game console.'+direct,{launcherJob:true}),
  define('ROK',381690,'Server.exe',['ROK.exe',...settings],7350,12,'Reign of Kings with the original game console.'+direct,{launcherJob:true}),
  define('ASKA',3246670,'AskaServer.exe',['server properties.txt','AskaServer_Data/'],27015,8,
    'Use the original server properties.txt file. Set a unique save ID. Network settings come from the game.'+external,{externalSaves:true}),
  define('Riftbreaker',4114030,'bin/DedicatedServer.exe',['bin/config.cfg'],27015,4,
    'Import a configured folder with bin/config.cfg. Use the native server window to host and save. Ports are planning reservations.'+external,
    {externalSaves:true}),
  define('Dragonhold',3555820,'Dragonhold/Binaries/Win64/DragonholdServer-Win64-Shipping.exe',
    ['Dragonhold/Content/Paks/','Dragonhold/Saved/Config/WindowsServer/Game.ini'],7777,4,
    'Import an EOS-configured server. Device authentication must work on this host. No login or token is supplied.'+external,
    {externalSaves:true,queryOffset:1}),
]);
function inspect(root,relative){
  const folder=relative.endsWith('/');
  for(const part of relative.split('/').filter(Boolean)){
    if(!fs.lstatSync(root).isDirectory())throw Error('Check the server INI folder.');
    root=path.join(root,part);
  }
  const s=fs.lstatSync(root);
  if(folder?s.isDirectory():s.isFile()&&s.nlink===1&&s.size>0)return root;
  throw Error('Game files missing or linked.');
}
function approved(d){
  return definitions.find(p=>p.id===d?.id&&p.code===d.code&&p.appId===d.appId&&p.executable.win32===d.executable?.win32);
}
function complete(root,d){
  const game=approved(d);
  if(!game)return false;
  try{
    for(const file of [game.executable.win32,...game.required])inspect(root,file);
    if(game.launcherJob&&fs.existsSync(path.join(root,game.code==='HEAT'?'ROK.exe':'Heat.exe')))return false;
    return true;
  }catch{return false;}
}
function config(root,file){
  const name=inspect(root,file);
  if(fs.statSync(name).size>1024*1024)throw Error('Check the server INI size.');
  return fs.readFileSync(name,'utf8').replace(/^\uFEFF/,'').split(/\r?\n/).map(line=>line.trim())
    .filter(line=>line&&!/^(?:#|\/\/|;)/.test(line));
}
function requireValue(lines,key,expected){
  const rows=lines.filter(s=>new RegExp('^'+key+'\\s*=','i').test(s));
  const m=rows.length===1&&/^[a-z]+\s*=\s*['"]?([0-9a-z]+)['"]?\s*$/i.exec(rows[0]);
  if(!m||m[1].toLowerCase()!==String(expected))throw Error('Check the server INI. Set '+key+' to '+expected+' exactly once.');
}
function launch({cwd,server},candidate){
  const game=approved(candidate);
  if(!game||!complete(cwd,game))throw Error('Game files missing or linked.');
  const spec=args=>({args,stopSignal:'OPERATOR_EXIT'});
  if(game.launcherJob){
    const controller=config(cwd,settings[1]);
    requireValue(controller,'autoUpdate',false);
    requireValue(controller,'autoRestartTime',0);
    if(controller.some(line=>/\.(?:cmd|ps1|exe|bat)\b|(?:crash|restart|remote|script|shell|command|rcon).*=\s*['"]?(?:true|yes|[1-9])/i.test(line)))
      throw Error('Check the server INI. Disable automation and remote controls before importing.');
    requireValue(config(cwd,settings[0]),'portNumber',server.port);
    return {...spec([]),launcherJob:true};
  }
  if(game.code==='ASKA')return {...spec(['-propertiesPath',path.join(cwd,'server properties.txt')]),env:{SteamAppId:'1898300'}};
  if(game.code==='Riftbreaker')return {...spec(['config=config.cfg']),programDirectory:true};
  if(game.code==='Dragonhold')return spec(['-server','-log','-NewConsole','-AUTH_TYPE=deviceid','-EOSConfig=ServerConfig',
    '-ini:Engine:[URL]:ServerDefaultMap=ServerLobby','-ini:Engine:[URL]:CurrentGameMode=Extraction',
    '-Port='+server.port,'-QueryPort='+(server.port+1)]);
  throw Error('Unsupported attended game.');
}
module.exports={definitions,complete,launch};
