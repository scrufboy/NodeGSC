'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createManager}=require('../engine/manager');
const {signedSteamTool}=require('../engine/steam-tool');
test('invalid SteamCMD paths and unsigned executables cannot authorize an installation',async t=>{
  const folder=fs.mkdtempSync(path.join(process.cwd(),'qa-'));
  t.after(()=>{if(path.dirname(folder)===process.cwd() && fs.realpathSync.native(folder)===folder)fs.rmSync(folder,{recursive:true,force:true});});
  const file=path.join(folder,'steamcmd.exe');
  fs.writeFileSync(file,'test fixture');
  for(const f of [null,'',file,'steamcmd.exe',process.execPath,'\\\\invalid.invalid\\tools\\steamcmd.exe'])assert.equal(await signedSteamTool(f),false);
});
test('portable connection gates native jobs and allows isolated backup recovery without a password',async t=>{
  const home=fs.mkdtempSync(path.join(process.cwd(),'qa-'));
  const m=await createManager({home,timers:false,credentials:()=>null,verifySteam:async()=>false,read:()=>null,write:()=>{}});
  t.after(async()=>{await m.close();if(path.dirname(home)===process.cwd() && fs.realpathSync.native(home)===home)fs.rmSync(home,{recursive:true,force:true});});
  const {id}=await m.act({action:'create',game:'valheim',name:'Test',world:'Island',port:2456,slots:10});
  await assert.rejects(m.act({action:'install',id}),/practice mode/);
  m.connectSteam('fixture');
  await assert.rejects(m.act({action:'install',id}),/signature/);
  assert.equal((await m.detail(id)).backups.length,0);
  await m.act({action:'backup',id});
  const [row]=(await m.detail(id)).backups;
  assert.ok(row.name);
  await m.act({action:'restore',id,name:row.name});
  assert.equal((await m.detail(id)).backups.length,2);
  await assert.rejects(m.act({action:'start',id}),/Install/);
});

// Run the actual main entry against inert Electron and manager fixtures. No
// Windows session, scheduled tasks, game processes or network are involved.
const settle=()=>new Promise(resolve=>setImmediate(resolve));
async function trayFixture({missingIcon=false,skip=false}={}){
  const {EventEmitter}=require('node:events');
  const windows=new Set(), handlers=new Map(), timers=new Set();
  const state={starts:0,stops:0,control:0,watches:0,catalogs:0,busy:false,active:true};
  const app=Object.assign(new EventEmitter(),{
    isPackaged:true,whenReady:()=>Promise.resolve(),requestSingleInstanceLock:()=>true,
    setPath(){},setName(){},setAppUserModelId(){},
    quit(){state.quit=true;},exit(){state.failed=true;}
  });
  class BaseWindow extends EventEmitter {
    constructor({show}){super();this.visible=show;windows.add(this);}
    destroy(){windows.delete(this);assert.ok(windows.size);}
    isDestroyed(){return !windows.has(this);}
    isVisible(){return this.visible;}
  }
  class BrowserWindow extends BaseWindow {
    webContents=Object.assign(new EventEmitter(),{setWindowOpenHandler(){}});
    async loadURL(url){this.webContents.mainFrame={url};this.emit('ready-to-show');}
    show(){this.visible=true;}
    showInactive(){this.show();}
    focus(){}
    hide(){this.visible=false;}
    isMaximized(){return false;}
    isFullScreen(){return false;}
    isMinimized(){return false;}
    getNormalBounds(){return {width:1150,height:830};}
  }
  class Tray extends EventEmitter {
    constructor(){super();state.tray=this;}
    setToolTip(){} setContextMenu(){} destroy(){}
  }
  const deps={
    electron:{nativeImage:{createFromPath(file){assert.equal(path.basename(file),"nodegsc.png");return {resize:()=>({isEmpty:()=>missingIcon})};}},app,BaseWindow,BrowserWindow,Tray,Menu:{setApplicationMenu(){},buildFromTemplate:x=>x},
      ipcMain:{handle(name,fn){assert(!handlers.has(name));handlers.set(name,fn);}},
      session:{defaultSession:{setPermissionCheckHandler(){},setPermissionRequestHandler(){},webRequest:{onBeforeRequest(){}}}}},
    'node:fs':{mkdirSync(){},realpathSync:{native:p=>p},existsSync:()=>false},
    'node:path':path,'node:url':require('node:url'),'node:crypto':require('node:crypto'),
    './engine/manager':{createManager:async()=>({
      busy:()=>state.busy,fleet:()=>({servers:[{running:state.active}]}),close:async()=>{state.stops++;}
    })},
    './engine/windows-startup':{createStartup:()=>({})},
    './engine/startup-plan':{runStartup:async()=>{state.starts++;return skip?[{status:'skipped'}]:[];}},
    './engine/control':{createControl:()=>({start(){state.control++;},close(){state.control--;}})},
    './engine/mod-links':{createLinks:()=>({tick(){state.watches++;},close(){}})},
    './engine/discord-settings':{createDiscordSettings:()=>({})},
    './engine/observer':{createObserver:()=>({close(){}})},
    './engine/library':{collect:async()=>{state.catalogs++;return {};}},
    './engine/steam-tool':{},'./engine/zip':{},'./engine/mod-watch':{},'./engine/readiness':{}
  };
  require('node:vm').runInNewContext(fs.readFileSync(path.join(__dirname,'../main.cjs'),'utf8'),{
    __dirname:path.resolve(__dirname,'..'),process:{platform:'win32',argv:['--startup'],execPath:'Node-GSC.exe',env:{LOCALAPPDATA:'mock'}},
    require:name=>{assert.ok(Object.hasOwn(deps,name),name);return deps[name];},
    setTimeout(fn,ms){assert.equal(ms,60000);timers.add(fn);return {fn,unref(){}};},
    clearTimeout(t){timers.delete(t?.fn);},setInterval(){return {unref(){}};},clearInterval(){}
  });
  await settle();
  assert(!state.failed);
  state.window=()=>{assert.equal(windows.size,1);return [...windows][0];};
  state.elapse=()=>{for(const fn of timers){timers.delete(fn);fn();}};
  state.launch=automatic=>app.emit('second-instance',{},automatic?['--startup']:[]);
  state.call=(name,w,...args)=>handlers.get('lwc:'+name)({sender:w.webContents,senderFrame:w.webContents.mainFrame},...args);
  return state;
}

