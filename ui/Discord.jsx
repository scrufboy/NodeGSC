import React, {useEffect, useState} from 'react';
import {Bell, Eye, LockKeyhole, Radio, RotateCw, Save, Server, Trash2} from 'lucide-react';
import './discord.css';

const api = window.tower;
const delivery = {
  sent:'Delivery confirmed', rejected:'Webhook rejected. Check channel access and replace the webhook.',
  limited:'Rate limited. New alerts will resume after the cooldown.',
  failed:'Delivery unconfirmed. Check the connection and destination.',
};
const inherit = {mode:'inherit',alias:''};
const maskPreview = text => /[\\/@<>\n]|\d{5}|[\w-]{30}/.test(text) ? 'Review public text' : text;

function Destination({label, value, change, clearable}) {
  return <div className="dsc-destination">
    <label>{label}
      <input type="password" autoComplete="new-password" spellCheck={false} maxLength={220}
        placeholder={value.clear ? 'Will be removed on save' : value.configured ? 'Stored securely · paste to replace' : 'Paste a Discord webhook URL'}
        value={value.webhook || ''} onChange={e => change({webhook:e.target.value,clear:false})}/>
    </label>
    {value.configured && clearable && <button type="button" className="compact"
      onClick={() => change({webhook:'',clear:!value.clear})}>{value.clear ? 'Undo removal' : 'Remove'}</button>}
  </div>;
}

function Checklist({choices,selected,onChange}) {
  return <div className="dsc-choices">
    {Object.entries(choices).map(([key,label]) =>
      <label key={key} className="row"><input type="checkbox" checked={selected.includes(key)}
        onChange={e => onChange(e.target.checked ? [...selected,key] : selected.filter(k => k !== key))}/>{label}</label>)}
  </div>;
}

