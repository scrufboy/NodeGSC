'use strict';

// Synthetic service replies and Electron objects only. No child processes,
// personal profiles, endpoints or operating-system integrations.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {EventEmitter}=require('node:events');
const {dashboard,bridge}=require('./dashboard.cjs');

test('resolve the dashboard file after Electron switches and from the npm project root',()=>{
  const {dashboardEntry}=require('./dashboard.cjs');
  const entry=path.join(__dirname,'dashboard.cjs');
  assert.equal(dashboardEntry('browser',['electron',entry]),true);
  assert.equal(dashboardEntry('browser',['electron','--inspect=0','--remote-debugging-port=0',path.relative(process.cwd(),entry)]),true);
  assert.equal(dashboardEntry('browser',['electron','other.cjs',entry]),false);
  assert.equal(dashboardEntry('renderer',['electron',entry]),false);
  assert.equal(dashboardEntry('browser',['electron','--quiet']),false);
});

function fixture(steam=true){
  const games=['practice','valheim','valheim-crossplay','attended','unapproved'].map(id=>({
    id,shutdown:id==='practice'?'stdin':id==='attended'?'operator':'conpty'
  }));
  const servers=games.map(({id})=>({game:id,id,revision:3,serviceManaged:id!=='unapproved'}));
  const fleet={service:true,portable:false,live:true,games,servers,steam};
  const calls=[];
  const state={fleet,calls,closed:0};
  const call=async(method,...args)=>{
    calls.push([method,...args]);
    if(state.error)throw state.error;
    if(method==='fleet')return fleet;
    if(method==='action')return {id:args[0].id,note:'saved'};
    return {enabled:true,configured:false,grants:['private']};
  };
  return Object.assign(state,{call,invoke:bridge(call,()=>state.closed++)});
}

test('service dashboard routes status-only controls and closes independently',async()=>{
  const {invoke,calls}=fixture();
  await invoke('fleet');
  for(const method of ['control','discord','startupStatus']){
    assert.deepEqual(await invoke(method),{value:{enabled:true,configured:false}});
  }
  assert.deepEqual(await invoke('watch','valheim','status',undefined),{value:{enabled:true,configured:false}});
  assert.deepEqual(calls.at(-1),['watch','valheim','status']);
  for(const method of ['readiness','library'])await invoke(method);
  await invoke('detail','practice');
  const count=calls.length;
  for(const method of ['watch','profiles','setStartup','saveControl','saveDiscord','checkPlugin','installer','join','mods','folder','quit','action']){
    assert.ok((await invoke(method,'valheim','settings',true)).error);
  }
  assert.ok((await invoke('detail','other')).error);
  assert.equal(calls.length,count);
});

test('practice, schedules, backups and public Valheim actions use explicit fields',async()=>{
  const {invoke,calls}=fixture();
  const {value}=await invoke('fleet');
  assert.deepEqual(value.games.filter(g=>g.serviceCreate).map(g=>g.id),['practice','valheim','valheim-crossplay']);
  const act=async body=>{
    assert.ok((await invoke('action',body)).value);
    return calls.at(-1)[1];
  };
  const p={id:'practice',revision:3};
  assert.deepEqual(await act({action:'preview',schedule:'0 6 * * *'}),{action:'preview',schedule:'0 6 * * *'});
  assert.deepEqual(await act({...p,action:'edit',game:'practice',name:'Lab',slots:3,port:28100,world:'Forbidden',running:true}),
    {...p,action:'edit',name:'Lab',slots:3,port:28100});
  await act({...p,action:'policy',backupOnStop:true,schedule:'0 6 * * *'});
  for(const action of ['start','stop','restart','archive','recover','backup'])await act({...p,action});
  await act({...p,action:'restore',name:'0'.repeat(17)+'-'+'x'.repeat(43)});
  await act({...p,action:'command',line:'status'});
  for(const game of ['practice','valheim','valheim-crossplay']){
    const made=await act({...p,action:'create',game,world:'Lab',name:'Lab',branch:'public',slots:3,port:28100});
    assert.deepEqual(made,{action:'create',game,world:'Lab',name:'Lab',slots:3,port:28100});
    if(game==='practice')continue;
    for(const action of ['install','update'])await act({action,id:game,revision:3});
    const response=await invoke('action',{action:'password',id:game,revision:3,password:'FixtureOnly123'});
    assert.deepEqual(response,{value:{id:game}});
  }
});

test('service dashboard denies stale, unapproved, attended, secret readback and installer actions',async()=>{
  const {invoke,calls,fleet}=fixture(false);
  const {value}=await invoke('fleet');
  assert.deepEqual(value.games.filter(g=>g.serviceCreate).map(g=>g.id),['practice']);
  const p={id:'practice',revision:3};
  for(const body of [
    {...p,action:'password',password:'FixtureOnly123'},{...p,action:'install'},
    {...p,action:'command',line:'quit'},{...p,action:'update',id:'valheim'},
    {...p,action:'command',id:'valheim',line:'status'},
    {...p,action:'restore',name:'../invalid'},{...p,action:'policy',updateOnRestart:true},
    {...p,action:'start',id:'attended'},{...p,action:'start',id:'unapproved'},
    {...p,action:'stop',revision:2},{...p,action:'edit',game:'valheim'},
    {action:'create',game:'practice',world:'Lab',branch:'experimental'},
    {action:'create',game:'valheim',world:'Lab'},{action:'create',game:'attended',world:'Lab'},
    {...p,action:'importFolder'},{...p,action:'branches'},{...p,action:'distribute'}
  ])assert.ok((await invoke('action',body)).error,body.action);
  assert.equal(calls.length,1);
  fleet.servers[1].running=true;
  await invoke('fleet');
  assert.ok((await invoke('action',{action:'password',id:'valheim',revision:3,password:'FixtureOnly123'})).error);
  assert.equal(calls.length,2);
});

