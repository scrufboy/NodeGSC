import React,{useState,useEffect} from 'react';

export default function Startup({servers}){
  const [value,setValue]=useState(null);
  const [pending,setPending]=useState(true);
  const [failed,setFailed]=useState(false);
  const selected=servers.filter(s=>s.autoStart&&!s.archived);
  async function update(enabled){
    setPending(true);
    setFailed(false);
    try{
      const result=await (enabled===undefined ? window.tower.startupStatus() : window.tower.setStartup(enabled));
      setValue(result);
    }catch{setFailed(true);}
    finally{setPending(false);}
  }
  useEffect(()=>{void update();},[]);
  const error=failed?'Could not reach Windows startup settings.':value?.error;
  const disabled=pending||!!error||!value?.supported||!!value?.conflict;
  return <section aria-label="Windows startup" aria-busy={pending} className="checks">
    <label><input type="checkbox" checked={!!value?.enabled} disabled={disabled}
      onChange={e=>update(e.target.checked)}/>Start Node GSC in the tray when I sign in</label>
    <div role="status">
      {pending?<p>Checking Windows startup…</p>
        :error?<p className="review">{error}</p>
        :!value?.supported?<p>Windows startup is available in the portable Windows build.</p>
        :value.stale?<p className="review">Windows points to an older copy. Enable startup here to use this folder.</p>
        :value.enabled?<p className="info">Scheduled for 10 seconds after you sign in. Open the tray icon to manage servers.</p>
        :<p>Off. You can still open Node GSC manually.</p>}
    </div>
    {value?.stale&&!error&&<button disabled={disabled} onClick={()=>update(true)}>Use this copy at sign-in</button>}
    {error&&<button disabled={pending} onClick={()=>update()}>Check again</button>}
    <p><strong>Start with Node GSC · {selected.length}</strong>
      {selected.length?selected.map(s=>s.name).join(', '):'No servers selected.'}</p>
    <p>Edit a stopped server and select “Start when Node GSC opens” to include it. Use Stop and exit before restarting Windows.</p>
  </section>;
}
