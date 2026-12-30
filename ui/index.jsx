import React,{useState as state,useEffect as effect,useRef as ref} from 'react';
import {createRoot} from 'react-dom/client';
import {Server,Boxes,Activity,Terminal,Clock3,HardDrive,History,Archive,Plus,Search,Play,Square,RotateCw,Settings2,
  ShieldCheck,ChevronRight,Check,X,Monitor,Cpu,MemoryStick,ArrowRight,PanelBottomClose,Database,Layers3,Users,ChevronsUpDown,Copy,Maximize2,Minimize2,CalendarClock,FolderClock,RefreshCw,LockKeyhole} from 'lucide-react';
import './style.css';
import Mods from './Mods';
import Startup from './Startup';
import {Discord} from './Discord';
import {Control} from './Control';
import {MessagesSquare,Puzzle} from 'lucide-react';
import {Readiness} from './Readiness';
import {SteamBranch,Maintenance} from './Maintenance';
import {Library,Legacy} from './Library';
const api=window.tower;
function pollVisible(refresh,ms){
 let timer;
 const sync=()=>{
   clearInterval(timer);
   if(!document.hidden){refresh();timer=setInterval(refresh,ms)}
 };
 document.addEventListener('visibilitychange',sync);
 sync();
 return ()=>{document.removeEventListener('visibilitychange',sync);clearInterval(timer)};
}
function DiscordCenter({data,copyStatus}){
 const [mode,setMode]=state('alerts');
 if(data.verifiedCopy)return <section className="card pad prefs">
   <b>Discord alerts</b>
   <Row k="Notifications" v={copyStatus?(copyStatus.discord.enabled?'Enabled':'Off'):'Unavailable'}/>
   <Row k="Delivery status" v={copyStatus?title(copyStatus.discord.status):'Unavailable'}/>
   <Row k="Last check" v={copyStatus?stamp(copyStatus.at):'—'}/>
   <p>The local coordinator manages notifications. This view is read-only.</p>
 </section>;
 if(data.service)return <section className="card pad prefs">
   <b>Service connections</b>
   <ServiceStatus label="Discord alerts" source="discord"/>
   <ServiceStatus label="Bot commands" source="control"/>
   <p>This dashboard shows service status only. Discord setup and permissions are unavailable here.</p>
 </section>;
 return <><div className="row" style={{marginBottom:12}}>
 <button className={mode==='alerts'?'primary':''} onClick={()=>setMode('alerts')}>Notifications</button>
 <button className={mode==='commands'?'primary':''} onClick={()=>setMode('commands')}>Bot commands</button></div>
 {mode==='alerts'?<Discord data={data}/>:<Control data={data}/>}</>;
}
function ModCenter({data,current}){
 const servers=data.servers.filter(x=>!x.archived&&['valheim','valheim-crossplay'].includes(x.game));
 const [chosen,pick]=state(current);
 const s=servers.find(x=>x.id===chosen)||servers[0];
 if(!s)return <section className="card pad"><h3>Valheim mods</h3><p>Add a Valheim Steam or Crossplay server to link a Gale or r2modman profile.</p><small>Choose an installed, stopped server to inspect packages and apply selected changes.</small></section>;
 return <><label>Server <select value={s.id} onChange={e=>pick(e.target.value)}>{servers.map(x=><option value={x.id} key={x.id}>{x.name} · {game(data,x).name}</option>)}</select></label>
  {data.service?<section className="card pad prefs"><ServiceStatus key={s.id} label="Mod monitoring" source="watch" id={s.id}/>
    <p>Choosing local profiles and installing mods requires a desktop session.</p></section>:<LinkedMods key={s.id} s={s}/>}</>;
}
function LinkedMods({s}){
 const [status,update]=state({}),[loader,setLoader]=state(null),[notice,tell]=state(''),[busy,work]=state(false);
 const id=s.id;
 effect(()=>{
   let active=true;
   const poll=()=>api.watch(id,'status').then(v=>{if(active)update(v)}).catch(()=>{if(active)tell('Cannot read monitoring status.')});
   const stop=pollVisible(poll,5000);
   return ()=>{active=false;stop()};
 },[id]);
 async function browse(){
   const result=await api.mods(id,'choose');
   if(result){setLoader(null);tell('');update(await api.watch(id,'status'));}
   return result;
 }
 async function bootstrap(apply){
   work(true);tell('');
   try{
     if(!apply)setLoader(await api.mods(id,'loader'));
     else{
       const result=await api.mods(id,'loaderApply',{revision:loader.revision});
       if(result){setLoader(null);tell('Loader installed. Refresh the profile before selecting mods.');}
     }
   }catch(err){tell(err.message);}
   finally{work(false);}
 }
 return <>
  {status.unreadable&&<div className="error">Saved mod links could not be read. Monitoring is paused.</div>}
  {(status.linked||notice)&&<section className="card pad"><div className="row"><b>BepInEx loader</b>
   <button className="compact" disabled={busy||s.running||s.blocked||!!s.task} onClick={()=>bootstrap(false)}>Check loader</button>
   {loader?.available&&!loader.installed&&<button className="compact" disabled={busy||s.running||s.blocked||!!s.task} onClick={()=>bootstrap(true)}>Review loader installation</button>}
  </div><small>{notice||(loader?.installed?'Already installed':loader?.reason || (loader?.available?'Found '+loader.files+' files. Install the loader before adding plugins.':'Check a trusted Windows loader before installing plugins. Stop the server to install.'))}</small></section>}
  <Mods server={s} chooseProfile={browse} refreshProfile={()=>api.mods(id,'refresh')}
   watch={status.watch} watchEnabled={!!status.enabled}
   setWatch={async enabled=>update(await api.watch(id,'settings',enabled))}
   checkUpdates={async()=>update(await api.watch(id,'check'))}
   applyMods={({revision,packages,approveCapacity})=>api.mods(id,'apply',{revision,packages,approveCapacity})}/>
 </>;
}
const backupOutcomes=new Map(Object.entries({
  checking:'Checking server',stopping:'Waiting for exit',writing:'Writing and verifying',
  verified:'Verified',unclean:'Exit unconfirmed',failed:'Backup failed',
  skipped:'Skipped',deferred:'Deferred',disabled:'Disabled',unconfirmed:'Unconfirmed'
}));
const stamp=t=>t?new Date(t).toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',second:'2-digit'}):'—';
const time=t=>new Date(t).toLocaleTimeString('en-GB');
const percent=x=>x==null?'—':(+x).toFixed(1)+'%';
const mem=n=>n==null?'—':n>=1024?(n/1024).toFixed(2)+' GB':Math.round(n)+' MB';
const duration=ms=>ms==null?'—':Math.floor(ms/3600000)+'h '+Math.floor(ms/60000%60)+'m '+Math.floor(ms/1000%60)+'s';
const title=s=>s[0].toUpperCase()+s.slice(1);
const status=s=>s.blocked?'Check lock':s.task?title(s.task):s.running?(s.responding?'Running':s.uptimeMs>(s.game==='zomboid'?420000:180000)?'Unconfirmed':'Starting'):s.reason?(s.installed?'Setup':'Not installed'):'Stopped';
const game=(data,s)=>data.games.find(g=>g.id===s.game);
// Match engine/plugin-games.reservation. Query ports move with the base
// even for negative offsets, while any fixed ports stay put.
function portBounds(g){
 const offset=g.pluginCode?g.queryOffset:0;
 return {min:Math.max(1024,1024-offset),max:Math.min(65536-(g.portSpan||2),65535-offset)};
}
function reservedPorts(g,base){
 const ports=Array.from({length:g?.portSpan||2},(_,i)=>base+i);
 if(g?.pluginCode)ports.push(base+g.queryOffset,...g.extraPorts);
 return ports;
}
function portLabel(g,base){
 const range=base+'–'+(base+(g.portSpan||2)-1);
 if(!g.pluginCode)return range;
 return range+' · Query '+(base+g.queryOffset)+(g.extraPorts.length?' · Fixed '+g.extraPorts.join(', '):'');
}
function sparePort(g,taken){
 const {min,max}=portBounds(g);
 if(g.pluginCode&&g.extraPorts.some(n=>taken.has(n)))return '';
 const first=Math.max(min,Math.min(max,g.defaultPort));
 const free=n=>reservedPorts(g,n).every(p=>!taken.has(p));
 // Prefer the existing pair-by-pair sequence, then check odd gaps and wrap.
 for(let n=first;n<=max;n+=2)if(free(n))return n;
 for(let n=first+1;n<=max;n+=2)if(free(n))return n;
 for(let n=first-1;n>=min;n--)if(free(n))return n;
 return '';
}
const Row=({k,v})=><div className="pair"><span>{k}</span><strong>{v}</strong></div>;
function ServiceStatus({label,source,id}){
 const [value,show]=state('Checking…');
 effect(()=>{
   let active=true;
   const poll=async()=>{
     try{
       const result=await (source==='watch'?api.watch(id,'status'):api[source]());
       if(active)show(result.supported===false||result.unreadable||result.locked?'Unavailable':result.enabled?'Enabled':result.enabled===false?'Off':'Unavailable');
     }catch{if(active)show('Unavailable')}
   };
   const stop=pollVisible(poll,30000);
   return ()=>{active=false;stop()};
 },[id,source]);
 return <Row k={label} v={value}/>;
}
function ExternalValheim({source,disconnected}){
 if(disconnected||source.available!==true||source.managedBy!=='WindowsGSM'){
   return <section className="card strip"><b><ShieldCheck/>Source unavailable</b></section>;
 }
 const running=source.running===true,unknown=source.running==null;
 return <section className="card" aria-label="Existing WindowsGSM server">
  <div className="strip actions">
   <div><b><Server/>{source.name}<small>Read-only</small></b>
    <small>WindowsGSM · Slot {source.slot} · World {source.world} · Port {source.port} · {source.crossplay?'Crossplay':'Steam'}</small>
   </div>
   <span className={'status '+(running?'ok':unknown?'wait':'')}>{unknown?'Status unknown':running?'Running':'Stopped'}</span>
  </div>
  <div className="strip">
   <small>{source.worldFiles} world files · {source.plugins} plugin DLLs · {source.patchers} patchers</small>
   <small>WindowsGSM auto-start {source.autoStart?'on':'off'}</small>
  </div>
  <div className="strip actions">
   <small>Node GSC installs are separate. Adding a server here leaves this world in WindowsGSM.</small>
   <details><summary>How to switch</summary>
    <ol>
     <li>Disable automatic start in WindowsGSM. Stop the server there and confirm it has saved and exited.</li>
     <li>Back up the complete world and BepInEx folders. Keep the original server intact.</li>
     <li>Verify the world, mods and patchers in a separate Node GSC installation before starting it. Run only one copy.</li>
    </ol>
   </details>
  </div>
 </section>;
}
function ServiceProfiles({data,open}){
 return <section className="card pad prefs">
  <b>Service profiles</b>
  <p>{data.steam?'The service installs Valheim from the public Steam branch.':'Set up SteamCMD for the service to create Valheim servers.'} Practice servers run locally without Steam.</p>
  {data.games.map(g=><div key={g.id} className="strip"><b>{g.name}</b>
   {g.serviceCreate?<button onClick={()=>open({type:'create',preset:g})}><Plus/>Configure server</button>:<small>Existing servers only</small>}</div>)}
  <p>Profiles that need an operator or a folder picker are unavailable in the service dashboard.</p>
 </section>;
}
function SearchBox({value,set,placeholder='Search servers or ports'}){
 return <label className="search"><Search/><input type="search" value={value} onChange={e=>set(e.target.value)} placeholder={placeholder}/></label>
}
function Graph({vals,kind='cpu',big=false}){
 const id=kind+(big?'chart':'spark'), width=big?720:132,h=big?138:38;
 const points=vals.filter(v=>Number.isFinite(v)).slice(big?-100:-32);
 const cap=kind==='cpu'?Math.max(10,Math.ceil(Math.max(0,...points)/10)*10):100;
 const line=points.map((n,i)=>(i*width/Math.max(1,points.length-1)).toFixed(1)+','+(h-Math.min(h,n*h/cap)).toFixed(1)).join(' ');
 return <svg className={'graph '+kind} viewBox={'0 -2 '+width+' '+(h+4)} preserveAspectRatio="none" role="img" aria-label={kind+' utilization, scale 0 to '+cap+' percent'}>
  <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="currentColor" stopOpacity=".22"/><stop offset="1" stopColor="currentColor" stopOpacity=".01"/></linearGradient></defs>
  {big&&[0,.25,.5,.75,1].map(n=><line key={n} x1={0} x2={width} y1={n*h} y2={n*h} stroke="#30363f" strokeDasharray="3 4"/>)}
  {points.length>1&&<><polygon points={'0,'+h+' '+line+' '+width+','+h} fill={'url(#'+id+')'}/><polyline points={line} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/></>}
 </svg>;
}
function Console({s,logs,run}){
 const [line,input]=state(''),[q,filter]=state(''),[paused,pause]=state(null);
 const output=ref();
 effect(()=>{ if(!paused)output.current.scrollTop=output.current.scrollHeight; },[logs.length,logs.at(-1),paused]);
 const allowed=s.game==='practice'&&s.running;
 const visible=(paused||logs).filter(x=>x.toLowerCase().includes(q.toLowerCase()));
 return <section className="console" data-keep-open={paused||line||q?'true':undefined}>
 <div className="strip"><b><Terminal/>Live console</b><SearchBox value={q} set={filter} placeholder="Filter output"/><button className="bare" onClick={()=>pause(paused?null:logs)}>{paused?'Resume':'Pause'}</button></div>
 <div className="output" ref={output} tabIndex={0}>
 {!visible.length&&<small>{q?'No matching messages.':s.reason||'Waiting for server output. Start the server to see its console.'}</small>}
 {visible.map((text,i)=>{const [,when,source,msg]=text.match(/^(\S+) \[(\w+)\] (.*)$/)||[];
 return <div className="line" key={i}><time>{when&&time(when)}</time><em className={source}>{source==='manager'?'HOST':source==='err'?'ERR':'GAME'}</em><span>{msg||text}</span></div>})}</div>
 <form className="command" onSubmit={async e=>{e.preventDefault();if(!line.trim())return;const ok=await run('command',{line:line.trim()});if(ok)input('')}}>
 <ChevronRight/><input aria-label="Console command" value={line} disabled={!allowed} placeholder={allowed?'Enter status, save or help':'Console input unavailable'} onChange={e=>input(e.target.value)}/>
 <button className="bare" disabled={!allowed||!line.trim()}>Send <ArrowRight/></button></form></section>
}
function EventLog({rows}){
 const [q,filter]=state('');
 const filtered=rows.filter(x=>[x.name,x.actor,x.note,x.action,x.result].join(' ').toLowerCase().includes(q.toLowerCase()));
 return <div className="card"><div className="strip"><b><History/>Activity log</b><SearchBox value={q} set={filter} placeholder="Filter by server or action"/></div>
 {filtered.length?filtered.map((x,i)=><div className="entry" key={i}><time>{stamp(x.at)}</time><span className={'result '+x.result}>{x.result==='ok'?'Success':title(x.result)}</span><div><strong>{x.name} · {title(x.action)}</strong>{x.note&&<small>{x.note}</small>}</div><small>{x.actor}</small></div>):<p className="pad">No matching activity.</p>}</div>
}
function Modal({label,children,close}){
 const dia=ref();effect(()=>{dia.current.showModal();},[]);
 return <dialog ref={dia} onCancel={e=>{e.preventDefault();close()}}><div className="strip"><h2>{label}</h2><button aria-label="Close dialog" className="bare" onClick={close}><X/></button></div>{children}</dialog>
}
function trialStatus(g,settings){
 if(g.id==='practice')return null;
 if(g.id==='zomboid'&&settings.zomboidMode!=='loopback')return 'Experimental · Steam hosting';
 if(settings.branch&&settings.branch!=='public'&&settings.branch!==g.defaultBranch)return 'Experimental · alternate branch';
 switch(g.trial?.result){
  case 'tested':return 'Tested locally';
  case 'failed':return 'Experimental · launch failed';
  case 'partial':return 'Experimental · partial test';
  default:return 'Experimental · awaiting live test';
 }
}
function Editor({s,data,preset,save,close,busy,error}){
 const taken=new Set(data.servers.filter(x=>x.id!==s?.id).flatMap(x=>reservedPorts(game(data,x),x.port)));
 const initial=g=>({game:g.id,...(g.id==='zomboid'?{zomboidMode:'steam'}:{}),branch:g.defaultBranch||'',backupSchedule:'',world:'World'+(data.servers.length+1),name:'',port:sparePort(g,taken),slots:g.defaultSlots,schedule:'',backupOnStop:!g.externalSaves});
 const available=data.service?data.games.filter(g=>s?g.id===s.game:g.serviceCreate):data.games;
 const [v,set]=state(()=>s||initial(preset||available[0])), [next,preview]=state('');
 const profile=game(data,v),bounds=portBounds(profile),base=Number(v.port);
 const status=trialStatus(profile,v);
 const experimental=status?.startsWith('Experimental');
 const [showAll,show]=state(()=>!!preset||!!s);
 const [accepted,accept]=state(false);
 const options=available.filter(g=>showAll||g.id==='practice'||g.trial?.result==='tested');
 const needsConsent=!s&&experimental&&!accepted;
 const valid=Number.isInteger(base)&&base>=bounds.min&&base<=bounds.max;
 const fixed=profile.pluginCode&&profile.extraPorts.find(n=>taken.has(n));
 const conflict=valid&&reservedPorts(profile,base).find(n=>taken.has(n));
 const prop=k=>({value:v[k],onChange:e=>set({...v,[k]:e.target.value})});
 effect(()=>{let current=true;const timer=setTimeout(()=>api.act({action:'preview',schedule:v.schedule}).then(r=>{if(current)preview(r.next?'Next restart · '+stamp(r.next):'Manual restarts only')}).catch(e=>{if(current)preview(e.message)}),180);return()=>{clearTimeout(timer);current=false}},[v.schedule]);
 return <Modal label={s?'Server settings':'Add server'} close={close}><form className="editor" onSubmit={e=>{e.preventDefault();if(!needsConsent)save(v)}}>
 {!s&&!preset&&<label className="row"><input type="checkbox" checked={showAll} onChange={e=>{
    show(e.target.checked);accept(false);
    if(!e.target.checked&&profile.id!=='practice'&&profile.trial?.result!=='tested')set({...initial(available[0]),name:v.name});
 }}/>Show experimental profiles</label>}
 <label>Game profile<select value={v.game} disabled={!!s} onChange={e=>{accept(false);set({...initial(options.find(g=>g.id===e.target.value)),name:v.name})}}>{options.map(g=><option key={g.id} value={g.id}>{g.name}{g.id!=='practice'&&g.trial?.result!=='tested'?' · experimental':''}{g.id!=='practice'?(g.manual?' · local import':data.live?' · dedicated':' · configuration only'):''}</option>)}</select></label>
 <small>{profile.description}</small>
 {status&&<section className={'trial-info'+(experimental?' experimental':'')} aria-label="Windows test status">
   <strong>{status}</strong>
   <small>{profile.trial?.note||'Start with a disposable world. Verify the console, ports, saves and a clean stop before inviting players.'}</small>
   {!s&&experimental&&<label className="row"><input type="checkbox" checked={accepted} onChange={e=>accept(e.target.checked)}/>Use this experimental configuration</label>}
 </section>}
  {!data.service&&v.game==='risingworld'&&<div className="warning">
  <label className="row"><input type="checkbox" checked={v.allowRisingWorldNetwork===true}
    onChange={e=>set({...v,allowRisingWorldNetwork:e.target.checked})}/>Allow external networking for this Rising World server</label>
  <small>Rising World connects to Steam and opens UDP sockets on all network interfaces, including VPNs, even with server listing disabled. Permission covers manual, scheduled and automatic starts until you revoke it here. Existing server.properties settings will be preserved.</small>
 </div>}
 {game(data,v).storage==='installation'&&!game(data,v).externalSaves&&<small>Backups include all game files, saves and configuration. Use a new instance for version changes.</small>}
  {!data.service&&game(data,v).manual&&<small>Import a prepared server folder containing {game(data,v).executable.win32} after saving.</small>}
 {v.game==='zomboid'&&<>
  <label>Hosting mode<select disabled={!!s} value={v.zomboidMode||'steam'} onChange={e=>{accept(false);set({...v,zomboidMode:e.target.value,slots:e.target.value==='loopback'?1:game(data,v).defaultSlots})}}>
   <option value="steam">Steam</option><option value="loopback">Local only · this PC</option>
  </select></label>
  <small>{v.zomboidMode==='loopback'?'One slot on this PC. Steam, public listing, RCON and mods are disabled.':'Steam hosting still needs a live test.'} Create a new instance to change modes.</small>
 </>}
 {game(data,v).defaultBranch&&<small>Required Steam branch · {game(data,v).defaultBranch}</small>}
  {data.service&&v.game!=='practice'&&<small>The service uses the public branch. Set a password before starting the server.</small>}
  {!data.service&&v.game!=='practice'&&!game(data,v).manual&&!game(data,v).defaultBranch&&<SteamBranch key={v.game} v={v} set={next=>{accept(false);set(next)}} assigned={!!s} steam={data.steam}/>}
 <label>Server name<input autoFocus required maxLength={64} placeholder="Name this instance" {...prop('name')}/></label>
 <div className="fields"><label>World<input required disabled={!!s} {...prop('world')}/></label><label>Base port<input type="number" {...bounds} required {...prop('port')}/></label><label>Slots<input type="number" min="1" max={v.zomboidMode==='loopback'?1:game(data,v).maxSlots||254} readOnly={v.zomboidMode==='loopback'} required {...prop('slots')}/></label></div>
 {profile.pluginCode&&valid&&<small aria-label="Reserved ports">Reserved TCP/UDP {portLabel(profile,base)}</small>}
 {fixed?<small className="warning" role="alert">Fixed port {fixed} is already reserved. Changing this base port cannot free it.</small>:
  !valid?<small className="warning" role="alert">Choose a base port from {bounds.min} to {bounds.max}.</small>:
  conflict?<small className="warning" role="alert">Port {conflict} is already reserved. Choose another base port.</small>:null}
 {game(data,v).externalSaves?<small>This game stores saves outside the installation. Use its own backup tools.</small>:<label className="row"><input type="checkbox" checked={v.backupOnStop} onChange={e=>set({...v,backupOnStop:e.target.checked})}/>Back up the world after a clean stop</label>}
 {game(data,v).shutdown==='operator'?<small>Save and exit in the game window before closing Node GSC. Automatic starts and schedules are disabled.</small>:<>
  <label className="row"><input type="checkbox" checked={!!v.autoStart} onChange={e=>set({...v,autoStart:e.target.checked})}/>{data.service?'Start when the Node GSC service starts':'Start when Node GSC opens'}</label>
 <label>Restart schedule · {data.zone}<input placeholder="Optional cron, e.g. 0 6 * * *" {...prop('schedule')}/></label>
 <div className="row">{[['Off',''],['Daily at 6 am','0 6 * * *'],['Every 6 hours','0 */6 * * *'],['Sundays','0 6 * * 0']].map(([l,a])=><button type="button" key={l} className={'compact '+(a===v.schedule?'on':'')} onClick={()=>set({...v,schedule:a,backupOnStop:a?true:v.backupOnStop})}>{l}</button>)}</div>
 <small>{next}</small></>}
 {error&&<div className="error">{error}</div>}
 <footer><button type="button" onClick={close}>Cancel</button><button className="primary" disabled={busy||needsConsent||!valid||!!fixed||!!conflict}><Check/>{s?'Save settings':'Create server'}</button></footer>
 </form></Modal>
}
function App(){
 const [library,loadLibrary]=state({catalog:{local:[],more:[],installedCount:0,builtInCount:0},legacy:[]});
 const [data,set]=state(null),[sid,select]=state(''),[detail,details]=state({}),[page,go]=state('Servers'),[query,search]=state('');
 const [disconnected,disconnect]=state(false);
 const service=data?.service===true;
 effect(()=>{api.library().then(loadLibrary).catch(e=>fail(e.message))},[]);
 const [tab,choose]=state('Console'),[modal,open]=state(null),[busy,work]=state(false),[msg,say]=state(''),[error,fail]=state('');
 const [history,plot]=state([]),[expanded,expand]=state(false),[order,sort]=state({field:'',dir:1}),[checked,check]=state([]),[archived,archive]=state(false);
 const [slow,mode]=state(localStorage.getItem('refresh')==='slow'), [dense,density]=state(localStorage.getItem('density')==='compact');
 const request=ref(0);
 const active=data?.servers.filter(s=>!!s.archived===archived)||[];
 const s=active.find(x=>x.id===sid)||active[0];
 const d=detail.id===s?.id?detail:{};
 async function refresh(target=s?.id){
  const seq=++request.current;
  try {
   const r=await api.fleet();
   if(seq!==request.current)return;
   if(!data && !sid){
     const initial=r.servers.find(x=>!x.archived&&x.running&&x.game!=='practice')||
       r.servers.find(x=>!x.archived&&x.autoStart&&x.game!=='practice');
     if(initial)select(initial.id);
   }
   if(!data&&r.service)fail('');
   set(r);disconnect(false);
   const selected=r.servers.find(x=>x.id===target);
   if(selected){const next=await api.detail(target);if(seq===request.current)details({id:target,...next})}
  } catch(e){if(seq===request.current){if(service)disconnect(true);else fail(e.message);}}
 }
 effect(()=>pollVisible(()=>refresh(),slow?6000:2000),[s?.id,slow,service]);
 effect(()=>{if(data?.host){
   const {cpuPercent,memoryMB,totalMB}=data.host;
   plot(rows=>[...rows.slice(-99),{cpuPercent,memoryMB,totalMB}]);
 }},[data?.host?.sampledAt,data?.host?.cpuPercent,data?.host?.memoryMB]);
 effect(()=>{if(!msg)return;const id=setTimeout(()=>say(''),3500);return()=>clearTimeout(id)},[msg]);
 effect(()=>{search('');check([]);expand(false)},[page,archived]);
 function close(){open(null);fail('')}
 function change(id){select(id);fail('');choose('Console')}
 async function run(action,fields={},target=s){
  if(busy)return false;
  work(true);fail('');
  try{
   const payload={action,id:target?.id,revision:target?.revision,...fields};
   const res=await api.act(payload);
   if(res?.cancelled)return false;
   if(action==='create'){archive(false);search('');go('Servers');change(res.id)}
   if(['recover','archive'].includes(action)){archive(false);change('')}
   await refresh(res.id);
   close();
   if(action==='selectOwner')say('Host change requested. Wait for the coordinator to confirm.');
   else if(action!=='command')say(title(action)+' complete'+(res.note?' · '+res.note:''));
   return true;
  }catch(e){fail(e.message);return false}finally{work(false)}
 }
 async function bulk(action,targets){
   work(true);fail('');
   const errors=[];
   for(const v of targets){try{await api.act({action,id:v.id,revision:v.revision})}catch(e){errors.push(v.name+' · '+e.message)}}
   close();check([]);await refresh();work(false);
   if(errors.length)fail(errors.join(' / '));else say(title(action)+' completed for '+targets.length+' servers');
 }
 if(!data)return <div className="pad">{error||'Connecting to the local engine…'}</div>;
 const locked=service&&(!s?.serviceManaged||disconnected);
 const copyStatus=data.verifiedCopy&&!disconnected?data.copyStatus:null;
 const players=x=>data.verifiedCopy&&disconnected?'—':x.players??'—';
 const native=service&&['valheim','valheim-crossplay'].includes(s?.game);
 const editable=x=>!service||(!disconnected&&!data.verifiedCopy&&x.serviceManaged);
 const canAdd=!service||(!disconnected&&data.games.some(g=>g.serviceCreate));
 const h=data.host, extern=h?.external||[];
 const pages=[['Servers',Server],['Game profiles',Boxes],['Backups',Database],['Mods',Puzzle],['Discord',MessagesSquare],['Activity',History],['Performance',Activity],['Readiness',ShieldCheck]];
 const matching=active.filter(x=>[x.name,x.game,x.port,x.world,status(x),game(data,x).name].join(' ').toLowerCase().includes(query.toLowerCase()));
 if(order.field)matching.sort((a,b)=>String(a[order.field]??'').localeCompare(String(b[order.field]??''),undefined,{numeric:true})*order.dir);
 const selected=matching.filter(x=>editable(x)&&checked.includes(x.id));
 const edit=()=>open({type:'edit',s});
 const confirm=(action,fields={},text='')=>open({type:'confirm',action,fields,text,s});
 const summary=<><div className="summary">
  <div><small><Cpu/>Tower CPU</small><strong>{percent(h?.cpuPercent)}</strong><Graph vals={history.map(x=>x.cpuPercent)}/></div>
  <div><small><MemoryStick/>Tower memory</small><strong>{mem(h?.memoryMB)} <i>/ {mem(h?.totalMB)}</i></strong><Graph kind="ram" vals={history.map(x=>x.memoryMB/x.totalMB*100)}/></div>
  <div><small><Server/>Managed</small><strong>{data.servers.filter(x=>x.running).length} <i>/ {data.servers.filter(x=>!x.archived).length} running</i></strong></div>
  <div><small><Monitor/>External</small><strong>{h?extern.length:'—'} <i>read-only</i></strong></div>
 </div></>;
 const nav=(p,I)=><button key={p} className={page===p?'selected':''} onClick={()=>go(p)}><I/>{p}</button>;
 const backups=s&&<div className="card"><div className="strip"><b><HardDrive/>World backups</b>{!service&&<button onClick={()=>api.folder(s.id)}>Open folder</button>}
 <button disabled={locked||game(data,s).externalSaves||busy||s.running||s.blocked||!!s.task||archived||(!data.live&&!game(data,s).manual&&s.game!=='practice'&&!s.offlineRecovery)} onClick={()=>run('backup')}><Plus/>Back up now</button></div>
 <p className="pad">{s.running?'Stop this server before taking or restoring a backup. ':''}Restore checks every file and saves the current world first.</p>
 {!!d.zips?.length&&<div className="zip"><ShieldCheck/> {d.zips.length} ZIP archives · {d.zips[0].name}</div>}
 {d.backups?.length?d.backups.map(x=>x.invalid?<div key={x.name} className="warning"><LockKeyhole/>Unreadable snapshot · {x.name} · Restore unavailable</div>:<div className="entry backup" key={x.name}><ShieldCheck/><div><strong>{stamp(x.createdAt)}</strong><small>{x.files} files · {x.size.toLocaleString()} bytes</small></div><button disabled={locked||game(data,s).externalSaves||s.running||s.blocked||!!s.task||busy||archived||(!data.live&&!game(data,s).manual&&s.game!=='practice'&&!s.offlineRecovery)} onClick={()=>confirm('restore',{name:x.name},'Restore the world from '+stamp(x.createdAt)+'? A safety snapshot will preserve the current world first.')}>Restore</button></div>):<small className="pad">No backups recorded for this world.</small>}</div>;
 const statusPanel=s&&<section className="card serverDetail">
 <div className="strip actions"><div><h2>{s.name}</h2><small>{s.game!=='practice'&&trialStatus(game(data,s),s)+' · '}{game(data,s).name} · {s.world}{s.game==='practice'?' · Isolated process':' · '+(s.zomboidMode==='loopback'?'This PC only':game(data,s).manual?'Local':s.branch||'public')+' · '+(game(data,s).transport==='both'?'TCP/UDP':(game(data,s).transport||'udp').toUpperCase())+' '+portLabel(game(data,s),s.port)}{data.verifiedCopy&&<> · Players {players(s)} / {s.slots}</>}</small></div>
 <div className="row">
 {locked?<small>Read-only service instance</small>:archived?<button onClick={()=>run('recover')}>Return to servers</button>:<>
 {(!service||data.verifiedCopy)&&s.running&&['valheim','valheim-crossplay'].includes(s.game)&&<button disabled={busy||s.blocked||(s.game==='valheim-crossplay'&&!s.confirmed)} onClick={()=>api.join(s.id).then(ok=>{if(ok)say(ok)}).catch(e=>fail(e.message))}><Users/>{s.game==='valheim-crossplay'&&!s.confirmed?'Waiting for PlayFab':'Join details'}</button>}
 {['valheim','valheim-crossplay'].includes(s.game)&&<button onClick={()=>go('Mods')}><Puzzle/>{service?'Mod status':'Manage mods'}</button>}
 {s.running&&game(data,s).shutdown==='operator'?<strong>Save and exit in the game window</strong>:s.running?<><button onClick={()=>confirm('restart',{},s.backupOnStop?'Wait for a clean exit, back up the world, then start a new process. A failed backup pauses the restart.':'Restart without a backup? Backup on stop is disabled.')} disabled={busy||data.verifiedCopy}><RotateCw/>Restart</button><button className="stop" disabled={busy||(data.verifiedCopy&&s.players!==0)} onClick={()=>run('stop')}><Square/>Stop</button></>:<button className="primary" disabled={busy||!!s.reason} onClick={()=>run('start')}><Play/>Start</button>}
 {(!service||native)&&(data.live||game(data,s).manual)&&s.game!=='practice'&&!s.running&&<>
 {game(data,s).requiresPassword!==false&&<button disabled={busy||s.blocked} onClick={()=>open({type:'password',s})}>Password</button>}
 {!service&&(game(data,s).manual||(data.live&&game(data,s).folderFallback&&!s.branch))&&!s.installed&&<button disabled={busy||s.blocked||!!s.task||!data.portable} onClick={()=>run('importFolder')}>Import server folder</button>}
 {(!service||data.steam)&&!game(data,s).manual&&(!s.installed||game(data,s).storage!=='installation')&&<button disabled={busy||s.blocked} onClick={()=>confirm(s.installed?'update':'install',{},'SteamCMD will download and validate a separate copy of '+game(data,s).name+' in this instance. Existing servers are outside this operation.')}>{s.installed?'Update':'Install'}</button>}</>}
 <button disabled={s.running||busy} title={s.running?'Stop before editing':'Edit server settings'} onClick={edit}><Settings2/>Edit</button></>}
 <button className="bare" title={expanded?'Show all servers':'Expand details'} onClick={()=>expand(!expanded)}>{expanded?<Minimize2/>:<Maximize2/>}</button></div></div>
 <div className="tabs">{['Console','Backups','Schedule','History'].map(p=><button className={p===tab?'sel':''} key={p} onClick={()=>choose(p)}>{p}</button>)}</div>
 {!service&&s.game!=='practice'&&game(data,s).storage!=='installation'&&!s.running&&s.installed&&data.servers.filter(x=>x.id!==s.id&&!x.running&&!x.archived&&x.game===s.game&&(x.branch||'')===(s.branch||'')&&x.installed).map(x=><button key={x.id} className="bare" onClick={()=>confirm('distribute',{source:x.id},'Copy verified stock files from '+x.name+' to '+s.name+'? Local configuration and world data are preserved.')}>Sync game files from {x.name}</button>)}
 {!service&&game(data,s).shutdown==='operator'&&<div className="warning">Save and exit from the server's own window before closing Node GSC. Automatic restarts are disabled.{game(data,s).externalSaves?' Use the game backup tools for external saves.':''}</div>}
 {s.game==='risingworld'&&s.allowRisingWorldNetwork===true&&<div className="warning">External networking allowed for Rising World. UDP sockets can be available on every interface. Stop the server and select Edit to revoke permission.</div>}
 {s.offlineRecovery&&<small className="pad">Local backups and restores are available while SteamCMD is disconnected.</small>}
 {s.reason&&<div className="warning"><LockKeyhole/>{s.reason} {data.portable&&!data.steam&&!game(data,s).manual&&s.game!=='practice'&&<button onClick={()=>go('Preferences')}>Set up SteamCMD</button>}</div>}
 {tab==='Console'?<div className="split"><Console key={s.id} s={s} logs={d.logs||[]} run={run}/>
 <div className="side"><b><ShieldCheck/>World protection</b><Row k="Backup on stop" v={s.backupOnStop?'Enabled':'Off'}/>{s.restartBackup&&<Row k="Restart backup" v={(backupOutcomes.get(s.restartBackup.outcome)||'Unconfirmed')+' · '+stamp(s.restartBackup.at)}/>}<Row k="Latest snapshot" v={stamp(d.backups?.find(x=>!x.invalid)?.createdAt)}/><Row k="Next restart" v={s.next?stamp(s.next):'Manual'}/><button disabled={locked||game(data,s).externalSaves||busy||s.running||s.blocked||!!s.task||archived||(!data.live&&!game(data,s).manual&&s.game!=='practice'&&!s.offlineRecovery)} title="Requires a stopped server" onClick={()=>run('backup')}><HardDrive/>Back up now</button></div></div>
 :tab==='Backups'?backups:tab==='History'?<EventLog rows={d.events||[]}/>:<div className="pad"><Row k="Local time zone" v={data.zone}/><Row k="Restart schedule" v={s.schedule||'Manual only'}/><Row k="Next run" v={stamp(s.next)}/><Row k="Backup on stop" v={s.backupOnStop?'Enabled':'Off'}/><Row k="Offline backup" v={s.nextBackup?stamp(s.nextBackup):'Off'}/><Row k="Scheduled update" v={s.updateOnRestart?'Enabled':'Off'}/><Row k="Restart when empty only" v={s.deferIfPlayers?'Yes':'No'}/>
 <p>{service?'Schedules run while the service is running, even with this dashboard closed.':'Schedules run while Node GSC is open.'} Missed jobs are recorded and skipped. Offline backups never stop a running game.</p>
 <div className="row"><button onClick={()=>open({type:'policy',s})} disabled={locked||busy||archived||s.blocked||game(data,s).shutdown==='operator'}><CalendarClock/>Edit schedule</button>{!locked&&!archived&&<button disabled={s.running} onClick={()=>confirm('archive',{},'Hide this server and suspend its schedule? All files stay in place.')}><Archive/>Archive</button>}</div></div>}
 </section>;
 function toTray(){
   if(service)return api.tray(false);
   // Only the default view can be regenerated from the manager. Never send
   // draft text, paused output or credentials across the bridge for this check.
   const initial=active.find(x=>x.running&&x.game!=='practice')||active.find(x=>x.autoStart&&x.game!=='practice')||active[0];
   const idle=page==='Servers'&&tab==='Console'&&s===initial&&!busy&&!msg&&!error&&!modal&&!archived&&
     !query&&!checked.length&&!order.field&&!expanded&&!document.querySelector('dialog,[data-keep-open]');
   return api.tray(idle);
 }
 return <div className={'app '+(dense?'dense':'')}><header><Layers3/><strong>Node GSC</strong><label aria-label="Application version">v{data.version}</label><span>{service?(disconnected?'Service disconnected':'Connected to local service'):'Game Server Control'}</span><button className="bare" onClick={toTray} title={service?'Close dashboard and leave servers running':'Minimize to tray'}>{service?<><X/>Close dashboard</>:<><PanelBottomClose/>Tray</>}</button></header>
 <aside><h4>Workspace</h4>{pages.map(([p,I])=>nav(p,I))}
 <h4>On this tower</h4>
 <div className="hostlist">{h?<><div className="local"><span className={'dot '+(h.managerRunning?'ok':'')}/>WindowsGSM<small>{h.managerRunning?'Detected':'Not detected'}</small></div>{extern.map(x=><button key={x.pid} onClick={()=>go('Performance')}><span className="dot ok"/><div>{x.name}<small>PID {x.pid} · Read-only</small></div></button>)}</>:<small>Checking processes…</small>}</div>
 <div className="bottom">{nav('Preferences',Settings2)}<small>{data.verifiedCopy?'Live copy · Local worker':service?'Service dashboard':data.portable?'Windows x64 · Portable':'Local workspace'}</small></div></aside>
 <main><div className="top"><h1>{page}</h1><div className="row">{page==='Servers'&&<button className="bare" onClick={()=>{archive(!archived);expand(false)}}><Archive/>{archived?'Active servers':'Archived'}</button>}{canAdd&&['Servers','Game profiles'].includes(page)&&<button className="primary" onClick={()=>open({type:'create'})}><Plus/>Add server</button>}</div></div>
 {service&&disconnected&&<div role="alert" className="error">Service unavailable. Showing the last results while the dashboard reconnects.</div>}
  {error&&!modal&&<div className="error">{error}<button className="bare" aria-label="Dismiss" onClick={()=>fail('')}><X/></button></div>}
 {page==='Servers'?<>
 {data.verifiedCopy&&<section className="card strip" aria-label="World synchronization">
   {copyStatus?<><b>Selected host · {copyStatus.owner==='windows'?'WindowsGSM':'Node GSC'}</b>
   <span>Revision {copyStatus.sync.revision} · {title(copyStatus.sync.status)}</span>
   <small>Discord · {title(copyStatus.discord.status)}</small>
   <button className="compact" disabled={busy||!data.canSelectOwner||!s||locked}
     title="Stop both servers before requesting a change"
     onClick={()=>run('selectOwner',{owner:copyStatus.owner==='windows'?'node':'windows'})}>
     Request {copyStatus.owner==='windows'?'Node GSC':'WindowsGSM'}</button></>
   :<span>Waiting for current host and sync status</span>}
 </section>}
 {!expanded&&<>{summary}
  {service&&!archived&&data.externalValheim&&<ExternalValheim source={data.externalValheim} disconnected={disconnected}/>}
 <section className="card listing">
  <div className="strip"><b>{archived?'Archived servers':service&&data.externalValheim?'Node GSC servers':'Server list'} <small>{matching.length}</small></b>
 {!!selected.length&&<div className="row">{['start','stop','restart','backup'].map(a=><button key={a} className="compact" disabled={busy} onClick={()=>open({type:'bulk',targets:selected,action:a})}>{title(a)}</button>)}</div>}
 <SearchBox value={query} set={search}/></div>
 <div className="tablewrap"><table><thead><tr><th><input type="checkbox" aria-label="Select visible servers" checked={!!selected.length&&selected.length===matching.filter(editable).length} disabled={archived||!matching.some(editable)} onChange={e=>check(e.target.checked?matching.filter(editable).map(x=>x.id):[])}/></th>
 {[['name','Server'],['running','Status'],['port','Port'],['players','Players'],['cpuPercent','CPU'],['memoryMB','Memory'],['uptimeMs','Uptime'],['pid','PID']].map(([key,label])=><th key={key}><button onClick={()=>sort({field:key,dir:order.field===key?-order.dir:1})}>{label}{key==='name'||key===order.field?<ChevronsUpDown/>:null}</button></th>)}</tr></thead>
 <tbody>{matching.map(x=><tr key={x.id} className={x.id===s?.id?'current':''} onClick={()=>change(x.id)}><td><input aria-label={'Select '+x.name} type="checkbox" disabled={archived||!editable(x)} checked={checked.includes(x.id)&&editable(x)} onClick={e=>e.stopPropagation()} onChange={e=>check(e.target.checked?[...checked,x.id]:checked.filter(k=>k!==x.id))}/></td><td><button className="name">{x.name}</button><small>{game(data,x).name}</small></td><td><span className={'status '+(x.running?'ok':x.reason?'wait':'')}><span className="dot"/>{status(x)}</span></td><td>{x.game==='practice'?'—':x.port}</td><td>{players(x)} / {x.slots}</td><td>{percent(x.cpuPercent)}</td><td>{mem(x.memoryMB)}</td><td>{x.running?duration(x.uptimeMs):'—'}</td><td>{x.pid||'—'}</td></tr>)}</tbody></table>
 {!matching.length&&<p className="pad">{query?'No matching servers.':archived?'No archived servers.':'Add a server to get started.'}</p>}</div></section></>}
 {s&&(expanded||matching.includes(s))?statusPanel:matching.length?<button onClick={()=>change(matching[0].id)}>View {matching[0].name}</button>:null}
 </>:page==='Game profiles'?(service?<ServiceProfiles data={data} open={open}/>:<Library catalog={library.catalog} data={data} open={open}/>)
  :page==='Discord'?<DiscordCenter data={data} copyStatus={copyStatus}/>
 :page==='Mods'?<ModCenter data={data} current={s?.id}/>
 :page==='Activity'?<EventLog rows={data.events}/>:page==='Backups'?<><select value={s?.id||''} onChange={e=>change(e.target.value)}>{active.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select>{backups||<p>No servers available.</p>}{!service&&<Legacy rows={library.legacy}/>}</>
 :page==='Readiness'?<Readiness/>:page==='Performance'?<>{summary}<div className="charts">{['cpu','ram'].map(k=><section key={k} className="card pad"><b>{k==='cpu'?'CPU utilization':'Physical memory'}</b><Graph big kind={k} vals={history.map(x=>k==='cpu'?x.cpuPercent:x.memoryMB/x.totalMB*100)}/><small>{history.length} recent samples · {k==='cpu'?percent(h?.cpuPercent):percent(h?.memoryMB/h?.totalMB*100)}</small></section>)}</div>
 <div className="card pad"><b><Monitor/>Local processes</b><Row k={service?'Service memory':'Electron app · total working sets'} v={mem(data.metrics?.memoryMB)}/>{extern.map(p=><Row key={p.pid} k={p.name+' · PID '+p.pid+' · read-only'} v={percent(p.cpuPercent)+' CPU · '+mem(p.memoryMB)}/>)}<small>External process sample · {stamp(h?.sampledAt)} · refreshed every 20 seconds</small></div></>
 :<div className="card pad prefs"><b>{service?'Dashboard preferences':'Desktop preferences'}</b>{!service&&<Startup servers={data.servers}/>} <label><input type="checkbox" checked={dense} onChange={()=>{density(!dense);localStorage.setItem('density',!dense?'compact':'standard')}}/> Compact server rows</label><label><input type="checkbox" checked={slow} onChange={()=>{mode(!slow);localStorage.setItem('refresh',!slow?'slow':'normal')}}/> Lower refresh rate · every 6 seconds</label>
 <Row k="Environment" v={service?'Local Node GSC service':data.portable?'Windows portable':'Isolated development'}/><Row k="SteamCMD" v={data.steam?'Configured':'Unavailable'}/>
 {data.portable&&<><p>Read installed WindowsGSM plugin metadata for this session. C# plugins stay on disk and are never executed.</p><button onClick={()=>api.profiles().then(result=>{if(result){loadLibrary(result);go('Game profiles');say(result.catalog.installedCount+' plugins found')}}).catch(e=>fail(e.message))}>Read plugins folder</button><p>Choose a dedicated local copy of SteamCMD for installing game files. The app checks Valve’s signature before each installation. Keep the tool separate from any other manager.</p><button onClick={()=>api.installer().then(async ok=>{if(ok){await refresh();say('SteamCMD verified')}}).catch(e=>fail(e.message))}>Choose SteamCMD</button></>}<Row k="External processes" v="Read-only"/><Row k="Discord alerts" v={data.discord?'Enabled':'Off'}/><button onClick={()=>go('Discord')}>{service?'View connection status':'Manage Discord and bot access'}</button><Row k="Application version" v={data.version}/><p>{service?'Closing this dashboard leaves the service and its servers running. Configure SteamCMD and access permissions in the service.':'Use Tray in the title bar to leave servers running. Closing the app asks before stopping managed processes.'}</p></div>}
 </main>
 {msg&&<div className="toast" role="status"><Check/>{msg}</div>}
 {modal&&(modal.type==='policy'?<Modal label="Maintenance schedule" close={close}><Maintenance server={modal.s} data={data} error={error} busy={busy} close={close} save={v=>run('policy',v,modal.s)}/></Modal>:modal.type==='password'?<Modal label="Set server password" close={close}><form className="editor" onSubmit={e=>{e.preventDefault();const password=new FormData(e.target).get('secret');if(service)e.target.reset();run('password',{password},modal.s)}}>
 <label>{game(data,modal.s).passwordLabel}<input autoFocus type="password" name="secret" minLength={8} maxLength={64} required autoComplete="new-password"/></label>
 <p>Use 8–64 letters, numbers, underscores, periods or hyphens. {data.service?'The service stores the password privately. You cannot retrieve it from this dashboard.':'Saved with Windows credential encryption.'} The game requires a launch argument visible to system administrators.</p>
 {error&&<div className="error">{error}</div>}<footer><button className="primary" disabled={busy}>Save password</button></footer></form></Modal>:['create','edit'].includes(modal.type)?<Editor s={modal.s} data={data} preset={modal.preset} close={close} busy={busy} error={error} save={v=>run(modal.type,v,modal.s)}/>:<Modal label={title(modal.action)+' '+(modal.targets?modal.targets.length+' servers':modal.s.name)} close={close}><div className="editor"><p>{modal.text||modal.targets.map(x=>x.name+' · '+status(x)).join(' / ')}</p>{modal.targets&&<small>Each target is checked in sequence. Ineligible operations are skipped and reported.</small>}{error&&<div className="error">{error}</div>}<footer><button onClick={close}>Cancel</button><button className="primary" disabled={busy} onClick={()=>modal.targets?bulk(modal.action,modal.targets):run(modal.action,modal.fields,modal.s)}>Confirm {modal.action}</button></footer></div></Modal>)}
 </div>
}
createRoot(document.getElementById('root')).render(<App/>);