test('tray sign-in keeps startup, control and session-end protection with no page',async()=>{
  const s=await trayFixture();
  s.launch(true);
  assert.equal(s.window().webContents,undefined);
  assert.deepEqual([s.starts,s.control,s.watches,s.catalogs],[1,1,1,0]);
  let delayed=0;
  s.active=false;
  const close=()=>s.window().emit('query-session-end',{preventDefault(){delayed++;}});
  close();
  assert.equal(delayed,0);
  s.busy=true;
  close();close();await settle();
  assert.equal(delayed,2);
  assert.deepEqual([s.stops,s.control,s.quit],[1,0,true]);
});
test('tray release protects drafts and active work, rejects stale frames and reopens once',async()=>{
  const s=await trayFixture();
  s.launch(false);
  const first=s.window();
  assert(first.isVisible());
  await s.call('library',first);
  for(const idle of [false,undefined,'yes']){
    await s.call('tray',first,idle);
    s.elapse();assert.equal(s.window(),first);
    s.tray.emit('click');
  }
  await s.call('tray',first,true);
  s.launch(false);s.elapse();
  assert.equal(s.window(),first);
  await s.call('tray',first,true);
  s.busy=true;s.elapse();
  assert.equal(s.window(),first);
  s.busy=false;s.tray.emit('click');
  await s.call('tray',first,true);
  s.elapse();
  assert(!s.window().webContents&&first.isDestroyed());
  assert.equal((await s.call('library',first)).error,'Unauthorized frame.');
  assert.equal(s.control,1);
  s.tray.emit('click');s.launch(false);
  assert(s.window().isVisible());
  await s.call('library',s.window());
  assert.deepEqual([s.starts,s.catalogs,s.stops],[1,1,0]);
});
test('tray setup or startup failure reveals the dashboard for recovery',async()=>{
  for(const options of [{missingIcon:true},{skip:true}]){
    const s=await trayFixture(options);
    assert(s.window().isVisible());
    assert.equal(s.starts,1);
  }
});
