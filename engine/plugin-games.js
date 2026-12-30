'use strict';
// Additional catalogue games are attended Windows sessions. A packaged
// recipe can select a relative file, never a shell or a user-supplied path.
// No background starts, API commands, scripts, inferred saves or remote stop.
const path=require('node:path'), fs=require('node:fs');
const {plugins}=require('./game-ports.json');
const approved=new Map();
const definitions=[];
// A shared Source launcher can belong to the bare SDK or a different game.
// Check the payload even for legacy recipes without a -game argument.
const legacySource={ageofchivalry:'ageofchivalry',alienswarm:'swarm',darkmessiahofmightandmagic:''};
const win64Source=new Set(['iosoccer','pvkii','tf2_vr']);
const looseMaps=new Set(['hldm','svencoop','l4d','mcv','dystopia','ageofchivalry','alienswarm',
  'bms','doi','insmod',...win64Source]);
const trustedFile = file => typeof file==='string' && file.split('/').every(part =>
  /^[a-z0-9_][a-z0-9_ .-]*$/i.test(part) && !/[ .]$/.test(part) && !/^(?:aux|prn|con|nul|com\d|lpt\d)(?:\.|$)/i.test(part));
for(const p of plugins) {
  if (p.target || p.platform!=='win32') continue;
  if (!trustedFile(p.executable) || !/\.exe$/i.test(p.executable) ||
      !/^[a-z0-9_-]+$/.test(p.code) || (p.runtime && !trustedFile(p.runtime)) ||
      !Number.isInteger(p.port) || p.port<1024 || p.port>65534) throw Error('Invalid Windows plugin '+p.code);
  const id='port-'+p.code;
  if(p.sourceDir&&(!/^[a-z0-9_]+$/.test(p.sourceDir)||!/^[a-z0-9_]+$/i.test(p.map)))
    throw Error('Invalid game directory or map.');
  const args=JSON.stringify(p.recipe);
  const mode=args.includes('{maxPlayers}')?'launch':'display';
  const offset=(p.query || p.port)-p.port;
  const needsWorld=args.includes('{map}') && !p.map;
  const instructions=[
    'Experimental Windows plugin. Use an isolated test environment. Set passwords and access controls in the server configuration before starting. A game may advertise publicly or listen on every interface.',
    'Stay at the console and use the game to save and exit. Back up external saves separately.',
    p.sourceDir?'Requests loopback, LAN mode and no master registration. Verify all listeners and check game settings for overrides.':'',
    p.sourceDir&&!looseMaps.has(p.code)?'Verify that '+p.sourceDir+' can load '+p.map+' from its maps or mounted content.':'',
    p.code==='hldm'?'Use a separate Half-Life installation. A missing steam_appid.txt is created with ID 70 in the private copy on startup. Existing IDs must match.':'',
    p.code==='tf2_vr'?'Prepare the Team Fortress 2 base files first.':'',
    p.code==='dystopia'?'Use the Win32 dedicated server with bin/win32 and the Dystopia content depot.':'',
    !args.includes('{port}')?'Match the configured server port to the reservation here.':'',
    p.query && !args.includes('{queryPort}')?'Check the query port in the game configuration.':'',
    needsWorld?'Enter the game map or world identifier in World.':'',
    p.runtime?'Prepare '+p.executable+' and '+p.runtime+' in the server folder.':'',
    p.needsWork?'The original author marked this plugin for review.':'',
  ].filter(Boolean);
  const def=Object.freeze({id,code:id,pluginCode:p.code,family:'plugin',name:p.name,appId:p.steam,
    executable:Object.freeze({win32:p.executable,linux:'unsupported'}),defaultPort:p.port,queryOffset:offset,
    portSpan:2,extraPorts:Object.freeze(p.code==='ancestorslegacy'?[4610]:[]),transport:'both',defaultSlots:p.slots||8,
    shutdown:process.platform==='win32'?'operator':'unsupported',manual:p.install!=='steam',
    storage:'installation',externalSaves:true,experimental:true,trial:null,slotMode:mode,requiresPassword:false,
    description:instructions.join(' '),passwordLabel:'Set in game settings'});
  approved.set(id,{p,def,needsWorld});
  definitions.push(def);
}
Object.freeze(definitions);

