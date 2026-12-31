import React,{useEffect,useMemo,useRef,useState} from 'react';
import {AlertTriangle,Check,FolderOpen,LockKeyhole,Package,RefreshCw,Search} from 'lucide-react';
import './mods.css';

const labels={
  install:'New', update:'Update', current:'Current', disabled:'Disabled', pinned:'Pinned',
  protected:'Protected', unsupported:'Review manually',
};
const help={
  disabled:'Disabled or absent from the enabled profile list.',
  pinned:'Reserved package or loader. Managed separately.',
  protected:'Existing, edited or conflicting files are preserved. Downgrades are blocked.',
  unsupported:'Requires a package manifest, version, dependency list and plugin DLL.',
};
const quantity=(n,label)=>n+' '+label+(n===1?'':'s');
const actionable=item=>['install','update'].includes(item.status) && !item.missing?.length;

export default function Mods({server,...actions}){
  // A new instance always starts with an empty selection. An old asynchronous
  // response cannot repopulate an instance that was selected in the meantime.
  return <Review key={server.id} server={server} {...actions}/>;
}

function Review({server,service,chooseProfile,refreshProfile,applyMods,linked,watch,watchEnabled=false,setWatch,checkUpdates}){
  const [review,show]=useState(null),[selected,select]=useState([]),[busy,work]=useState('');
  const [search,find]=useState(''),[filter,category]=useState('all'),[consent,trust]=useState(false);
  const [limitApproval,approveLimit]=useState(null);
  const [error,fail]=useState(''),[result,success]=useState('');
  const active=useRef(true),pending=useRef(false),opened=useRef(false);
  useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
  const rows=review?.items||[];
  const byId=useMemo(()=>new Map(rows.map(i=>[i.id.toLowerCase(),i])),[rows]);
  const updates=rows.filter(i=>i.status==='update'&&actionable(i));
  const chosen=rows.filter(i=>selected.includes(i.id));
  const needs=new Set(),unavailable=new Set();
  for(const item of chosen) for(const dep of item.required||[]){
    const match=byId.get(dep.id.toLowerCase());
    if(!match||!actionable(match))unavailable.add(dep.id);
    else if(!selected.includes(match.id))needs.add(match.id);
  }
  const gate=server.archived?'Restore this instance first.':server.blocked?'Resolve the process or storage lock first.':
    server.installed===false?'Install the Valheim server files first.':'';
  const blocked=!!(busy||gate||server.task);
  const limit=review?.capacity;
  const stale=limit && (limit.serverRevision!==server.revision || limit.slots!==server.slots);
  const canRepair=limit?.status==='ready' && !stale && !server.running && !blocked && !selected.length;
  useEffect(()=>{approveLimit(null);},[server.running,server.revision,server.slots]);
  const versions=new Map((watch?.items||[]).map(i=>[i.id.toLowerCase(),i]));
  const visible=rows.filter(i=>(filter==='all'||(filter==='selected'?selected.includes(i.id):
    filter==='available'?actionable(i):filter==='locked'?!actionable(i):i.status===filter))&&
    i.id.toLowerCase().includes(search.trim().toLowerCase()));
  function choose(ids){select([...new Set(ids)]);approveLimit(null);trust(false);fail('');success('');}
  function reset(data){show(data);select([]);approveLimit(null);trust(false);find('');category('all');}
  async function run(action){
    if(pending.current||blocked||(action==='apply'&&server.running))return;
    if(action==='capacity'&&(!canRepair||limitApproval!==limit.revision))return;
    pending.current=true;work(action);fail('');success('');
    try{
      if(action==='watch'){
        await setWatch(!watchEnabled);
      }else if(action==='check'){
        await checkUpdates();
      }else if(action==='apply'||action==='capacity'){
        const done=await applyMods(action==='capacity'
          ?{revision:limit.revision,packages:[],approveCapacity:true}
          :{revision:review.revision,packages:selected});
        if(!active.current)return;
        reset(null);
        success(action==='capacity'
          ?'MaxPlayerCount saved and verified at '+done.slots+'. Start the server to apply the change.'
          :done.installed+' added · '+done.updated+' updated · '+quantity(done.files,'file')+' verified. Start the server separately when ready.');
        if(refreshProfile){
          try{const fresh=await refreshProfile();if(active.current&&fresh)reset(fresh);}
          catch{if(active.current)fail('Changes were applied. Choose the profile again to refresh this view.');}
        }
      }else{
        const fresh=await (action==='choose'?chooseProfile():refreshProfile());
        if(active.current && fresh)reset(fresh);
      }
    }catch(e){
      if(!active.current)return;
      trust(false);
      if(action==='capacity'){approveLimit(null);show({...review,capacity:{...limit,status:'retry',revision:null}});}
      fail(e?.message||'Unable to verify this profile. Check the server state and try again.');
    }finally{
      pending.current=false;
      if(active.current)work('');
    }
  }

  useEffect(()=>{
    if(!linked || opened.current || blocked || !refreshProfile) return;
    opened.current=true;
    if(!review) void run('refresh');
  },[linked,blocked,review,refreshProfile]);

  return <div className="addonReview" aria-busy={!!busy}>
    <div className="addonHead"><div>
      <h2>Manage add-ons</h2>
      <small>Valheim · {server.name}</small>
    </div><div className="addonTools">
      {(review||linked)&&refreshProfile&&<button type="button" disabled={blocked} onClick={()=>run('refresh')}><RefreshCw/>{review?'Refresh':'Open linked profile'}</button>}
      <button type="button" disabled={blocked} className={review?'':'primary'} onClick={()=>run('choose')}><FolderOpen/>{service?'Link staged profile':review?'Change profile':'Choose profile'}</button>
    </div></div>
    {!review&&<p>{service?'Link the staged profile to review packages.':linked?'Open the linked profile to review packages.':'Select the Gale or r2modman profile folder containing BepInEx/plugins.'} Download updates in your mod manager first. Only packages you approve are copied to this server.</p>}
    {gate&&<p className="addonTip">{gate}</p>}
    {server.running&&<p className="addonTip">Read-only review while running. Stop the server before applying add-ons.</p>}
    {setWatch&&(review||watchEnabled)&&<div className="addonWatch">
      <div className="addonHead">
        <label className="addonConsent"><input type="checkbox" checked={watchEnabled} disabled={blocked} onChange={()=>run('watch')}/>Remember profile and alert admins about updates</label>
        {watchEnabled&&checkUpdates&&<button type="button" className="compact" disabled={blocked} onClick={()=>run('check')}><RefreshCw/>Check now</button>}
      </div>
      <small>Opting in saves the profile location locally and checks Thunderstore’s public Valheim catalog. Downloads and installation stay manual.</small>
      {watchEnabled&&watch&&<>
        <small>{quantity(watch.count||0,'update')} · Last check {new Date(watch.checkedAt).toLocaleString()}{watch.onlineAt?' · Catalog '+new Date(watch.onlineAt).toLocaleString():''}</small>
        {watch.error&&<p className="addonMissing">{watch.error}</p>}
        {!review&&watch.items?.filter(i=>i.status!=='current').slice(0,8).map(i=><small key={i.id}>{i.id} · Installed {i.installed||'—'} · Staged {i.staged||'—'} · Available {i.available||'—'}</small>)}
      </>}
    </div>}
    <div role="status" aria-live="polite">
      {busy&&<p className="addonProgress">{busy==='capacity'?'Verifying the saved slot limit…':busy==='apply'?'Verifying and applying approved files…':busy==='check'?'Checking Thunderstore…':'Checking profile and server files…'}</p>}
      {result&&<p className="addonDone"><Check/>{result}</p>}
    </div>
    {error&&<p className="addonTip" role="alert"><AlertTriangle/>{error}</p>}
    {review&&<>
      <div className="addonSummary">
        <strong><Package/>{review.manager}</strong>
        <span>{quantity(rows.length,'package')}</span>
        <span>{quantity(updates.length,'update')}</span>
        <span>{rows.filter(i=>i.status==='install'&&actionable(i)).length} available to add</span>
        {review.skipped>0&&<span>{review.skipped} unrecognized entries skipped</span>}
      </div>
      <p className={review.loader?'':'addonTip'}>{review.loader?'BepInEx core file detected. Confirm the loader is enabled at launch.':'BepInEx core was not detected. Files can be staged, but the server needs a compatible, enabled BepInEx loader to run them.'} Package updates preserve the loader, server configuration, custom files and pinned packages.</p>
      {limit&&!server.running&&<div className="addonWatch">
        <strong>Azumatt MaxPlayerCount</strong>
        {stale?<small>The manager settings changed. Refresh to compare the new limit.</small>:<>
          <small>Manager {limit.slots} · Saved mod limit {limit.current??'unavailable'} · Supported range 1–{limit.max}</small>
          {limit.status==='matched'&&<small>The saved limits match. Other game or platform limits may apply.</small>}
          {limit.status==='retry'&&<small>Refresh the profile to compare both saved limits again.</small>}
          {limit.status==='range'&&<small>Choose a manager limit within the supported range before syncing.</small>}
          {limit.status==='unavailable'&&<small>Check the loader and the server’s existing mod settings. Refresh after resolving missing or protected files.</small>}
          {limit.status==='ready'&&<>
            <label className="addonConsent"><input type="checkbox" disabled={!canRepair}
              checked={limitApproval===limit.revision} onChange={e=>approveLimit(e.target.checked?limit.revision:null)}/>
              Change only the server’s MaxPlayerCount from {limit.current} to {limit.slots}. The new limit takes effect at the next start.</label>
            <div className="addonHead">
              <small>{selected.length?'Clear package selections to review this change separately.':'No packages will be installed.'}</small>
              <button type="button" disabled={!canRepair||limitApproval!==limit.revision} onClick={()=>run('capacity')}>Apply slot limit</button>
            </div>
          </>}
        </>}
      </div>}
      <div className="addonTools">
        <div className="addonSearch"><Search/><input aria-label="Search add-ons" placeholder="Search packages" value={search} onChange={e=>find(e.target.value)}/></div>
        <select aria-label="Filter add-ons" value={filter} onChange={e=>category(e.target.value)}>
          <option value="all">All packages</option><option value="update">Updates</option>
          <option value="available">Available</option><option value="selected">Selected</option><option value="locked">Unavailable</option>
        </select>
        <button type="button" disabled={blocked||!updates.length} onClick={()=>{choose(updates.map(i=>i.id));category('selected');find('');}}>Select all updates</button>
        <button type="button" disabled={blocked||!selected.length} onClick={()=>choose([])}>Clear</button>
      </div>
      <div className="addonList" role="group" aria-label="Profile packages">
        {!visible.length&&<p>{rows.length?'No packages match this filter.':'No supported package folders were found. Check the selected profile.'}</p>}
        {visible.map(item=>{
          const checked=selected.includes(item.id);
          const missing=item.missing?.length;
          return <label className={'addonItem '+(checked?'isChecked':'')} key={item.id}>
            <input type="checkbox" checked={checked} disabled={blocked||!actionable(item)}
              onChange={e=>choose(e.target.checked?[...selected,item.id]:selected.filter(id=>id!==item.id))}/>
            <div><strong>{item.id}</strong>
            <small>Installed {item.installed||'—'} · Staged {item.version||'—'} · Available {watchEnabled?versions.get(item.id.toLowerCase())?.available||'—':'Off'}
              {item.files>0&&' · '+quantity(item.files,'file')}{item.ignored>0&&' · '+quantity(item.ignored,'unsupported file')+' excluded'}</small>
            {help[item.status]&&<small>{help[item.status]}</small>}
            {!!item.dependencies?.length&&<small>Requires {item.dependencies.map(d=>d.id+' ≥ '+d.version).join(', ')}</small>}
            {!!missing&&<small className="addonMissing">Missing or unavailable · {item.missing.map(d=>d.id).join(', ')}</small>}
            </div>
            <span className={'addonBadge '+(actionable(item)?'canApply':'')}>{!actionable(item)&&<LockKeyhole/>}{missing?'Blocked':labels[item.status]}</span>
          </label>;
        })}
      </div>
      {(needs.size>0||unavailable.size>0)&&<div className="addonTip">
        {needs.size>0&&<p>Also required · {[...needs].join(', ')}</p>}
        {unavailable.size>0&&<p>Unavailable · {[...unavailable].join(', ')}</p>}
        {needs.size>0&&<button type="button" disabled={blocked} onClick={()=>{choose([...selected,...needs]);category('selected');find('');}}>Include required packages</button>}
      </div>}
      <label className="addonConsent"><input type="checkbox" checked={consent} disabled={blocked||!chosen.length}
        onChange={e=>trust(e.target.checked)}/>I trust these packages and checked server compatibility. Their DLLs can run with server permissions on the next launch.</label>
      <div className="addonHead">
        <small>{chosen.length} approved · {quantity(chosen.reduce((n,i)=>n+i.files,0),'file')} · No automatic restart</small>
        <button type="button" className="primary" disabled={blocked||server.running||!consent||!chosen.length||needs.size>0||unavailable.size>0} onClick={()=>run('apply')}>Apply approved</button>
      </div>
    </>}
  </div>;
}
