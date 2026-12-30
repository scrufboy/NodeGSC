'use strict';

// Interactive client only. The worker owns the fleet, credentials, alerts,
// schedules and process locks. Closing this process must never signal it.
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const root = path.resolve(__dirname, '..');
const ui = pathToFileURL(path.join(root, 'ui', 'index.html')).href;
const channels = [
  'fleet', 'detail', 'action', 'readiness', 'library', 'startupStatus', 'discord', 'control', 'watch',
  'setStartup', 'profiles', 'installer', 'join', 'saveControl', 'saveDiscord', 'mods', 'checkPlugin', 'folder', 'tray'
];
const reads = new Set(['fleet','library','startupStatus','readiness','discord','control']);
const actions = new Set(['preview','create','edit','policy','archive','recover','start','stop','restart','backup','restore','command','password','install','update']);
const valheim = id=>id==='valheim'||id==='valheim-crossplay';
const policy = ['schedule','backupSchedule','backupOnStop','deferIfPlayers'];
const fields = [...policy,'name','port','slots','autoStart'];
const unsupported = 'This operation requires the desktop app or service configuration.';
const offline = 'Cannot reach the local Node GSC service. Check that the worker is running.';

function pick(input, keys) {
  return Object.fromEntries(keys.filter(k=>Object.hasOwn(input,k)).map(k=>[k,input[k]]));
}
// Reject an unexpected private field before crossing the renderer boundary.
// The service separately owns redaction of text, console and event messages.
function publicReply(value) {
  if(value===null||typeof value!=='object')return value;
  for(const key of Object.keys(value)){
    if(/^(?:token|ca|authorization|(?:api|private|session)?key|credentials?|password|secret|webhook|joinCode|botToken|accessToken)$/i.test(key))
      throw Error('Private response.');
    publicReply(value[key]);
  }
  return value;
}
function eligible(game) {
  return !!game && (game.id==='practice' || (!game.pluginCode && typeof game.shutdown==='string' &&
    !['operator','manual','unsupported'].includes(game.shutdown)));
}
function actionBody(body, rows, creatable, steam) {
  if(!body || typeof body!=='object' || Array.isArray(body) || !actions.has(body.action))return null;
  const {action,id,revision}=body;
  if(action==='preview')return typeof body.schedule==='string'?{action,schedule:body.schedule}:null;
  const target=rows.get(id);
  if(action==='create'){
    if(!creatable.has(body.game))return null;
  }else if(!target?.managed || !Number.isSafeInteger(revision) || revision!==target.revision)return null;
  const payload=action==='create'?{action,game:body.game,world:body.world}:{action,id,revision};
  if(body.branch && body.branch!=='public')return null;
  if(['create','edit','policy'].includes(action)){
    // The shared editor can contain a whole status row. Only forward editable
    // settings. An existing game's profile, permissions and branch stay fixed.
    if(action==='edit'&&body.game!==target.game)return null;
    if(body.updateOnRestart===true){
      if(!steam || !valheim(action==='create'?body.game:target.game))return null;
      payload.updateOnRestart=true;
    }
    Object.assign(payload,pick(body,action==='policy'?policy:fields));
  }else if(action==='password'){
    if(!valheim(target.game)||target.running||target.blocked||typeof body.password!=='string'||
      !/^[a-zA-Z0-9_][a-zA-Z0-9_.-]{7,63}$/.test(body.password))return null;
    payload.password=body.password;
  }else if(action==='install'||action==='update'){
    if(!steam||!valheim(target.game)||target.running||target.blocked)return null;
  }else if(action==='command'){
    if(target.game!=='practice'||!['help','save','status'].includes(body.line))return null;
    payload.line=body.line;
  }else if(action==='restore'){
    if(typeof body.name!=='string'||!/^\d{17}-[A-Za-z0-9_-]{43}$/.test(body.name))return null;
    payload.name=body.name;
  }
  if(Object.values(payload).some(v=>!['string','boolean','number'].includes(typeof v)))return null;
  return payload;
}

