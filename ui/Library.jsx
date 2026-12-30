import {auditProfile} from '../engine/profile-audit.js';
import React, {useMemo, useState} from 'react';
import {Search, ShieldCheck, Plus, CircleCheck, FlaskConical, FileText} from 'lucide-react';
import './library-coverage.css';

const source = {plugin:'Installed', builtin:'Built-in', bundled:'Bundled', community:'Directory'};
const status = {
  tested: {label:'Tested locally', icon:CircleCheck},
  experimental: {label:'Experimental', icon:FlaskConical},
  metadata: {label:'Metadata only', icon:FileText},
};

// A profile is an edition or plugin. Several profiles may use one adapter,
// while unrelated games can share a Steam depot. Neither is a title count.
function coverage(profile, games) {
  const p = profile;
  const runtime = games.get(p.adapter);
  const game = runtime && runtime.appId === p.appId ? runtime : null;
  const tested = game?.trial?.result === 'tested';
  const stage = !game ? 'metadata' : tested ? 'tested' : 'experimental';
  const gaps = [];
  if (!game) {
    if (!p.appId) gaps.push('Non-Steam or missing ID');
    else if (p.steamAnonymous === false) gaps.push('Steam login required');
    else if (p.steamAnonymous !== true) gaps.push('Steam access unknown');
    if (p.steamOptions) gaps.push('Steam install options');
    if (p.code.toLowerCase() === 'valheimcrossplay') gaps.push('Crossplay');
    if (/\.jar$/i.test(p.executableHint)) gaps.push('Java runtime');
    if (p.patchCount) gaps.push('Mod or patch support');
    if (p.hooks?.includes('Settings') || p.customSettings?.length) gaps.push('Custom settings');
    if (p.hooks?.includes('Launch')) gaps.push('Custom launch');
    if (p.hooks?.includes('Shutdown')) gaps.push('Custom shutdown');
    if (p.warnings?.length) gaps.push('Profile identity');
    gaps.push('Game adapter');
  } else {
    if (!tested) gaps.push(game.trial?.result === 'failed' ? 'Launch failed' :
      game.trial?.result === 'partial' ? 'Partial test' : 'Live server test');
    if(game.shutdown==='operator')gaps.push('Operator required');
    if(game.externalSaves)gaps.push('External saves');
    if (['manual','unsupported'].includes(game.shutdown)) gaps.push('Graceful shutdown');
  }
  return {p, game, stage, gaps};
}

function CoverageBar({rows, stage, gap, filter}) {
  const adapters = new Set(), titles = new Set(), counts = new Map(), gaps = new Map();
  for (const row of rows) {
    if (row.game) {
      adapters.add(row.game.id);
      titles.add(row.game.name.trim().toLowerCase());
    }
    counts.set(row.stage, (counts.get(row.stage) || 0) + 1);
    if (!stage || stage === row.stage) {
      for (const label of row.gaps) gaps.set(label, (gaps.get(label) || 0) + 1);
    }
  }
  const testedAdapters = new Set(rows.filter(r=>r.stage==='tested').map(r=>r.game.id));
  const mapped = rows.length - (counts.get('metadata') || 0);
  const count = (n, label) => n + ' ' + label + (n === 1 ? '' : 's');
  return <div className="coverage">
    <div className="coverage-heading">
      <b>{count(adapters.size,'distinct adapter')} · {count(titles.size,'mapped game')} · {count(testedAdapters.size,'tested adapter')}</b>
      <small>{mapped} of {rows.length} profiles mapped</small>
    </div>
    <div className="coverage-filters" role="group" aria-label="Profile status">
      <button className={'compact ' + (!stage ? 'on' : 'bare')} aria-pressed={!stage}
        onClick={() => filter('', '')}>All · {rows.length}</button>
      {Object.entries(status).map(([key, {label, icon:Icon}]) =>
        <button key={key} className={'compact ' + (stage === key ? 'on' : 'bare')}
          data-stage={key} aria-pressed={stage === key} disabled={!counts.get(key)}
          onClick={() => filter(stage === key ? '' : key, '')}>
          <Icon aria-hidden="true"/>{label} · {counts.get(key) || 0}
        </button>)}
      <select aria-label="Capability to review" value={gap} onChange={e => filter(stage, e.target.value)}>
        <option value="">All capabilities</option>
        {[...gaps].sort(([a],[b]) => a.localeCompare(b)).map(([name,n]) =>
          <option key={name} value={name}>{name} · {n}</option>)}
      </select>
    </div>
  </div>;
}

