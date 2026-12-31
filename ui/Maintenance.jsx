import React,{useEffect,useState} from 'react';
import {RefreshCw,Check} from 'lucide-react';
const api=window.tower;

export function SteamBranch({v,set,assigned,steam}){
 const [choices,list]=useState([]),[pending,loading]=useState(false),[error,fail]=useState('');
 async function load(){
   loading(true);fail('');
   try{list(await api.act({action:'branches',game:v.game}));}
   catch(e){fail(e.message);}finally{loading(false);}
 }
 const options=choices.filter(x=>x.name!=='public');
 return <div>
 <label>Steam branch
 <select aria-label="Steam branch" value={v.branch||''} disabled={assigned||pending} onChange={e=>set({...v,branch:e.target.value})}>
 <option value="">Public · stable{choices.find(x=>x.name==='public')?' · '+choices.find(x=>x.name==='public').buildId:''}</option>
 {assigned&&v.branch&&<option value={v.branch}>{v.branch}</option>}
 {options.map(x=><option key={x.name} value={x.name}>{x.name} · Build {x.buildId}</option>)}
 </select></label>
 {!assigned&&steam&&<button type="button" style={{marginBlock:'7px'}} onClick={load} disabled={pending}><RefreshCw/>{pending?'Looking up builds…':'Check Steam branches'}</button>}
 <small>{assigned?'Create a separate instance to switch branches.':choices.length?choices.length+' public branches found. The branch is fixed per instance.':steam?'Only public branches with build information can be selected.':'Choose SteamCMD in Preferences to look up other builds.'}</small>
 {error&&<div className="error">{error}</div>}
 </div>;
}

export function Maintenance({server:s,data,error,busy,close,save}){
 const [v,set]=useState({backupOnStop:s.backupOnStop,backupOnStart:!!s.backupOnStart,schedule:s.schedule||'',backupSchedule:s.backupSchedule||'',deferIfPlayers:!!s.deferIfPlayers,updateOnRestart:!!s.updateOnRestart});
 const [hints,preview]=useState({});
 function change(k,x){set(prev=>({...prev,[k]:x,...(k==='schedule'&&x?{backupOnStop:true}:{})}));}
 useEffect(()=>{
   let active=true;
   const id=setTimeout(async()=>{
     const values={};
     await Promise.all(['schedule','backupSchedule'].map(async k=>{
       try{const {next}=await api.act({action:'preview',schedule:v[k].trim()});values[k]=next?'Next · '+new Date(next).toLocaleString():'Off';}
       catch(e){values[k]=e.message;}
     }));
     if(active)preview(values);
   },170);
   return()=>{active=false;clearTimeout(id);};
 },[v.schedule,v.backupSchedule]);
 const cron=(key,title,example)=><label>{title}<input placeholder={example} value={v[key]} onChange={e=>change(key,e.target.value)}/><small>{hints[key]}</small></label>;
 const option=(key,label,disabled=false)=><label className="row"><input type="checkbox" disabled={disabled} checked={!!v[key]} onChange={e=>change(key,e.target.checked)}/>{label}</label>;
 return <form className="editor" onSubmit={e=>{e.preventDefault();save(v)}}>
 <small>{s.name} · {data.zone} · Five cron fields, or leave blank to disable.</small>
 {cron('schedule','Restart schedule','Example 0 6 * * *')}
 <div className="row">{[['Off',''],['Daily at 06:00','0 6 * * *'],['Every six hours','0 */6 * * *']].map(([label,x])=><button type="button" key={label} className={'compact '+(x===v.schedule?'on':'')} onClick={()=>change('schedule',x)}>{label}</button>)}</div>
   {option('backupOnStart','Back up before starting a stopped server',false)}
 {option('backupOnStop','Verify a backup after a clean stop',!!v.schedule)}
 {s.game!=='practice'&&data.games.find(g=>g.id===s.game)?.storage!=='installation'&&option('updateOnRestart','Update Steam files after backup and before restart',!v.schedule||!data.steam)}
 {option('deferIfPlayers','Restart only after confirming zero players',!v.schedule)}
 <small>If the player count is unknown, this option skips the restart. A failed backup or update leaves the server stopped.</small>
 {cron('backupSchedule','Offline backup schedule','Example 30 3 * * *')}
 <small>Only runs when the server is already stopped. Missed jobs never run late.</small>
 {error&&<div className="error">{error}</div>}
 <footer><button type="button" onClick={close}>Cancel</button><button className="primary" disabled={busy}><Check/>Save schedule</button></footer>
 </form>;
}