test('private client errors and unexpected credentials never reach the page',async()=>{
  const f=fixture();
  await f.invoke('fleet');
  f.error=Object.assign(Error('FixtureOnly123'),{expose:true});
  const save=await f.invoke('action',{action:'password',id:'valheim',revision:3,password:'FixtureOnly123'});
  assert.doesNotMatch(save.error,/FixtureOnly123/);
  f.error=Error('Private connection metadata');
  assert.doesNotMatch((await f.invoke('fleet')).error,/metadata/);
  f.error=null;
  assert.ok((await f.invoke('action',{action:'start',id:'practice',revision:3})).error);
  f.fleet.servers[0].credentials={token:'private'};
  assert.ok((await f.invoke('fleet')).error);
  assert.equal(f.calls.length,4);
});

async function shell(primary=true){
  const state=fixture(),ipc=new Map();
  const ses=Object.assign(new EventEmitter(),{
    setPermissionCheckHandler:fn=>{state.permission=fn;},setPermissionRequestHandler:fn=>{state.request=fn;},
    webRequest:{onBeforeRequest:fn=>{state.requestURL=fn;}}
  });
  const app=Object.assign(new EventEmitter(),{
    getPath:()=>__dirname,setPath:(k,v)=>{state.profile=v;},setName(){},setAppUserModelId(){},
    requestSingleInstanceLock:()=>primary,whenReady:async()=>{},quit:()=>state.closed++
  });
  class Window extends EventEmitter {
    constructor(options){
      super();
      assert(!state.win);
      state.win=this;this.options=options;
      this.webContents=Object.assign(new EventEmitter(),{setWindowOpenHandler:fn=>{state.popup=fn;}});
    }
    isMinimized(){return this.minimized;}
    restore(){this.minimized=false;}
    isDestroyed(){return !!this.destroyed;}
    show(){this.visible=true;}
    focus(){this.focused=true;}
    async loadURL(url){this.webContents.mainFrame={url};this.emit('ready-to-show');}
  }
  await dashboard({app,Menu:{setApplicationMenu(){}},session:{defaultSession:ses},BrowserWindow:Window,
    ipcMain:{handle:(name,fn)=>ipc.set(name,fn)}},state.call,{mkdirSync(){},realpathSync:{native:p=>p}});
  return Object.assign(state,{app,ses,ipc});
}
test('the service dashboard opens exactly one sandboxed local page and denies other navigation',async()=>{
  const f=await shell();
  const wc=f.win.webContents;
  assert.equal(wc.mainFrame.url,pathToFileURL(path.resolve(__dirname,'../ui/index.html')).href);
  assert.equal(f.win.options.webPreferences.preload,path.resolve(__dirname,'../preload.cjs'));
  const prefs=f.win.options.webPreferences;
  assert.ok(prefs.sandbox&&prefs.contextIsolation&&prefs.webSecurity&&!prefs.nodeIntegration&&!prefs.devTools&&!prefs.webviewTag);
  assert.equal(f.popup().action,'deny');
  assert.equal(f.permission(),false);
  f.request(null,null,v=>assert.equal(v,false));
  for(const event of ['will-attach-webview','will-navigate','will-redirect','will-frame-navigate']){
    let denied=false;
    wc.emit(event,{preventDefault(){denied=true;}});
    assert.equal(denied,true);
  }
  for(const [relative,blocked] of [['app.js',false],['index.html',false],['app.css',false],['../service/client.cjs',true],['https://example.invalid',true]]){
    f.requestURL({url:new URL(relative,wc.mainFrame.url).href},r=>assert.equal(r.cancel,blocked));
  }
  f.win.minimized=true;
  f.app.emit('second-instance');
  assert(!f.win.minimized&&f.win.focused);
  const other=await shell(false);
  assert.equal(other.closed,1);
  assert.equal(other.win,undefined);
});
test('only the current dashboard main frame may use IPC, and closing never calls the service',async()=>{
  const f=await shell();
  const sender=f.win.webContents;
  const request={sender,senderFrame:sender.mainFrame};
  const fleet=f.ipc.get('lwc:fleet');
  assert.ok((await fleet({...request,sender:{}})).error);
  assert.ok((await fleet({...request,senderFrame:{...request.senderFrame}})).error);
  assert.ok((await fleet(request)).value.service);
  await f.ipc.get('lwc:tray')(request,true);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(f.closed,1);
  f.win.destroyed=true;
  assert.ok((await fleet(request)).error);
  f.app.emit('window-all-closed');
  assert.equal(f.closed,2);
  assert.deepEqual(f.calls,[['fleet']]);
});