function SteamBuilds({profile, enabled}) {
  const [result, show] = useState({});
  async function load() {
    show({busy:true});
    try {
      const branches = await window.tower.act({action:'catalogBranches', code:profile.code, appId:profile.appId});
      show({branches});
    } catch (e) { show({error:e.message}); }
  }
  return <section className="checks">
    <b>Steam builds</b>
    {enabled ? <button className="compact" disabled={result.busy} onClick={load}>
      {result.busy ? 'Checking Steam…' : result.branches ? 'Refresh branches' : 'Check public branches'}
    </button> : <p>Choose SteamCMD in Preferences to check public builds.</p>}
    {result.error && <p role="alert">{result.error}</p>}
    {result.branches && <div aria-live="polite">
      <small>Public builds for app {profile.appId}. Access to a build does not establish server compatibility.</small>
      {result.branches.map(b=><div className="pair" key={b.name}><span>{b.name}</span><strong>{b.buildId}</strong></div>)}
    </div>}
  </section>;
}

const pluginStatus = {mapped:'Mapped', attended:'Experimental · attended', preview:'Preview only'};
function pluginRow(p, games) {
  // A reviewed link comes from the bundled conversion, never from matching
  // a title, a Steam ID, a similar installed plugin or a variant code.
  const linked = p.source === 'port' ? games.get(p.adapter || p.id) : null;
  const attended = linked?.pluginCode === p.code && linked.id === 'port-' + p.code &&
    linked.id === p.id && linked.shutdown === 'operator';
  const game = linked && (attended || (p.adapter && !linked.pluginCode)) &&
    (linked.appId ?? null) === (p.appId ?? null) ? linked : null;
  const gaps = [];
  if (p.issues?.length) gaps.push('Needs review');
  if (p.launchEvidence && game) gaps.push('Plugin tested locally');
  if (p.variants?.length) gaps.push('Bundled editions');
  if (p.steamLookup) gaps.push('Steam builds');
  if (p.configs?.length) gaps.push('Configuration files');
  if (p.preview?.length) gaps.push('Argument preview');
  return {p, game, stage:game ? attended ? 'attended' : 'mapped' : 'preview', gaps};
}

function PluginFilters({rows, stage, gap, filter}) {
  const options = new Map();
  for (const row of rows) {
    if (stage && stage !== row.stage) continue;
    for (const label of row.gaps) options.set(label, (options.get(label) || 0) + 1);
  }
  return <div className="coverage">
    <div className="coverage-heading"><b>Game plugins</b><small>Mapped plugins open a reviewed built-in server.</small></div>
    <div className="coverage-filters" role="group" aria-label="Plugin availability">
      {Object.entries({'':'All',...pluginStatus}).map(([key,label]) => {
        const count = key ? rows.filter(row => row.stage === key).length : rows.length;
        return <button key={key} className={'compact ' + (stage === key ? 'on' : 'bare')}
          aria-pressed={stage === key} disabled={!count} onClick={() => filter(stage === key ? '' : key, '')}>
          {label} · {count}</button>;
      })}
      <select aria-label="Plugin details" value={gap} onChange={e => filter(stage, e.target.value)}>
        <option value="">All plugin details</option>
        {[...options].sort(([a],[b]) => a.localeCompare(b)).map(([name,n]) =>
          <option key={name} value={name}>{name} · {n}</option>)}
      </select>
    </div>
  </div>;
}

