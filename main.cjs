'use strict';
const {app,BrowserWindow,ipcMain,Menu,Tray,dialog,session,safeStorage,shell,clipboard}=require('electron');
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {signedSteamTool}=require('./engine/steam-tool');
const testing=false;
process.env.LWC_VALHEIM_CONPTY=testing?'0':'1';
const {createManager}=require('./engine/manager');
const {createObserver}=require('./engine/observer');
const {readiness}=require('./engine/readiness');
const {collect}=require('./engine/library');
const {listLegacy}=require('./engine/zip');
const qa=testing;
const home=path.join(process.env.LOCALAPPDATA||app.getPath('appData'),'Serves-U-Right','SourcePreview');
const ui=pathToFileURL(path.join(__dirname,'ui','index.html')).href;
fs.mkdirSync(home,{recursive:true});
if(fs.realpathSync.native(home)!==home) throw Error('Refusing redirected app data.');
app.setPath('userData',path.join(home,'profile'));
app.setName('Serves-U-Right');
app.setAppUserModelId('Serves-U-Right.Desktop.Dev');
const store=path.join(home,'fleet.json');
let win,manager,tray,observer,exiting=false,done=false;
let host=null,lastSample=0;
function expose(name,handler){
  ipcMain.handle('lwc:'+name,async (event,...args)=>{
    if(event.sender!==win.webContents||event.senderFrame!==win.webContents.mainFrame||event.senderFrame.url!==ui) return {error:'Unauthorized frame.'};
    try{return {value:await handler(...args)};}
    catch(err){return {error:err.expose?err.message:'Could not complete the operation. Check storage and process locks.'};}
  });
}
function show(){if(win.isMinimized())win.restore();win.show();win.focus();}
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
  let catalog=await collect(dev.plugins);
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
    fs.writeFileSync(keyFile(id)+'.new',safeStorage.encryptString(value),{flag:'wx',flush:true});
    fs.renameSync(keyFile(id)+'.new',keyFile(id));passwords.set(id,value);
  }
  session.defaultSession.setPermissionRequestHandler((_wc,_perm,accept)=>accept(false));
  session.defaultSession.setPermissionCheckHandler(()=>false);
  session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']},(_d,cb)=>cb({cancel:true}));
  observer=createObserver({platform:qa?'test':process.platform});
  manager=await createManager({
    enqueue:fn=>queued(fn),
    home,live:native,credentials:password,steam:dev.steam,verifySteam:signedSteamTool,paused:()=>exiting,
    read:()=>fs.existsSync(store)?JSON.parse(fs.readFileSync(store,'utf8')):null,
    write:async value=>{
      const temp=store+'.'+require('node:crypto').randomUUID()+'.tmp';
      await fs.promises.writeFile(temp,JSON.stringify(value),{flag:'wx',flush:true});
      await fs.promises.rename(temp,store);
    }
  });
  if(!fs.existsSync(store)){
    const {id}=await manager.act({action:'create',name:'Local test server',game:'practice',world:'TestWorld',port:27015,slots:10},'Setup');
    await manager.act({action:'start',id},'Setup');
  }
  win=new BrowserWindow({width:1400,height:870,minWidth:980,minHeight:620,show:false,
    title:'Serves-U-Right',backgroundColor:'#101316',autoHideMenuBar:true,
    titleBarStyle:'hidden',titleBarOverlay:{color:'#14171b',symbolColor:'#e5ebef',height:39},
    webPreferences:{preload:path.join(__dirname,'preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true,webviewTag:false,devTools:qa}});
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.webContents.on('will-navigate',event=>event.preventDefault());
  win.webContents.on('will-attach-webview',event=>event.preventDefault());
  win.on('close',e=>{if(!done){e.preventDefault();if(!exiting)app.quit();}});
  win.on('ready-to-show',()=>win.show());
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
  expose('library',()=>({catalog,legacy}));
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
    const next=await collect(picked.filePaths[0]);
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
  expose('join',async id=>{
    const s=manager.fleet().servers.find(x=>x.id===id);
    if(!native || s?.game!=='valheim'||!s.running||s.blocked||!password(id))throw Error('Unavailable');
    const prompt=await dialog.showMessageBox(win,{type:'question',buttons:['Cancel','Copy password'],defaultId:0,cancelId:0,
      message:'Join '+s.name+' on 127.0.0.1:'+s.port,
      detail:'Use Join Game → Add server in Valheim. Copying the join password puts it on your Windows clipboard and may save it in clipboard history.'});
    if(prompt.response!==1)return false;
    const current=manager.fleet().servers.find(x=>x.id===id);
    if(!current?.running||current.pid!==s.pid)throw Error('Server changed');
    clipboard.writeText(password(id));
    return true;
  });
  expose('action',body=>{
    if(body?.action==='preview')return manager.act(body,'Desktop');
    return queued(async()=>{
      if(exiting)throw Error('Application closing.');
      if(body?.action==='password'){
        const s=manager.fleet().servers.find(x=>x.id===body.id);
        if(!s||s.running||s.blocked||s.game==='practice'||!native)throw Error('Invalid target');
        setPassword(s.id,body.password);
        return {id:s.id};
      }
      return manager.act(body,'Desktop');
    });
  });
  expose('tray',()=>{
    if(!tray){
      const image=win.getNativeWindowHandle();
      if(!image.length) return false;
      const icon=app.getFileIcon(process.execPath,{size:'small'});
      return icon.then(i=>{
        if(!tray){
          tray=new Tray(i);
          tray.setToolTip('Serves-U-Right • DEV');
          tray.setContextMenu(Menu.buildFromTemplate([{label:'Show development manager',click:show},{type:'separator'},{label:'Exit development manager',click:()=>app.quit()}]));
          tray.on('click',show);
        }
        win.hide();return true;
      });
    }
    win.hide();return true;
  });
  await win.loadURL(ui);
  for(const s of manager.fleet().servers){
    if(!s.archived&&s.autoStart&&s.installed&&!s.reason&&!s.running)
      void queued(()=>manager.act({action:'start',id:s.id},'Startup')).catch(()=>{});
  }
}
async function quit(){
  if(exiting)return;
  exiting=true;
  try{
    const {servers}=manager.fleet();
    if(servers.some(s=>s.task))throw Error('Wait for the current operation to finish.');
    const running=servers.filter(s=>s.running);
    if(running.length && !qa){
      const choice=await dialog.showMessageBox(win,{type:'question',buttons:['Keep running','Stop and exit'],cancelId:0,defaultId:0,
        message:'Stop '+running.length+' development server(s) and exit?',detail:'Backup settings apply. External servers are unaffected. Use the tray button to keep this app running.'});
      if(choice.response!==1){exiting=false;return;}
    }
    if(manager.fleet().servers.some(s=>s.task))throw Error('Operation in progress.');
    for(const s of running)await manager.act({action:'stop',id:s.id},'Exit');
    await manager.close();observer.close();tray?.destroy();done=true;app.quit();
  }catch(e){exiting=false;show();dialog.showErrorBox('Exit paused',e.expose?e.message:'Wait for operations to finish and check the activity log.');}
}
if(!app.requestSingleInstanceLock()){done=true;app.quit();}
else{
  app.on('second-instance',()=>{if(win)show();});
  app.on('before-quit',event=>{if(!done&&manager){event.preventDefault();void quit();}});
  app.whenReady().then(init).catch(async e=>{
    console.error('Desktop initialization failed:',e.name,e.message);
    if(manager)try{await manager.close();}catch{}
    app.exit(1);
  });
}