export function Discord({data}) {
  const [form,setForm] = useState(null), [saved,setSaved] = useState(null);
  const [busy,setBusy] = useState(false), [error,setError] = useState(''), [note,setNote] = useState('');
  const [selected,select] = useState(''), [action,previewAction] = useState('ready'), [outcome,previewOutcome] = useState('ok');
  const [resetting,reset] = useState(false);
  const servers = data.servers.filter(s => s.game !== 'practice');
  const server = servers.find(s => s.id === selected) || servers[0];
  const route = form?.routes[server?.id] || inherit;
  const dirty = saved !== form;
  function accept(next) {
    setSaved(next);
    setForm(next);
    reset(false);
    setError('');
    setNote('');
  }
  useEffect(() => {
    let active = true;
    api.discord().then(next => { if (active) accept(next); })
      .catch(() => { if (active) setError('Could not read Discord preferences.'); });
    return () => { active = false; };
  }, []);
  function edit(patch) {
    setForm(old => ({...old,...patch}));
    reset(false);
    setError('');
    setNote('');
  }
  function editRoute(patch) {
    edit({routes:{...form.routes,[server.id]:{...route,...patch}}});
  }
  async function submit(mode) {
    setBusy(true);
    setError('');
    try {
      if (mode === 'refresh') accept(await api.discord());
      else {
        const body = mode === 'reset' ? {reset:true,revision:form.revision} : form;
        accept(await api.saveDiscord(body));
        setNote(mode === 'reset' ? 'Alert settings removed.' : 'Saved. No test message was sent.');
      }
    } catch (err) {
      // Only the main process's fixed validation text is exposed through IPC.
      setError(mode === 'refresh' ? 'Could not read Discord preferences.' : err.message || 'Could not save Discord preferences.');
    } finally { setBusy(false); }
  }
  if (!form) return <section className="card pad">
    {error ? <><p role="alert">{error}</p><button disabled={busy} onClick={() => submit('refresh')}>Retry</button></> :
      <p role="status">Reading Discord preferences…</p>}
  </section>;

  const {labels,outcomes,last} = form;
  const publicName = route.alias || ('Server' + (server?.slot ? ' ' + server.slot : server ? '' : ' 1'));
  const game = server ? form.games[server.game] || 'Dedicated server' : 'Valheim';
  const fields = {server:publicName,event:labels[action],game,result:outcomes[outcome]};
  const preview = form.titles[action].replace(/\{(server|game|event|result)\}/g, (_,k) => fields[k]);
  const unavailable = form.locked || !form.encryption;
  const status = unavailable ? 'Unavailable' : !saved.enabled ? 'Off' : !data.live ? 'Paused in practice mode' : 'On';
  const target = route.mode === 'custom' ? route : form;
  const routed = route.mode !== 'mute' && !target.clear && (target.webhook || target.configured);
  const eligible = form.enabled && form.events.includes(action) && form.results.includes(outcome) && routed;
  return <section className="dsc" aria-label="Discord alerts">
    <div className="card">
      <div className="strip">
        <b><Bell/>Outgoing alerts <small>{status}</small></b>
        <div className="row">
          <button type="button" className="compact" disabled={busy} onClick={() => dirty ? accept(saved) : submit('refresh')}>
            <RotateCw/>{dirty ? 'Discard edits' : 'Refresh status'}</button>
          <button type="button" className="primary" disabled={!dirty || busy || unavailable} onClick={() => submit('save')}>
            <Save/>Save alerts</button>
        </div>
      </div>
      <div className="dsc-status" aria-live="polite">
        <small>{last ? labels[last.action] + ' · ' + new Date(last.time).toLocaleString() + ' · ' + delivery[last.status] :
          'No delivery recorded since startup or the last settings change.'}</small>
        {dirty && <small>Unsaved changes</small>}
        {note && <small className="ok">{note}</small>}
      </div>
      {error && <div className="error" role="alert">{error}</div>}
      {unavailable && <p className="warning">{form.locked ?
        'Saved preferences could not be opened. Check your operating-system account or reset alerts below.' :
        'Enable secure operating-system storage before configuring alerts.'}</p>}
    </div>

    <fieldset disabled={unavailable || busy} className="dsc-grid">
      <div className="dsc-stack">
        <div className="card">
          <div className="strip"><b><LockKeyhole/>Destinations</b>
            <label className="row"><input type="checkbox" checked={form.enabled} onChange={e => edit({enabled:e.target.checked})}/>Enable alerts</label>
          </div>
          <div className="dsc-stack pad">
            <p>Use a channel webhook. No bot login is required. URLs are encrypted on this computer.</p>
            <Destination label="Default webhook" value={form} change={edit} clearable/>
            <small>A blank default leaves servers without a custom destination silent. Stored URLs stay unchanged unless replaced or removed.</small>
            {server ? <>
              <label><span className="row"><Server/>Server routing</span>
                <select value={server.id} onChange={e => select(e.target.value)}>
                  {servers.map(s => <option key={s.id} value={s.id}>{s.name}{s.archived ? ' · Archived' : ''}</option>)}
                </select>
              </label>
              <div className="dsc-fields">
                <label>Destination<select value={route.mode} onChange={e => editRoute({mode:e.target.value,webhook:''})}>
                  <option value="inherit">Use default</option><option value="custom">Custom webhook</option><option value="mute">Mute</option>
                </select></label>
                <label>Public label<input value={route.alias} maxLength={40} placeholder={'Server ' + server.slot}
                  onChange={e => editRoute({alias:e.target.value})}/></label>
              </div>
              {route.mode === 'custom' ? <Destination key={server.id} label="Server webhook" value={route} change={editRoute}/> :
                route.configured && <small>Saving this route removes its custom webhook.</small>}
              <small>Only the public label or slot number appears in alerts. Keep private details out of labels and titles.</small>
            </> : <small>Add a dedicated server to choose a custom destination. Practice events stay local.</small>}
          </div>
        </div>
        <div className="card">
          <div className="strip"><b><Radio/>Events</b>
            <div className="row">
              <button className="bare compact" onClick={() => edit({events:Object.keys(labels)})}>Select all</button>
              <button className="bare compact" onClick={() => edit({events:[]})}>Clear</button>
            </div>
          </div>
          <div className="dsc-stack pad">
            <Checklist choices={labels} selected={form.events} onChange={events => edit({events})}/>
            <b>Outcomes</b>
            <Checklist choices={outcomes} selected={form.results} onChange={results => edit({results})}/>
          </div>
        </div>
      </div>
      <div className="dsc-stack">
        <div className="card">
          <div className="strip"><b><Eye/>Local preview</b><small>Nothing is sent</small></div>
          <div className="dsc-stack pad">
            <div className="dsc-fields">
              <label>Event<select value={action} onChange={e => previewAction(e.target.value)}>
                {Object.entries(labels).map(([k,v]) => <option key={k} value={k}>{v}</option>)}
              </select></label>
              <label>Outcome<select value={outcome} onChange={e => previewOutcome(e.target.value)}>
                {Object.entries(outcomes).map(([k,v]) => <option key={k} value={k}>{v}</option>)}
              </select></label>
            </div>
            <div className="dsc-example" data-outcome={outcome}>
              <b>{maskPreview(form.sender)}</b>
              <strong>{maskPreview(preview)}</strong>
              <p>{[maskPreview(publicName),game,labels[action],outcomes[outcome]].join(' · ')}</p>
              <small>{maskPreview(form.brand)}</small>
            </div>
            <small>{!server || !data.live ? 'Preview only. Practice servers do not send alerts.' :
              eligible ? 'The selected event matches these filters.' : 'This event is muted by the current filters or destination.'}</small>
          </div>
        </div>
        <div className="card">
          <div className="strip"><b>Appearance</b></div>
          <div className="dsc-stack pad">
            <div className="row">
              <button className="compact" onClick={() => edit(form.presets.standard)}>Compact</button>
              <button className="compact" onClick={() => edit(form.presets.detailed)}>Server activity</button>
            </div>
            <small>Presets replace the sender, footer and all event titles.</small>
            <label>Sender<input value={form.sender} maxLength={32} onChange={e => edit({sender:e.target.value})}/></label>
            <label>Footer<input value={form.brand} maxLength={48} onChange={e => edit({brand:e.target.value})}/></label>
            <label>{labels[action]} title<input value={form.titles[action]} maxLength={86}
              onChange={e => edit({titles:{...form.titles,[action]:e.target.value}})}/></label>
            <small>Pick an event in the preview to edit its title. Use plain text and the fields {'{server}, {game}, {event}, {result}'}.</small>
          </div>
        </div>
      </div>
    </fieldset>
    <div className="dsc-reset">
      {resetting ? <>
        <p>Remove all saved alert webhooks, routes and custom titles?</p>
        <button className="compact" onClick={() => reset(false)} disabled={busy}>Cancel</button>
        <button className="compact stop" onClick={() => submit('reset')} disabled={busy}>Remove settings</button>
      </> : <button className="bare" disabled={busy} onClick={() => reset(true)}><Trash2/>Reset outgoing alerts</button>}
    </div>
  </section>;
}