function PluginDetails({row, data, bundled, open, viewBundled}) {
  const {p, game, stage} = row;
  const [check, setCheck] = useState(null);
  const editions = bundled.filter(other => p.variants?.includes(other.p.code));
  async function inspect() {
    setCheck({busy:true});
    try {
      const result = await window.tower.checkPlugin(p.code);
      setCheck(result || null);
    } catch { setCheck({ready:false, detail:'Could not inspect this folder. Check access and try again.'}); }
  }
  const info = (label, value) => <div className="pair"><span>{label}</span><strong>{value ?? 'Unknown'}</strong></div>;
  return <div className="side plugin-details">
    <h2>{p.name}</h2>
    <small>{p.code} · <span data-stage={stage}>{pluginStatus[stage]}</span></small>
    <small>{[p.version && 'v' + p.version, p.author].filter(Boolean).join(' · ')}</small>
    {p.migration && <p>{p.migration}</p>}
    {game && p.launchEvidence && <section className="checks plugin-trial">
      <b className="plugin-ok">Plugin tested locally</b>
      <p>{p.launchEvidence}</p>
      <small>Windows start and shutdown only. Multiplayer joins are unverified.</small>
    </section>}
    {game ? <>
      <button className="primary" onClick={() => open({type:'create', preset:game})}><Plus/>Configure server</button>
      {stage === 'attended' ? <div className="warning">
        <strong>Unverified on a live server.</strong> Prepare a trusted server installation and isolate it from the network.
        Back up external saves separately. Stay present to save and shut down manually in the game window.
      </div> : <small>Uses the built-in settings for {game.name}.</small>}
    </> : <p>Review the files and arguments here. This plugin has no direct launch action.</p>}
    <button disabled={!!check?.busy} onClick={inspect}><ShieldCheck/>{check?.busy ? 'Verifying…' : 'Verify files'}</button>
    <div role="status" aria-live="polite">
      {check && !check.busy && <p className={check.ready ? 'plugin-ok' : 'warning'}>
        <strong>{check.ready ? 'File check passed' : 'File check incomplete'}</strong> {check.detail}</p>}
    </div>
    {p.issues?.length > 0 && <section className="checks"><b>Needs review</b>
      <ul>{p.issues.map((issue,i) => <li key={i}>{issue}</li>)}</ul></section>}
    {editions.length > 0 && <section className="checks"><b>Bundled editions</b>
      {editions.map(({p:edition}) => <button key={edition.id} className="compact"
        onClick={() => viewBundled(edition)}>{edition.name} · {edition.code}</button>)}
    </section>}
    {stage === 'mapped' && !p.launchEvidence && <section className="checks plugin-trial">
      <b>Built-in Windows trial</b>
      <p>{game.trial?.note || 'No Windows trial recorded for this built-in server.'}</p>
      <small>The trial covers {game.name} only. The plugin needs its own live check.</small>
    </section>}
    <section className="checks">
      <b>Plugin defaults</b>
      {info('Install',p.install)}
      {info('Steam app',p.appId)}
      {info('Port',p.defaultPort)}
      {info('Query port',p.queryPort)}
      {info('Player slots',p.defaultSlots)}
      {info('Stop',p.stop)}
    </section>
    {p.steamLookup && <SteamBuilds key={p.id} profile={p} enabled={data.steam}/>}
    {p.configs?.length > 0 && <section className="checks"><b>Configuration files</b>
      <ul>{p.configs.map((file,i) => <li key={i}><code>{file}</code></li>)}</ul>
    </section>}
    <section className="checks"><b>Launch preview</b>
      {p.executableHint && <p className="filepath">{p.executableHint}</p>}
      {p.preview?.length > 0 ? <>
        <small>Sample arguments in launch order</small>
        <ol>{p.preview.map((arg,i) => <li key={i}><code>{arg}</code></li>)}</ol>
      </> : <p>No arguments to preview.</p>}
    </section>
  </div>;
}