function privateCopy(base, local, confirm, options={}) {
  const {roster, coordinator, pending, stopped, selectOwner}=require('./copy-roster.cjs');
  const scout=roster(base, options);
  const readFleet=()=>local('fleet');
  const row=async id=>(await readFleet()).servers.find(s=>s.id===id);
  const status=()=>coordinator(base,options.now);
  function startBlock(info){
    if(!info)return 'Waiting for a current host status.';
    if(info.owner==='windows')return 'WindowsGSM is the selected host. If it is already open, start the server there manually.';
    if(!['synced','waiting'].includes(info.sync.status)||pending(base))return 'Wait for the world sync and host selection to finish.';
    return '';
  }
  let selecting=false;
  return async(method,...args)=>{
    if(method==='discord')return status()?.discord??{supported:false,enabled:false,status:'unavailable'};
    if(method==='action'){
      const {action,id,revision}=args[0];
      if(selecting)throw Error('Host request pending.');
      if(action==='selectOwner'){
        selecting=true;
        try{return await selectOwner(base,readFleet,args[0],confirm,options.now);}
        finally{selecting=false;}
      }
      if(!['start','stop','backup'].includes(action))throw Error('Unavailable on a verified copy.');
      if(action==='start'){
        const reason=startBlock(status());
        if(reason)throw Object.assign(Error(reason),{expose:true});
      }
      if(action==='stop')await scout.guardStop(()=>row(id),revision);
    }
    const result=await local(method,...args);
    if(method==='detail'){
      const server=await scout.display(await row(args[0]));
      return {...result,players:server?.players??null};
    }
    if(method!=='fleet')return result;
    const servers=await Promise.all(result.servers.map(s=>scout.display(s)));
    const info=status(), reason=startBlock(info);
    let canSelectOwner=false;
    try{
      canSelectOwner=!!info && !selecting && ['synced','waiting'].includes(info.sync.status) &&
        !pending(base) && stopped(base,result);
    }catch{ /* Uncertain state is read-only. */ }
    return {...result,verifiedCopy:true,copyStatus:info,canSelectOwner,discord:info?.discord.enabled??false,
      servers:servers.map(s=>reason&&!s.running?{...s,reason}:s)};
  };
}

function bridge(call,quit,external=async()=>null,copy=false) {
  let rows=new Map(),creatable=new Set(),steam=false;
  return async function invoke(method,...args){
    if(method==='tray'){
      setImmediate(quit);
      return {value:true};
    }
    if(method==='action'&&args.length===1){
      const request=args[0];
      const target=rows.get(request?.id);
      const body=copy && request?.action==='selectOwner' && target?.managed && !target.running &&
        !target.blocked && Number.isSafeInteger(request.revision) && request.revision===target.revision &&
        ['windows','node'].includes(request.owner)
        ?pick(request,['action','id','revision','owner']):actionBody(request,rows,creatable,steam);
      if(!body)return {error:'Unsupported service action or outdated server selection. Refresh and check the server.'};
      args=[body];
    }else if(method==='watch'&&rows.has(args[0])&&args[1]==='status'&&args[2]===undefined&&args.length<=3){
      args=args.slice(0,2);
    }else if(!(method==='detail'&&args.length===1&&rows.has(args[0]))&&!(reads.has(method)&&!args.length)){
      return {error:unsupported};
    }
    try{
      const result=await call(method,...args);
      if(method==='fleet'){
        if(result?.service!==true || !Array.isArray(result.servers)||!Array.isArray(result.games))throw Error();
        publicReply(result);
        const games=new Map(result.games.map(g=>[g.id,g]));
        if(result.servers.some(s=>!games.has(s.game)))throw Error();
        steam=result.steam===true;
        creatable=new Set(result.games.filter(g=>eligible(g)&&(g.id==='practice'||(steam&&valheim(g.id)))).map(g=>g.id));
        const entries=result.servers.map(s=>[s.id,{game:s.game,revision:s.revision,running:s.running,blocked:s.blocked,
          managed:eligible(games.get(s.game))&&s.serviceManaged===true&&(!s.branch||s.branch==='public')}]);
        rows=new Map(entries);
        return {value:{...result,service:true,portable:false,steam,externalValheim:await external(),
          games:result.games.map(g=>({...g,serviceCreate:creatable.has(g.id)})),
          servers:result.servers.map(s=>({...s,serviceManaged:rows.get(s.id).managed}))}};
      }
      if(method==='action'&&args[0].action==='password')return {value:{id:args[0].id}};
      if(['discord','control','watch','startupStatus'].includes(method)){
        const flags=['enabled','linked','configured','locked','unreadable','supported','connected'];
        const value=pick(result,flags.filter(k=>typeof result?.[k]==='boolean'));
        if(copy && method==='discord')value.status=result.status;
        return {value};
      }
      return {value:publicReply(result)};
    }catch(error){
      if(method==='fleet'){rows.clear();creatable.clear();steam=false;}
      if(method==='action'&&args[0].action==='password')return {error:'Could not save the private server password. Check the service and stop the server first.'};
      return {error:error?.expose===true&&typeof error.message==='string'&&error.message?error.message:offline};
    }
  };
}

