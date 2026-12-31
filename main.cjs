'use strict';
const {app,BaseWindow,BrowserWindow,ipcMain,Menu,Tray,nativeImage,dialog,Notification,session,safeStorage,shell,clipboard}=require('electron');
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {signedSteamTool}=require('./engine/steam-tool');
if(app.isPackaged && process.argv.includes('--service-dashboard')){
  require('./service/dashboard.cjs').dashboard(require('electron'),require('./service/client.cjs').call)
    .catch(()=>{dialog.showErrorBox('Dashboard unavailable','Check the local service and dashboard permissions.');app.exit(1);});
}else{
const testing=false;
process.env.LWC_VALHEIM_CONPTY=testing?'0':'1';
const {runStartup}=require('./engine/startup-plan');
const {createStartup}=require('./engine/windows-startup');
const startup=app.isPackaged && process.platform==='win32' && path.basename(process.execPath).toLowerCase()==='node-gsc.exe'
  ?createStartup({executable:process.execPath}):null;
const signIn=!!startup && process.argv.includes('--startup');
let forceShow=false,draining=false;
const {createManager}=require('./engine/manager');
const {createDiscordSettings}=require('./engine/discord-settings');
const {createObserver}=require('./engine/observer');
const {readiness}=require('./engine/readiness');
const {listLegacy}=require('./engine/zip');
const qa=testing;
const home=path.join(process.env.LOCALAPPDATA||app.getPath('appData'),'Serves-U-Right',app.isPackaged?'Preview':'SourcePreview');
const iconPath=path.join(__dirname,"ui","nodegsc.png");
const ui=pathToFileURL(path.join(__dirname,'ui','index.html')).href;
fs.mkdirSync(home,{recursive:true});
if(fs.realpathSync.native(home)!==home) throw Error('Refusing redirected app data.');
app.setPath('userData',path.join(home,'profile'));
app.setName('NodeGSC');
// Keep the Windows shell ID and profile paths stable for earlier installs.
app.setAppUserModelId('Serves-U-Right.Desktop.Dev');
const store=path.join(home,'fleet.json');
let win,manager,tray,observer,links,watchTick,control,exiting=false,done=false;
let host=null,lastSample=0;
let releaseTimer,windowBounds,activation=0,requests=0,sessionSecured=false;
function expose(name,handler){
  ipcMain.handle('lwc:'+name,async (event,...args)=>{
    if(done||!win||win.isDestroyed()||!win.webContents||event.sender!==win.webContents||event.senderFrame!==win.webContents.mainFrame||event.senderFrame?.url!==ui) return {error:'Unauthorized frame.'};
    requests++;
    try{return {value:await handler(...args)};}
    catch(err){return {error:err.expose?err.message:'Could not complete the operation. Check storage and process locks.'};}
    finally{requests--;}
  });
}
// The tray icon alone cannot receive Windows query-session-end. Keep a hidden
// native window without a renderer until the operator opens the dashboard.
function adoptWindow(next){
  const previous=win;
  next.on('close',e=>{if(next===win&&!done){e.preventDefault();if(!exiting)app.quit();}});
  next.on('query-session-end',event=>{
    if(next!==win||done)return;
    // Windows can override the delay. Begin saving immediately without a prompt.
    if(!draining&&!manager.busy()&&!manager.fleet().servers.some(s=>s.running))return;
    event.preventDefault();
    if(next.webContents&&!next.isVisible())next.showInactive();
    void drainAndExit();
  });
  // Install the replacement before closing the last native window.
  win=next;
  previous?.destroy();
}
function standby(){
  adoptWindow(new BaseWindow({show:false,skipTaskbar:true,title:'NodeGSC'}));
}
async function openDashboard(){
  // Session creation can warm a Chromium renderer. Delay it until a dashboard
  // is requested, and install its restrictions before creating any webContents.
  if(!sessionSecured){
    session.defaultSession.setPermissionRequestHandler((_wc,_perm,accept)=>accept(false));
    session.defaultSession.setPermissionCheckHandler(()=>false);
    session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']},(_d,cb)=>cb({cancel:true}));
    sessionSecured=true;
  }
  const next=new BrowserWindow({icon:iconPath,width:1400,height:870,...windowBounds,minWidth:980,minHeight:620,show:false,
    title:'NodeGSC',backgroundColor:'#101316',autoHideMenuBar:true,
    titleBarStyle:'hidden',titleBarOverlay:{color:'#14171b',symbolColor:'#e5ebef',height:39},
    webPreferences:{preload:path.join(__dirname,'preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true,webviewTag:false,devTools:qa}});
  next.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  next.webContents.on('will-navigate',event=>event.preventDefault());
  next.webContents.on('will-attach-webview',event=>event.preventDefault());
  next.once('ready-to-show',()=>{if(next===win&&!exiting&&!done)show();});
  adoptWindow(next);
  await next.loadURL(ui);
}
function show(){
  if(done||draining||!win)return;
  clearTimeout(releaseTimer);
  ++activation;
  forceShow=true;
  if(!win.webContents){
    void openDashboard().catch(()=>{
      if(done||exiting)return;
      if(win.webContents)standby();
      dialog.showErrorBox('Dashboard unavailable','The server manager is still running. Use Show NodeGSC to retry.');
    });
    return;
  }
  if(win.isMinimized())win.restore();
  win.show();win.focus();
}
async function minimizeToTray(automatic=false,idle=false){
  const current=win,token=activation;
  if(exiting||done)return false;
  clearTimeout(releaseTimer);
  try{
    // Hide while the renderer’s draft check is fresh.
    if(!automatic)current.hide();
    if(!tray){
      const icon=nativeImage.createFromPath(iconPath).resize({width:32,height:32});
      if(exiting||done||win!==current||token!==activation||current.isDestroyed()||(automatic&&forceShow))return false;
      if(!tray){
        if(icon.isEmpty())throw Error('Missing tray icon');
        tray=new Tray(icon);
        tray.setToolTip('NodeGSC · Game Server Control');
        tray.setContextMenu(Menu.buildFromTemplate([{label:'Show NodeGSC',click:show},{type:'separator'},{label:'Exit NodeGSC',click:()=>app.quit()}]));
        tray.on('click',show);
      }
    }
    if(idle===true&&startup&&current.webContents){
      releaseTimer=setTimeout(()=>{
        if(done||exiting||requests||win!==current||token!==activation||current.isDestroyed()||
          current.isVisible()||current.isMaximized()||current.isFullScreen()||manager.busy())return;
        windowBounds=current.getNormalBounds();
        try{standby();}catch{ /* Keep the existing dashboard if native window creation failed. */ }
      },60000);
      releaseTimer.unref();
    }
    return true;
  }catch{
    if(tray){tray.destroy();tray=undefined;}
    if(!done&&!current.isDestroyed())show();
    return false;
  }
}
async function init(){
  Menu.setApplicationMenu(null);
  const dev={};
  const portable=process.platform==='win32';
  const toolFile=path.join(home,'installer.json');
  if(portable && fs.existsSync(toolFile)){
    try{
      const tool=JSON.parse(fs.readFileSync(toolFile,'utf8')).steam;
      if(await signedSteamTool(tool))dev.steam=tool;
    }catch{ /* choose a new installer in preferences */ }
  }
  let native=!!dev.steam && fs.existsSync(dev.steam);
  let catalog;
  const library=async()=>catalog??=await require('./engine/library').collect(dev.plugins);
  const legacy=dev.backups?await listLegacy(dev.backups):[];
  const passwords=new Map();
  const keyFile=id=>path.join(home,'instances',id,'join.protected');
  function password(id){
    if(!passwords.has(id) && fs.existsSync(keyFile(id)) && safeStorage.isEncryptionAvailable()) {
      try{
        const buffer=fs.readFileSync(keyFile(id));passwords.set(id,safeStorage.decryptString(buffer));
      }catch{passwords.set(id,null);}
    }
    return passwords.get(id);
  }
  function setPassword(id,value) {
    if(!/^[a-zA-Z0-9_][a-zA-Z0-9_.-]{7,63}$/.test(value)|| !safeStorage.isEncryptionAvailable())throw Object.assign(Error('Use 8–64 letters, digits, underscores, periods or hyphens. Windows credential storage must be available.'),{expose:true});
    const file=keyFile(id),temp=file+'.'+require('node:crypto').randomUUID()+'.tmp';
    const encrypted=safeStorage.encryptString(value);
    const fd=fs.openSync(temp,'wx',0o600);
    try{
      try{fs.writeFileSync(fd,encrypted);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
      fs.renameSync(temp,file);
      passwords.set(id,value);
    }catch(error){
      try{fs.unlinkSync(temp);}catch{}
      throw error;
    }
  }
  observer=createObserver({platform:qa?'test':process.platform});
  const discord=createDiscordSettings({home,safeStorage,servers:()=>manager?.fleet().servers??[]});
  manager=await createManager({
    discord,
    enqueue:fn=>queued(fn),
    chooseFolder:portable?async(game,name)=>{
      if(exiting||(!game.manual&&!require('./engine/folder-import').nuclearDawn(game)))throw Error('Unavailable');
      const pick=await dialog.showOpenDialog(win,{title:'Select a prepared '+game.name+' server folder',properties:['openDirectory']});
      if(exiting||pick.canceled||pick.filePaths.length!==1)return null;
      const folder=pick.filePaths[0];
      const confirm=await dialog.showMessageBox(win,{type:'warning',buttons:['Cancel','Import trusted server'],defaultId:0,cancelId:0,
        message:'Import '+game.name+' for '+name+'?',
        detail:[folder,'Expected program: '+game.executable.win32,
          'Only import a trusted dedicated server distribution. Starting this server runs its software, mods and configuration under your Windows account.',
          game.externalSaves?'The entire folder will be copied. Back up game files and external saves separately. Remove credentials before import.':
          'The entire folder will be copied and included in your private backups. Remove credentials and unrelated files from the source before importing.'].join('\n\n')});
      if(exiting||confirm.response!==1)return null;
      return {folder};
    }:undefined,
    home,live:native,credentials:password,steam:dev.steam,verifySteam:signedSteamTool,paused:()=>exiting,
    read:()=>fs.existsSync(store)?JSON.parse(fs.readFileSync(store,'utf8')):null,
    write:async value=>{
      const temp=store+'.'+require('node:crypto').randomUUID()+'.tmp';
      await fs.promises.writeFile(temp,JSON.stringify(value),{flag:'wx',flush:true});
      await fs.promises.rename(temp,store);
    }
  });
  let practiceFailed=false;
  if(!fs.existsSync(store)&&!signIn){
    const {id}=await manager.act({action:'create',name:'Local test server',game:'practice',world:'TestWorld',port:27015,slots:10},'Setup');
    // A failed first-run demonstration must not prevent an operator opening the UI.
    await manager.act({action:'start',id},'Setup').catch(()=>{practiceFailed=true;});
  }
  expose('fleet',()=>{
    if(Date.now()-lastSample>=1900){
      lastSample=Date.now();
      void observer.sample().then(s=>{host=s;}).catch(()=>{});
    }
    const data=manager.fleet();
    if(host) host={...host,external:host.external.filter(p=>!data.servers.some(s=>s.pid===p.pid))};
    return {...data,host,portable,version:app.getVersion(),metrics:app.getAppMetrics().reduce((a,m)=>({
      memoryMB:a.memoryMB+m.memory.workingSetSize/1024,cpuPercent:a.cpuPercent+(m.cpu?.percentCPUUsage||0)
    }),{memoryMB:0,cpuPercent:0})};
  });
  expose('readiness',()=>readiness({home,fleet:manager.fleet(),steam:dev.steam,verifySteam:signedSteamTool,encryption:safeStorage.isEncryptionAvailable()}));
  expose('detail',id=>manager.detail(id));
  expose('library',async()=>({catalog:await library(),legacy}));
  expose('checkPlugin',code=>queued(async()=>{
    const item=(await library()).ports.find(p=>p.code===code);
    if(!item||exiting)throw Error('Plugin unavailable.');
    const result=await dialog.showOpenDialog(win,{title:'Verify '+item.name+' server files',properties:['openDirectory']});
    if(result.canceled||!result.filePaths.length)return null;
    return require('./engine/game-ports').inspect(result.filePaths[0],code);
  }));
  expose('folder',id=>{
    const s=manager.fleet().servers.find(x=>x.id===id);
    if(!s||s.blocked)throw Error('Unknown server');
    const folder=path.join(home,'instances',id,'backups');
    if(fs.realpathSync.native(folder)!==folder)throw Error('Unsafe path');
    return shell.openPath(folder);
  });
  let tail=Promise.resolve();
  const queued=fn=>{
    const next=tail.then(fn);tail=next.catch(()=>{});return next;
  };
  expose('profiles',()=>queued(async()=>{
    if(!portable||exiting)throw Error('Unavailable');
    const picked=await dialog.showOpenDialog(win,{title:'Select the installed WindowsGSM plugins directory for read-only inspection',properties:['openDirectory']});
    if(picked.canceled)return null;
    const next=await require('./engine/library').collect(picked.filePaths[0]);
    if(!next.installedCount)throw Object.assign(Error('No readable WindowsGSM plugin declarations were found.'),{expose:true});
    catalog=next;
    return {catalog,legacy};
  }));
  expose('installer',()=>queued(async()=>{
    if(!portable||exiting)throw Error('Unavailable');
    const picked=await dialog.showOpenDialog(win,{title:'Choose a dedicated Valve SteamCMD installation',filters:[{name:'SteamCMD',extensions:['exe']}],properties:['openFile']});
    if(picked.canceled)return false;
    const file=picked.filePaths[0];
    if(!await signedSteamTool(file))throw Object.assign(Error('Select a local steamcmd.exe with a valid Valve signature.'),{expose:true});
    const temp=toolFile+'.'+require('node:crypto').randomUUID()+'.tmp';
    fs.writeFileSync(temp,JSON.stringify({steam:file}),{flag:'wx',flush:true});
    fs.renameSync(temp,toolFile);
    manager.connectSteam(file);dev.steam=file;native=true;return true;
  }));
  expose('discord',()=>discord.status());
  expose('saveDiscord',body=>queued(()=>discord.save(body)));
  const servers=()=>manager.fleet().servers;
  control=require('./engine/control').createControl({home,safeStorage,servers,
    enqueue:fn=>queued(async()=>{if(exiting)throw Error('Closing');return fn();}),
    act:body=>manager.act(body,'Discord')});
  expose('control',()=>control.status());
  expose('saveControl',body=>{if(exiting)throw Error('Closing');return control.save(body);});
  links=require('./engine/mod-links').createLinks({home,safeStorage,servers,
    createWatcher:require('./engine/mod-watch').createWatcher,
    alert:async(id,count,staged)=>{
      if(exiting)return;
      await manager.modAlert(id,count,staged);
      if(!qa && Notification.isSupported()){
        const slot=servers().find(s=>s.id===id)?.slot;
        const toast=new Notification({title:'NodeGSC · Server #'+slot,body:staged+' staged · '+(count-staged)+' new upstream. Review updates in Mods.'});
        toast.on('click',show);toast.show();
      }
    }});
  expose('watch',(id,op,value)=>{
    if(op==='status')return links.status(id);
    if(op==='settings')return queued(()=>{
      const result=links.set(id,value);
      if(value)void links.check(id).catch(()=>{});
      return result;
    });
    if(op==='check'&&!exiting)return links.check(id,true);
    throw Error('Unknown monitoring request');
  });
  expose('mods',(id,op,params)=>queued(async()=>{
    if(op==='choose'){
      const result=await dialog.showOpenDialog(win,{title:'Select a Gale or r2modman Valheim profile',properties:['openDirectory']});
      if(result.canceled||!result.filePaths.length)return null;
      const folder=result.filePaths[0];
      const preview=await manager.modAction(id,folder,op);
      links.choose(id,folder);
      return preview;
    }
    const folder=links.profile(id);
    if(op==='loaderApply'){
      const selected=servers().find(s=>s.id===id);
      if(!folder || !selected || selected.running || selected.blocked || selected.archived)throw Error('Unavailable');
      const confirm=await dialog.showMessageBox(win,{type:'warning',buttons:['Cancel','Install trusted loader'],defaultId:0,cancelId:0,
        message:'Install BepInEx'+(params?.includeAssemblies?' and the reviewed plugins and patchers':'')+' on '+selected.name+'?',
        detail:'Only approve a loader from a source you trust. This adds native code that runs with the server account on the next start. The manager checks file integrity, not the publisher.'});
      if(confirm.response!==1)return null;
      return manager.modAction(id,folder,op,{revision:params?.revision,authorized:true,includeAssemblies:params?.includeAssemblies===true});
    }
    const result=await manager.modAction(id,folder,op,params);
    if(op==='apply')void links.check(id,true).catch(()=>{});
    return result;
  }));
  expose('join',async id=>{
    const s=manager.fleet().servers.find(x=>x.id===id);
    const cross=s?.game==='valheim-crossplay';
    if(!native || (!cross&&s?.game!=='valheim')||!s.running||s.blocked||!password(id))throw Error('Unavailable');
    const code=cross&&manager.joinCode(id,s.pid);
    if(cross&&!code)throw Object.assign(Error('Wait for PlayFab to confirm the current join code.'),{expose:true});
    const prompt=await dialog.showMessageBox(win,{type:'question',buttons:cross?['Cancel','Copy code','Copy password']:['Cancel','Copy password'],defaultId:0,cancelId:0,
      message:cross?'Join '+s.name+' with code '+code:'Join '+s.name+' on 127.0.0.1:'+s.port,
      detail:(cross?'In Valheim choose Join Game → Join Code. This code changes when the session restarts. ':'Use Join Game → Add server in Valheim. ')+
        'Copied values may be saved in Windows clipboard history. Share them privately.'});
    if(prompt.response===0)return false;
    const current=manager.fleet().servers.find(x=>x.id===id);
    if(!current?.running||current.pid!==s.pid||current.blocked||(cross&&manager.joinCode(id,s.pid)!==code))throw Object.assign(Error('The session changed. Reopen Join details.'),{expose:true});
    const copyCode=cross&&prompt.response===1;
    clipboard.writeText(copyCode?code:password(id));
    return copyCode?'Join code copied':'Join password copied';
  });
  expose('action',body=>{
    if(body?.action==='preview')return manager.act(body,'Desktop');
    return queued(async()=>{
      if(exiting)throw Error('Application closing.');
      if(body?.action==='start'){
        const fleet=manager.fleet();
        const server=fleet.servers.find(s=>s.id===body.id);
        const game=fleet.games.find(g=>g.id===server?.game);
        if(game?.pluginCode){
          const answer=await dialog.showMessageBox(win,{type:'warning',title:'Start attended server',
            buttons:['Cancel','Start attended server'],defaultId:0,cancelId:0,
            message:'Start '+server.name+' with '+game.name+'?',
            detail:[game.executable.win32,game.description,'Start only trusted files. Check your firewall and access settings first.'].join('\n\n')});
          if(exiting||answer.response!==1)throw Object.assign(Error('Start cancelled.'),{expose:true});
        }
      }
      if(body?.action==='password'){
        const s=manager.fleet().servers.find(x=>x.id===body.id);
        if(!s||s.running||s.blocked||s.game==='practice'||(!native&&!(portable&&manager.fleet().games.find(g=>g.id===s.game)?.manual)))throw Error('Invalid target');
        setPassword(s.id,body.password);
        return {id:s.id};
      }
      return manager.act(body,'Desktop');
    });
  });
  expose('startupStatus',()=>startup?startup.status():{supported:false});
  expose('setStartup',enabled=>queued(()=>{
    if(!startup||exiting||typeof enabled!=='boolean')throw Error('Unavailable');
    return startup.set(enabled);
  }));
  expose('tray',idle=>minimizeToTray(false,idle));
  if(signIn&&!forceShow){
    standby();
    await minimizeToTray(true);
  }else await openDashboard();
  if(exiting||done)return;
  if(practiceFailed)void dialog.showMessageBox(win,{type:'warning',title:'NodeGSC',
    message:'The practice server could not start.',
    detail:'Review Activity and Readiness before retrying. You can still configure your game servers.'}).catch(()=>{});
  if(!qa){
    void Promise.resolve(control.start()).catch(()=>{});
    watchTick=setInterval(()=>void links.tick(),60000);
    watchTick.unref();
    void links.tick();
  }
  void queued(()=>runStartup({
    fleet:()=>manager.fleet(),paused:()=>exiting||done,
    start:s=>manager.act({action:'start',id:s.id,revision:s.revision},'Startup'),
    onSkip:(s,reason)=>manager.startupSkipped(s,reason)
  })).then(results=>{
    if(signIn&&!exiting&&results.some(r=>r.status!=='started'&&r.reason!=='Server already running.'))show();
  }).catch(()=>{if(!exiting)show();});
}
async function drainAndExit(){
  if(done||draining)return;
  exiting=draining=true;
  try{
    await manager.close();
    clearTimeout(releaseTimer);clearInterval(watchTick);links?.close();control?.close();observer.close();tray?.destroy();
    done=true;app.quit();
  }catch{
    exiting=draining=false;show();
    dialog.showErrorBox('Exit paused','Check server activity and backups before trying again.');
  }
}
async function quit(){
  if(exiting)return;
  exiting=true;
  try{
    const {servers}=manager.fleet();
    if(manager.busy())throw Error('Wait for the current operation to finish.');
    const running=servers.filter(s=>s.running);
    if(running.length && !qa){
      const choice=await dialog.showMessageBox(win,{type:'question',buttons:['Keep running','Stop and exit'],cancelId:0,defaultId:0,
        title:'Exit NodeGSC',
        message:running.length===1?'Stop '+running[0].name+' and exit NodeGSC?':'Stop '+running.length+' servers and exit NodeGSC?',
        detail:[...running.slice(0,6).map(s=>'#'+s.slot+'  '+s.name+'  ·  port '+s.port+(s.backupOnStop?'  ·  backup on stop':'')),
          ...(running.length>6?['Plus '+(running.length-6)+' more in this window.']:[]),
          '', 'Other managers and their servers will keep running. To hide this window, choose Keep running, then Tray.'].join('\n')});
      if(draining||done)return;
      if(choice.response!==1){exiting=false;return;}
    }
    if(manager.busy())throw Error('Operation in progress.');
    await drainAndExit();
  }catch(e){exiting=false;show();dialog.showErrorBox('Exit paused',e.expose?e.message:'Wait for operations to finish and check the activity log.');}
}
if(!app.requestSingleInstanceLock()){done=true;app.quit();}
else{
  app.on('second-instance',(_event,argv)=>{
    if(!argv?.includes('--startup')){forceShow=true;if(win&&!done)show();}
  });
  app.on('before-quit',event=>{if(!done&&manager){event.preventDefault();void quit();}});
  app.whenReady().then(init).catch(async e=>{
    if(qa)console.error('Desktop initialization failed:',e.name);
    else dialog.showErrorBox('NodeGSC could not open','Check that your profile folder is accessible and writable. Keep your existing data in place. Close other copies before trying again.');
    if(manager)try{await manager.close();}catch{}
    app.exit(1);
  });
}
}
