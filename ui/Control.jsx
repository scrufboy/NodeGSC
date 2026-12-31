import React, {useEffect, useState} from 'react';
import {Plus, RefreshCw, Save, ShieldCheck, Trash2} from 'lucide-react';
import './control.css';

const states = {
  off:'Off', connecting:'Connecting', registering:'Checking the slash command', online:'Connected',
  retrying:'Waiting to reconnect', offline:'Disconnected. Check the connection and save again.',
  locked:'Secure storage unavailable. Check your operating-system account.',
  credentials:'Access denied. Check the bot token and Discord server installation.',
  conflict:'No compatible /nodegsc command. Save to register a missing command or use a separate bot if the name is taken.',
};
const api = window.tower;

export function Control({data}) {
  const [saved,setSaved] = useState(null), [draft,setDraft] = useState(null);
  const [busy,setBusy] = useState(false), [error,setError] = useState(''), [confirm,setConfirm] = useState('');
  const servers = data.servers.filter(s => s.game !== 'practice' && !s.archived);
  const edited = saved !== draft;
  function load(next) {
    setSaved(next);
    setDraft(next);
    setConfirm('');
    setError('');
  }
  useEffect(() => {
    let active = true;
    api.control().then(next => {if (active) load(next);})
      .catch(() => {if (active) setError('Could not read bot settings.');});
    return () => {active = false;};
  }, []);
  useEffect(() => {
    if (busy || edited || !saved?.enabled || confirm) return;
    let active = true;
    const timer = setInterval(() => {
      if (document.hidden) return;
      api.control().then(next => {if (active) load(next);}).catch(() => {});
    }, 6000);
    return () => {active = false; clearInterval(timer);};
  }, [busy,edited,saved?.enabled,confirm]);

  function edit(patch) {
    setDraft(old => ({...old,...patch}));
    setError('');
    setConfirm('');
  }
  async function apply(mode) {
    setBusy(true);
    try {
      if (mode === 'reload') load(await api.control());
      else {
        const body = mode === 'reset' ? {reset:true,revision:saved.revision} :
          mode === 'disable' ? {...saved,enabled:false} : draft;
        load(await api.saveControl(body));
      }
    } catch (err) {
      setError(mode === 'reload' ? 'Could not read bot settings.' : err.message || 'Could not save bot settings.');
      setConfirm('');
    } finally {setBusy(false);}
  }
  if (!draft) return <section className="card pad">
    {error ? <><p role="alert">{error}</p><button onClick={() => apply('reload')}>Retry</button></> :
      <p role="status">Reading command settings…</p>}
  </section>;

  const {grants,actions} = draft;
  const endpoints=draft.endpoints||[];
  function setEndpoint(server,patch){
    const current=endpoints.find(e=>e.server===server)||{server,port:27015};
    const others=endpoints.filter(e=>e.server!==server);
    edit({endpoints:patch?[...others,{...current,...patch}]:others});
  }
  const locked = !saved.encryption || saved.locked;
  function change(index,patch) {
    edit({grants:grants.map((g,i) => index === i ? {...g,...patch} : g)});
  }
  return <section className="card nodegsc-control" aria-label="Discord commands">
    <div className="strip">
      <b><ShieldCheck/>Node GSC bot</b>
      <div className="row">
        {saved.enabled && <button className="compact stop" disabled={busy} onClick={() => apply('disable')}>Disable now</button>}
        <button className="compact" disabled={busy} onClick={() => edited ? load(saved) : apply('reload')}>
          <RefreshCw/>{edited ? 'Discard edits' : 'Refresh'}</button>
      </div>
    </div>
    <div className="nodegsc-state" aria-live="polite">
      <strong className={saved.state === 'online' ? 'ok' : ''}>{states[saved.state]}</strong>
      {saved.last && <small>Last request · {actions[saved.last.action]} · {new Date(saved.last.at).toLocaleString()}</small>}
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    {locked && <p className="warning">Bot settings are locked. Check secure storage before making changes.</p>}
    <fieldset disabled={busy || locked} className="pad">
      <p>Use a dedicated Discord bot for <strong>/nodegsc</strong>. Install it in one Discord server with application commands. Grant command access in Discord’s integration settings and add individual users here.</p>
      <label className="row"><input type="checkbox" checked={draft.enabled} onChange={e => edit({enabled:e.target.checked})}/>Enable incoming commands</label>
      <div className="nodegsc-fields">
        <label>Bot token<input type="password" autoComplete="new-password" spellCheck={false} maxLength={266}
          value={draft.token || ''} placeholder={draft.configured ? 'Encrypted · paste to replace' : 'Dedicated bot token'}
          onChange={e => edit({token:e.target.value})}/></label>
        <label>Discord server ID<input inputMode="numeric" maxLength={20} value={draft.guild}
          onChange={e => edit({guild:e.target.value})} placeholder="Guild ID"/></label>
        <label>Channel ID<input inputMode="numeric" maxLength={20} value={draft.channel}
          onChange={e => edit({channel:e.target.value})} placeholder="Allowed channel"/></label>
      </div>
      <small>Enable Developer Mode in Discord to copy numeric IDs. Stored tokens stay encrypted on this computer. Leave the field blank to keep the saved token.</small>
      <div className="nodegsc-head"><b>Local RCON</b></div>
      <small>Enable RCON in the game first. Use the game’s TCP port and password. Grant Send and read only to trusted administrators.</small>
      {servers.map(s=>{
        const endpoint=endpoints.find(e=>e.server===s.id);
        return <div className="nodegsc-fields" key={s.id}>
          <label className="row"><input type="checkbox" checked={!!endpoint} onChange={e=>setEndpoint(s.id,e.target.checked?{}:null)}/>{s.name}</label>
          {endpoint&&<><label>TCP port<input type="number" min="1024" max="65535" value={endpoint.port} onChange={e=>setEndpoint(s.id,{port:Number(e.target.value)})}/></label>
          <label>RCON password<input type="password" autoComplete="new-password" value={endpoint.password||''} placeholder={endpoint.configured?'Saved · enter to replace':'Game password'} onChange={e=>setEndpoint(s.id,{password:e.target.value})}/></label></>}
        </div>;
      })}
      <div className="nodegsc-head">
        <b>User permissions</b>
        <button className="compact" disabled={!servers.length || grants.length >= 100}
          onClick={() => edit({grants:[...grants,{user:'',server:'',actions:['status']}]})}><Plus/>Add grant</button>
      </div>
      {!grants.length && <small>{servers.length ? 'Nobody can issue commands until you add a grant.' :
        'Add a dedicated server first. Practice and archived servers are excluded.'}</small>}
      {grants.map((rule,index) => <div className="nodegsc-rule" key={index}>
        <div className="nodegsc-fields">
          <label>User ID<input inputMode="numeric" maxLength={20} placeholder="Individual user ID"
            value={rule.user} onChange={e => change(index,{user:e.target.value})}/></label>
          <label>Game server<select value={rule.server} onChange={e => change(index,{server:e.target.value})}>
            <option value="">Choose a server</option>
            {rule.server && !servers.some(s => s.id === rule.server) && <option disabled value={rule.server}>Unavailable</option>}
            {servers.map(s => <option key={s.id} value={s.id}>Slot {s.slot} · {s.name}</option>)}
          </select></label>
          <button className="bare" onClick={() => edit({grants:grants.filter((_,i) => i !== index)})}><Trash2/>Remove</button>
        </div>
        <div className="row" role="group" aria-label={'Allowed actions for grant ' + (index+1)}>
          {Object.entries(actions).map(([key,label]) => <label key={key} className="row">
            <input type="checkbox" checked={rule.actions.includes(key)} onChange={e => change(index,{
              actions:e.target.checked ? [...rule.actions,key] : rule.actions.filter(k => k !== key),
            })}/>{label}
          </label>)}
        </div>
      </div>)}
      <small>Each grant covers one user and one instance. Replies are private. Stop and restart affect connected players. Backups and updates require a stopped server. Updates require a supported Steam installation.</small>
    </fieldset>
    <div className="nodegsc-buttons">
      {confirm ? <>
        <p>{confirm === 'reset' ? 'Disconnect the bot and remove its local token and all grants? The Discord command will remain registered.' :
          'Connect this bot and register /nodegsc or upgrade the matching legacy command? Each selected user will be able to run their allowed actions.'}</p>
        <button disabled={busy} onClick={() => setConfirm('')}>Cancel</button>
        <button className={confirm === 'reset' ? 'stop' : 'primary'} disabled={busy} onClick={() => apply(confirm)}>
          {confirm === 'reset' ? 'Remove settings' : 'Connect bot'}</button>
      </> : <>
        <button className="bare" disabled={busy} onClick={() => setConfirm('reset')}><Trash2/>Reset commands</button>
        <button className="primary" disabled={busy || locked || (!edited && !draft.enabled)}
          onClick={() => draft.enabled ? setConfirm('save') : apply('save')}><Save/>{draft.enabled ? 'Save and connect' : 'Save commands'}</button>
      </>}
    </div>
  </section>;
}