async function dashboard({app,BrowserWindow,ipcMain,session,Menu},call,files=fs){
  const profile=path.join(process.env.LOCALAPPDATA||app.getPath('appData'),'Node GSC','Dashboard');
  files.mkdirSync(profile,{recursive:true});
  if(path.relative(profile,files.realpathSync.native(profile)))throw Error('Dashboard profile redirected.');
  // An explicitly selected private worker has its own authenticated endpoint.
  // Fail closed if it goes away. Never dispatch its actions to the system fleet.
  const selection=path.join(profile,'..','active-copy.json');
  let selected=null;
  if(files.existsSync?.(selection)){
    const label=JSON.parse(files.readFileSync(selection,'utf8')).folder;
    if(!/^[A-Za-z0-9_-]{1,48}$/.test(label))throw Error('Invalid local copy');
    selected=path.join(profile,'..',label);
    if(files.realpathSync.native(selected)!==selected)throw Error('Redirected local copy');
    const local=require('./client.cjs').client(selected);
    call=privateCopy(selected,local,async owner=>{
      const host=owner==='windows'?'WindowsGSM':'Node GSC';
      const result=await require('electron').dialog.showMessageBox(win,{type:'question',buttons:['Cancel','Request change'],
        defaultId:0,cancelId:0,message:'Request '+host+' as the next host?',
        detail:'Both servers must be stopped. The coordinator checks the world and synchronizes saves before changing hosts.'});
      return result.response===1;
    });
  }
  app.setPath('userData',profile);
  app.setName('Node GSC Dashboard');
  app.setAppUserModelId('NodeGSC.Service.Dashboard');
  if(!app.requestSingleInstanceLock()){app.quit();return;}
  let win;
  function show(){
    if(!win||win.isDestroyed())return;
    if(win.isMinimized())win.restore();
    win.show();win.focus();
  }
  app.on('second-instance',show);
  app.on('window-all-closed',()=>app.quit());
  await app.whenReady();
  Menu.setApplicationMenu(null);
  const content=new Set(['index.html','app.js','app.css'].map(file=>pathToFileURL(path.join(root,'ui',file)).href));
  const ses=session.defaultSession;
  ses.setPermissionRequestHandler((_wc,_permission,accept)=>accept(false));
  ses.setPermissionCheckHandler(()=>false);
  ses.webRequest.onBeforeRequest(({url},cb)=>cb({cancel:!content.has(url)}));
  ses.on('will-download',event=>event.preventDefault());
  win=new BrowserWindow({width:1400,height:870,minWidth:980,minHeight:620,show:false,
    title:'Node GSC · Service dashboard',backgroundColor:'#101316',autoHideMenuBar:true,
    titleBarStyle:'hidden',titleBarOverlay:{color:'#14171b',symbolColor:'#e5ebef',height:39},
    webPreferences:{preload:path.join(root,'preload.cjs'),sandbox:true,contextIsolation:true,
      nodeIntegration:false,webSecurity:true,webviewTag:false,devTools:false}});
  const wc=win.webContents;
  wc.setWindowOpenHandler(()=>({action:'deny'}));
  for(const event of ['will-navigate','will-frame-navigate','will-redirect','will-attach-webview'])
    wc.on(event,e=>e.preventDefault());
  win.on('page-title-updated',event=>event.preventDefault());
  const source=require('./external-valheim.cjs').reader(path.join(profile,'..','external-valheim.json'));
  const invoke=bridge(call,()=>app.quit(),selected?async()=>null:source,!!selected);
  for(const name of channels)ipcMain.handle('lwc:'+name,(event,...args)=>{
    if(win.isDestroyed()||event.sender!==wc||event.senderFrame!==wc.mainFrame||event.senderFrame?.url!==ui)
      return {error:'Unauthorized frame.'};
    if(selected&&name==='join'&&args.length===1){
      // The code is shown in a native window only. No join data goes to IPC.
      return (async()=>{
        const [s]=(await call('fleet')).servers;
        if(!s?.confirmed||!s.running||s.id!==args[0]||!/^[a-f0-9-]{36}$/.test(s.id))throw Error();
        const file=path.join(selected,'fleet','instances',s.id,'game','BepInEx','LogOutput.log');
        const fd=files.openSync(file,'r');
        let tail;
        try{
          const size=files.fstatSync(fd).size;
          const buf=Buffer.alloc(Math.min(size,4194304));
          const count=files.readSync(fd,buf,0,buf.length,size-buf.length);
          tail=buf.toString('utf8',0,count);
        }finally{files.closeSync(fd);}
        const session=[...tail.matchAll(/Session "([^"\r\n]+)" with join code (\d{6})(?: and IP \S+)? is active with \d+ player/gi)].at(-1);
        const [now]=(await call('fleet')).servers;
        if(!session||session[1]!==s.name||!now.confirmed||now.pid!==s.pid)throw Error();
        const {dialog,clipboard}=require('electron');
        const answer=await dialog.showMessageBox(win,{message:'Join '+s.world+' with code '+session[2],
          detail:'In Valheim, choose Join Game → Join Code. Use your existing server password. Share privately.',
          buttons:['Close','Copy code'],defaultId:0,cancelId:0});
        if(answer.response===1)clipboard.writeText(session[2]);
        return {value:null};
      })().catch(()=>({error:'No confirmed current join code. Wait for PlayFab.'}));
    }
    return invoke(name,...args);
  });
  win.once('ready-to-show',show);
  await win.loadURL(ui);
}

function dashboardEntry(type,argv){
  if(type!=='browser')return false;
  const entry=argv.slice(1).find(arg=>arg&&!arg.startsWith('-'));
  return !!entry&&path.relative(__filename,path.resolve(entry))==='';
}

module.exports={dashboard,bridge,dashboardEntry,privateCopy};
if(require.main===module || dashboardEntry(process.type,process.argv)){
  const electron=require('electron');
  dashboard(electron,require('./client.cjs').call).catch(()=>{
    electron.dialog.showErrorBox('Dashboard unavailable','Check the dashboard files and local profile permissions.');
    electron.app.exit(1);
  });
}
