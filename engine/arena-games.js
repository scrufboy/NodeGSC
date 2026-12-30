'use strict';

// Use direct Windows executables. A launch never interprets a batch file,
// server-supplied arguments or an executable hint from an imported plugin.
const fs=require('node:fs');
const path=require('node:path');
const catalogue=require('./builtins.json');
function define(code,appId,exe,required,port,slots,description,extra={}){
  const item=catalogue.find(p=>p.code===code&&p.appId===appId);
  if(!item)throw Error('Check server identity for '+code);
  return Object.freeze({id:code.toLowerCase(),code,appId,name:item.name,defaultPort:port,defaultSlots:slots,
    description,required:Object.freeze(required),executable:Object.freeze({win32:exe,linux:'unsupported'}),
    shutdown:Object.freeze({win32:extra.window?'window':'conpty',linux:'unsupported'}),
    storage:'installation',slotMode:'display',queryOffset:1,transport:'both',passwordLabel:'Set in configuration',
    requiresPassword:false,manual:true,...extra});
}
const definitions=Object.freeze([
  define('BoB',882430,'WindowsServer/BeastsOfBermuda/Binaries/Win64/BeastsOfBermudaServer.exe',
    ['WindowsServer/BeastsOfBermuda/Content/Paks/'],7777,12,
    'Experimental loopback session on Forest Island in Life Cycle. Verify map availability before starting.',
    {manual:false,slotMode:'launch',maxSlots:32}),
  define('HumanitZ',2728330,'HumanitZServer/Binaries/Win64/HumanitZServer-Win64-Shipping.exe',
    ['HumanitZServer/Content/Paks/','HumanitZServer/GameServerSettings.ini'],7777,8,
    'Import a prepared HumanitZServer build. Set privacy, capacity and RCON in GameServerSettings.ini. Use distinct ports.'),
  define('NoOneSurvived',2329680,'WRSH/Binaries/Win64/WRSHServer.exe',
    ['WRSH/Content/Paks/','WRSH/Saved/Config/WindowsServer/Game.ini'],7777,8,
    'Direct WRSH server builds only. Set privacy and capacity in Game.ini. Match the client game and query ports.'),
  define('Longvinter',1639880,'Longvinter/Binaries/Win64/LongvinterServer-Win64-Shipping.exe',
    ['Longvinter/Content/Paks/','Longvinter/Saved/Config/WindowsServer/Game.ini'],7777,8,
    'Import a configured Windows server. Set name, privacy, slots and Steam settings in Game.ini. Check any additional query ports.',{portSpan:3}),
  define('Automobilista2',1338040,'DedicatedServerCmd.exe',['server.cfg'],27015,12,
    'Import server.cfg with bindIP "127.0.0.1", enableHttpApi false and consecutive hostPort, queryPort and steamPort. Check LAN mode and visibility.',{portSpan:3}),
  define('OverTheTopWW2',3052620,'Over_The_Top_WWI.exe',
    ['Over_The_Top_WWI_Data/','ServerInfo.ini','ServerConfiguration.ini'],7386,32,
    'Import a configured WWI server with matching PortID and SteamQueryPortID. Check server visibility and rules first.',{window:true}),
  define('TABG',2311970,'TABG.exe',['TABG_Data/','game_settings.txt'],27015,10,
    'Import a dedicated server with Relay enabled. Port and slots are for planning. Set the name and password in game_settings.txt.',{window:true,queryOffset:0}),
]);
function inspect(root,relative){
  const dir=relative.endsWith('/');
  const parts=relative.split('/').filter(Boolean);
  let cursor=root;
  for(const part of parts){
    if(!fs.lstatSync(cursor).isDirectory())throw Error('Linked folder.');
    cursor=path.join(cursor,part);
  }
  const s=fs.lstatSync(cursor);
  if(dir?s.isDirectory():(s.isFile()&&s.size>0&&s.nlink===1))return cursor;
  throw Error('Missing or linked game data.');
}
function complete(root,d){
  try{
    if(!definitions.some(item=>item.code===d.code&&item.appId===d.appId))return false;
    for(const file of [d.executable.win32,...d.required])inspect(root,file);
    return true;
  }catch{return false;}
}
function config(root,file){
  const target=inspect(root,file);
  if(fs.statSync(target).size>1024*1024)throw Error('Check the server INI size.');
  return fs.readFileSync(target,'utf8').replace(/^\uFEFF/,'').split(/\r?\n/).map(line=>line.trim());
}
function assertValue(lines,key,value){
  const rows=lines.filter(line=>new RegExp('^"?'+key+'"?\\s*[:=]','i').test(line));
  const match=rows.length===1&&rows[0].match(/[:=]\s*"?([a-z0-9]+)"?\s*[,;]?\s*(?:\/\/.*)?$/i);
  if(!match||match[1].toLowerCase()!==String(value))throw Error('Check the server INI. Set '+key+' to '+value+' exactly once.');
}
// Reiza's server.cfg uses top-level key : value lines and nested objects.
// An HTTP interface address does not control the game sockets.
function checkRaceSettings(lines,port){
  const expected=new Map([['hostPort',String(port)],['queryPort',String(port+1)],['steamPort',String(port+2)],
    ['bindIP','"127.0.0.1"'],['enableHttpApi','false']]);
  const names=new Map([...expected.keys()].map(key=>[key.toLowerCase(),key]));
  const fail=()=>{throw Error('Check the server INI. In server.cfg set bindIP : "127.0.0.1", enableHttpApi : false and consecutive hostPort, queryPort and steamPort exactly once.');};
  if(!Number.isInteger(port)||port<1024||port>65533)fail();
  if(lines.some(row=>/[\0\r\ufffd\u2028\u2029]/.test(row)))fail();
  const rows=lines.filter(row=>row&&!row.startsWith('//'));
  if(rows[0]==='{'){
    rows.shift();
    if(rows.pop()!=='}')fail();
  }
  const stack=[];
  for(const row of rows){
    for(const match of row.matchAll(/\/\/.*|"(?:[^"\\]|\\.)*"|[a-z_]\w*|[{}\[\]"]|\/\*|\*\//gi)){
      const token=match[0];
      if(token.startsWith('//'))break;
      if(token==='"'||token==='/*'||token==='*/')fail();
      if(token==='{'||token==='['){stack.push(token==='{'?'}':']');continue;}
      if(token==='}'||token===']'){if(stack.pop()!==token)fail();continue;}
      const tail=row.slice(match.index+token.length).trimStart();
      if(match.index!==0&&!/^[:=]/.test(tail))continue;
      let key=token;
      if(token.startsWith('"')){try{key=JSON.parse(token);}catch{fail();}}
      const canonical=names.get(key.toLowerCase());
      if(!canonical)continue;
      const value=tail.slice(1).split('//',1)[0].trim().replace(/,$/,'').trimEnd();
      if(stack.length||match.index!==0||key!==canonical||tail[0]!==':'||expected.get(key)!==value)fail();
      expected.delete(key);
    }
  }
  if(stack.length||expected.size)fail();
}
function launch({cwd,server},def){
  const {port,name,slots}=server;
  const ports=['-Port='+port,'-QueryPort='+(port+1)];
  const consoleGame=args=>({args,stopSignal:'CTRL_C_EVENT',timeoutMs:150000});
  switch(def.code){
    case 'BoB':
      return consoleGame(['-GameMode','Life_Cycle','-MapName','Forest_Island','-SessionName',name.replaceAll(' ','_'),
        '-NumPlayers',String(slots),'-MultiHome=127.0.0.1',...ports,'-log','-NoVerifyGC']);
    case 'Longvinter':return consoleGame(['Longvinter','-log',...ports]);
    case 'HumanitZ':return consoleGame(['HumanitZServer','-log',...ports,'-steamservername='+name]);
    case 'NoOneSurvived':return consoleGame(['-log',...ports]);
    case 'Automobilista2':
      checkRaceSettings(config(cwd,'server.cfg'),port);
      return consoleGame([]);
    case 'OverTheTopWW2':{
      const cfg=config(cwd,'ServerInfo.ini');
      assertValue(cfg,'PortID',port);
      assertValue(cfg,'SteamQueryPortID',port+1);
      return {args:[],stopSignal:'WINDOW_CLOSE'};
    }
    case 'TABG':
      assertValue(config(cwd,'game_settings.txt'),'Relay',true);
      return {args:[],stopSignal:'WINDOW_CLOSE'};
    default:throw Error('Game files missing or incompatible.');
  }
}
module.exports={definitions,complete,launch};