function lookup(game) {
  const item=approved.get(game?.id);
  return item && item.def===game ? item : null;
}
function reservation(game,port) {
  const offsets=Array.from({length:game.portSpan||2},(_,i)=>port+i);
  if (game.pluginCode) offsets.push(port+game.queryOffset,...game.extraPorts);
  return [...new Set(offsets)];
}

function regular(root,rel) {
  const parts=rel.split('/');
  let item=root;
  for(const [i,part] of parts.entries()) {
    item=path.join(item,part);
    const stat=fs.lstatSync(item);
    if (i<parts.length-1) {
      if (!stat.isDirectory()) throw Error('Game files missing or linked.');
    } else if (!stat.isFile() || stat.nlink!==1 || !stat.size) throw Error('Game files missing or linked.');
  }
  return item;
}
// Inspect the PE signature and image type without loading the image.
function machineType(file,dll=false) {
  const fd=fs.openSync(file,'r');
  try {
    const head=Buffer.alloc(64);
    if (fs.readSync(fd,head,0,64,0)!==64 || head.readUInt16LE()!==0x5a4d) return false;
    const offset=head.readUInt32LE(60);
    if (offset<64 || fs.readSync(fd,head,0,64,offset)!==64 || head.readUInt32LE()!==0x4550) return false;
    const flags=head.readUInt16LE(22), machine=head.readUInt16LE(4), magic=head.readUInt16LE(24);
    if (!(flags&2) || !!(flags&0x2000)!==dll) return false;
    return ((machine===0x8664 && magic===0x20b)||(machine===0x14c && magic===0x10b)) && machine;
  } finally { fs.closeSync(fd); }
}
// Other GoldSrc games also install the valve directory and crossfire.bsp.
// Never accept or overwrite a sibling game's Steam identity.
function halfLifeMarker(folder,create=false) {
  const file=path.join(folder,'steam_appid.txt');
  if(!fs.lstatSync(file,{throwIfNoEntry:false})){
    if(!create)return true;
    fs.writeFileSync(file,'70',{flag:'wx',flush:true,mode:0o600});
  }
  const marker=regular(folder,'steam_appid.txt');
  return fs.statSync(marker).size<=4 && ['70','70\n','70\r\n'].includes(fs.readFileSync(marker,'latin1'));
}
function prepareHalfLife(folder,game) {
  if(lookup(game)?.p.code!=='hldm'||!complete(folder,game)||!halfLifeMarker(folder,true))
    throw Error('Check the private Half-Life installation and steam_appid.txt. Expected game ID 70.');
}
function checkMod(folder,p,machine) {
  if(p.code==='hldm'&&!halfLifeMarker(folder))return false;
  const legacy=Object.hasOwn(legacySource,p.code);
  const mod=legacy?legacySource[p.code]:p.sourceDir;
  if(!legacy&&!mod)return false;
  const gold=p.code==='hldm'||p.code==='svencoop';
  if(p.code==='dystopia'){
    if(machine!==0x14c)return false;
    for(const dll of ['server.dll','engine.dll','dedicated.dll'])
      if(machineType(regular(folder,'bin/win32/'+dll),true)!==machine)return false;
  }else{
    const x64=win64Source.has(p.code);
    const prefix=mod?mod+'/':'';
    if(legacy||x64){
      if(machine!==(x64?0x8664:0x14c)||p.executable!==(x64?'srcds_win64.exe':'srcds.exe'))return false;
      for(const file of ['engine.dll','dedicated.dll'])
        if(machineType(regular(folder,(x64?'bin/x64/':'bin/')+file),true)!==machine)return false;
    }
    if(legacy||x64||['bms','doi','insmod'].includes(p.code))
      regular(folder,mod?prefix+'gameinfo.txt':'GameInfo.txt');
    if(p.code==='darkmessiahofmightandmagic'){
      // Root-level GameInfo and bin/server.dll alone are not unique to this game.
      for(const part of ['dir','000','001','002'])regular(folder,'vpks/depot_2144_'+part+'.vpk');
    }
    const library={hldm:'dlls/hl.dll',svencoop:'dlls/server.dll',mcv:'bin/win64/server.dll'}[p.code]
      || (x64?'bin/x64/server.dll':'bin/server.dll');
    if(machineType(regular(folder,prefix+library),true)!==machine)return false;
  }
  if(!looseMaps.has(p.code))return true;
  if(!/^[a-z0-9_]+$/i.test(p.map))return false;
  // Team Fortress VR mounts the base TF2 map. The original Insurgency mod
  // shares its DLL path with the later game but has different map sidecars.
  const map=(p.code==='tf2_vr'?'tf':mod)+'/maps/'+p.map;
  if(p.code==='insmod')for(const ext of ['.imc2','.sps'])regular(folder,map+ext);
  const file=regular(folder,map+'.bsp');
  const fd=fs.openSync(file,'r');
  try {
    const head=Buffer.alloc(4);
    if(fs.readSync(fd,head,0,4,0)!==4)return false;
    const size=fs.fstatSync(fd).size;
    return gold?size>124&&head.readUInt32LE(0)===30:size>1036&&head.toString('latin1')==='VBSP';
  } finally {fs.closeSync(fd);}
}
function complete(folder,game) {
  const row=lookup(game);
  if(!row) return false;
  try {
    if(!path.isAbsolute(folder)||path.relative(folder,fs.realpathSync.native(folder))||
        !fs.lstatSync(folder).isDirectory())return false;
    const machine=machineType(regular(folder,row.p.executable));
    const source=row.p.sourceDir||/(?:^|\/)srcds(?:_[a-z0-9]+)?\.exe$/i.test(row.p.executable);
    if(!machine||(source&&!checkMod(folder,row.p,machine)))return false;
    const {runtime,code}=row.p;
    if(runtime)regular(folder,code==='cryofall'?'Binaries/Server/'+runtime:runtime);
    if(['fabricmc','spigot'].includes(code)){
      const eula=regular(folder,'eula.txt');
      if(fs.statSync(eula).size>16384)return false;
      const declarations=fs.readFileSync(eula,'utf8').split(/\r?\n/).filter(l=>/^\s*eula\s*=/i.test(l));
      if(declarations.length!==1||!/^eula=true$/i.test(declarations[0].trim()))return false;
    }
    return true;
  }catch{return false;}
}

function launch({cwd,server},game) {
  const row=lookup(game);
  if (!row||server.game!==game.id||!complete(cwd,game))throw Error('Game files missing or incompatible with this plugin.');
  const {p,needsWorld}=row;
  const {name,port,slots,world}=server;
  if(!/^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,63}$/u.test(name)||!/^[a-z0-9][a-z0-9_-]{0,47}$/i.test(world)||
      !Number.isSafeInteger(slots)||slots<1||slots>254||
      reservation(game,port).some(n=>!Number.isInteger(n)||n<1024||n>65535))throw Error('Check the server INI, name, slots and plugin ports.');
  const fields={name,port,maxPlayers:slots,queryPort:port+game.queryOffset,
    map:needsWorld||p.code==='vrising'?world:p.map,ip:'127.0.0.1',
    param:[],serverFiles:cwd,dataDir:path.join(cwd,'NodeGSCData')};
  const args=require('./game-ports').plan(p.code,fields);
  return {args,stopSignal:'OPERATOR_EXIT',programDirectory:p.code==='cryofall'||p.code==='dystopia'};
}
module.exports={definitions,reservation,complete,launch,prepareHalfLife};