function ProfileDetails({row, data, peers, open, original, viewBundled}) {
  const {p, game, stage, gaps} = row;
  const audit = auditProfile(p, data, peers);
  const info = (a,b) => <div className="pair"><span>{a}</span><strong>{b ?? 'Unknown'}</strong></div>;
  return <div className="side">
    <h2>{p.name}</h2>
    <small>{p.code} · <span data-stage={stage}>{status[stage].label}</span></small>
    {game && <button className="primary" onClick={() => open({type:'create', preset:game})}><Plus/>Configure server</button>}
    {game?.trial && <p className={game.trial.result === 'failed' ? 'warning' : undefined}>
      <strong>{stage === 'tested' ? 'Windows trial' : game.trial.result === 'failed' ? 'Launch failed' : 'Partial test'}</strong> · {game.trial.note}</p>}
    {game?.shutdown==='operator' && <p>Operator required. Start here, then save and exit in the server window. Automated restarts are disabled.</p>}
    {stage === 'experimental' && !game.trial &&
      <p>This adapter still needs a live server test. Use an isolated world.</p>}
    {stage === 'metadata' &&
      <p>This profile has no matching server adapter. {audit.nextStep}</p>}
    {original && <section className="checks">
      <p>The bundled profile for {original.name} has its own settings and compatibility checks.</p>
      <button className="compact" onClick={() => viewBundled(original)}>View bundled profile</button>
    </section>}
    {gaps.length > 0 && <div className="coverage-review">
      <b>Needs review</b>
      {gaps.map(label => <span key={label}>{label}</span>)}
    </div>}
    {game && <>
      <p>{game.description}</p>
      {(!data.live || gaps.includes('Graceful shutdown')) && <p>{audit.nextStep}</p>}
    </>}
    {info('Source',source[p.source])}
    {info('Steam app',p.appId)}
    {p.steamLookup && <SteamBuilds key={p.code + '-' + p.appId} profile={p} enabled={data.steam}/>}
    {info('Default port',p.defaultPort)}
    {info('Query port',p.queryPort)}
    {info('Player slots',p.defaultSlots)}
    {info('Integration',game ? game.name : p.adapter ? 'Adapter unavailable' : p.migration)}
    {p.warnings?.includes('folder-name-mismatch') && <p className="warning">Versioned folder differs from the plugin name. Check this match before migration.</p>}
    {p.customSettings?.length > 0 && <details><summary>Plugin settings · {p.customSettings.length}</summary>
      {p.customSettings.map(x => <p key={x.name}>{x.name} · {x.type}</p>)}
      <small>Declaration names and types only. Values remain private.</small>
    </details>}
    {p.executableHint && <p className="filepath">{p.executableHint}</p>}
    {p.hooks?.length > 0 && <small>Custom hooks · {p.hooks.join(', ')}</small>}
    <div className="checks"><b>Compatibility</b>
      {audit.checks.map(({label,detail,level},i) => <p key={i}><strong className={level}>{label}</strong> {detail}</p>)}
    </div>
  </div>;
}

export function Library({catalog, data, open}) {
  const [query,setQuery] = useState(''), [view,setView] = useState(() => catalog.local.some(p => p.alsoBundled && !p.adapter) ? 'bundled' : 'local'), [shown,show] = useState(null);
  const [stage,setStage] = useState(''), [gap,setGap] = useState(''), [limit,setLimit] = useState(28);
  const groups = useMemo(() => {
    const games = new Map(data.games.filter(g => g.id !== 'practice').map(g => [g.id,g]));
    const local = catalog.local.map(p => coverage(p,games));
    const bundled = (catalog.bundled || []).map(p => coverage(p,games));
    return {
      local, bundled, ports: (catalog.ports || []).map(p => pluginRow(p,games)),
      plugin: local.filter(row => row.p.source === 'plugin'),
      adapters: bundled.filter(row => row.game),
      more: catalog.more.map(p => coverage(p,games))
    };
  }, [catalog, data.games]);
  const rows = groups[view];
  const isPort = view === 'ports';
  const search = query.trim().toLowerCase();
  const tokens = search.split(/\s+/);
  const matches = rows.filter(row => {
    const {p,game,gaps} = row;
    if (stage && row.stage !== stage || gap && !gaps.includes(gap)) return false;
    const extra = isPort ? [pluginStatus[row.stage],p.version,p.author,p.install,p.stop,p.launchEvidence,
      ...(p.configs || []),...(p.variants || []),...(p.issues || [])] : [status[row.stage].label];
    const text = [p.name,p.appId,p.code,p.executableHint,p.migration,p.source,game?.name,
      ...extra,...gaps].join(' ').toLowerCase();
    return tokens.every(t => text.includes(t));
  });
  // Short codes like CE can also occur in common review labels.
  if (search) matches.sort((a,b) => Number(b.p.code.toLowerCase() === search) - Number(a.p.code.toLowerCase() === search));
  function filter(nextStage, nextGap) {
    setStage(nextStage);
    setGap(nextGap);
    setLimit(28);
    show(null);
  }
  function tab(key) {
    setView(key);
    setQuery('');
    filter('','');
  }
  const visible = matches.slice(0,limit);
  const current = visible.find(row => row.p.id === shown) || visible[0];
  // A code overlap offers navigation only. Never copy a bundled adapter,
  // executable or default into the installed profile's Configure action.
  const codeKey = p => p.code.toLowerCase().replace(/[^a-z0-9]/g, '');
  const original = current?.p.source === 'plugin' && current.p.alsoBundled
    ? groups.bundled.find(row => codeKey(row.p) === codeKey(current.p))?.p : null;
  function viewBundled(p) {
    tab('bundled');
    setQuery(p.code);
    show(p.id);
  }
  const peers = view === 'bundled' || view === 'adapters' ? catalog.bundled : catalog.local;
  return <>
    <div className="card profile-library">
      <div className="strip librarybar">
        <div className="row">{[['local','Catalogue'],['ports','Game plugins'],['bundled','Bundled'],['plugin','Installed'],['adapters','Mapped'],['more','Discover']].map(([key,label]) =>
          <button key={key} className={'compact ' + (view === key ? 'on' : 'bare')} aria-pressed={view === key}
            onClick={() => tab(key)}>{label} · {groups[key].length}</button>)}</div>
        <label className="search"><Search/><input type="search" value={query}
          onChange={e => {setQuery(e.target.value); setLimit(28); show(null);}}
          placeholder="Game, code or Steam ID"/></label>
      </div>
      {isPort ? <PluginFilters rows={rows} stage={stage} gap={gap} filter={filter}/> :
        <CoverageBar rows={rows} stage={stage} gap={gap} filter={filter}/>}
      <div className="library">
        <div className="items" key={[view,stage,gap,query].join('|')}>
          <table><thead><tr><th>Game</th><th>{isPort ? 'Install' : 'Source'}</th><th>Steam ID</th><th>Support</th></tr></thead>
            <tbody>{visible.map(({p,stage}) => <tr key={p.id} className={current?.p.id === p.id ? 'current' : ''} onClick={() => show(p.id)}>
              <td><button className="name" title={p.name}>{p.name}</button><small>{p.code}</small></td>
              <td>{isPort ? p.install || '—' : source[p.source]}</td><td>{p.appId || '—'}</td>
              <td data-stage={stage}>{isPort ? pluginStatus[stage] : status[stage].label}</td>
            </tr>)}</tbody>
          </table>
          {matches.length > limit && <button className="more" onClick={() => setLimit(limit + 40)}>Show more · {matches.length-limit} remaining</button>}
          {!matches.length && <div className="pad">
            <p>No {isPort ? 'plugins' : 'profiles'} match these filters.</p>
            <button className="compact" onClick={() => tab(view)}>Reset filters</button>
          </div>}
        </div>
        {current && (isPort
          ? <PluginDetails key={current.p.id} row={current} data={data} bundled={groups.bundled} open={open} viewBundled={viewBundled}/>
          : <ProfileDetails key={current.p.id} row={current} data={data} peers={peers} open={open}
              original={original} viewBundled={viewBundled}/>)}
      </div>
      <div className="strip">
        <small aria-live="polite">{matches.length} matching {isPort ? 'plugins' : 'profiles'}</small>
        <small>{isPort ? groups.ports.length + ' game plugins' : catalog.builtInCount + ' built-in and bundled entries · ' + catalog.installedCount + ' installed plugins'}</small>
      </div>
    </div>
    {catalog.diagnostics?.length > 0 && <details className="card pad"><summary>Import diagnostics · {catalog.diagnostics.length} skipped</summary>
      {catalog.diagnostics.map((d,i) => <p key={i}>{d.code || 'Unknown plugin'} · {d.reason.replaceAll('-',' ')}</p>)}</details>}
  </>;
}
export function Legacy({rows}){
 const [slot,select]=useState('');
 const filtered=rows.filter(s=>!slot||s.slotId===slot);
 if(!rows.length)return null;
 return <section className="card"><div className="strip"><b><ShieldCheck/>WindowsGSM history · read-only</b>
 <select value={slot} onChange={e=>select(e.target.value)}><option value="">All slots</option>{[...new Set(rows.map(r=>r.slotId))].map(s=><option key={s} value={s}>Slot {s}</option>)}</select></div>
 {filtered.map(x=><div className="entry backup" key={x.name}><ShieldCheck/><div><strong>Slot {x.slotId} · {new Date(x.createdAt).toLocaleString()}</strong><small>{x.name}</small></div><span>{(x.size/1048576).toFixed(2)} MB</span></div>)}
 </section>
}
