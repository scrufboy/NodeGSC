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
  const tested = (game?.id==='dmc' && p.code==='DMC' && p.appId===90) ||
    (game?.id==='gmod' && p.code==='GMOD' && p.appId===4020) ||
    (game?.id === 'valheim-crossplay' && p.code.toLowerCase() === 'valheimcrossplay' && p.appId === 896660) ||
    (game?.id === 'valheim' && p.code.toLowerCase() === 'valheim' &&
    p.appId === 896660 && p.steamAnonymous !== false) ||
    (game?.id === 'unturned' && p.code === 'UNT' && p.source === 'builtin' && p.appId === 1110390);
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
    if (!tested) gaps.push('Live server test');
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
  const mapped = rows.length - (counts.get('metadata') || 0);
  const count = (n, label) => n + ' ' + label + (n === 1 ? '' : 's');
  return <div className="coverage">
    <div className="coverage-heading">
      <b>{count(adapters.size,'distinct adapter')} · {count(titles.size,'mapped game')}</b>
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

function ProfileDetails({row, data, peers, open, original, viewBundled}) {
  const {p, game, stage, gaps} = row;
  const audit = auditProfile(p, data, peers);
  const info = (a,b) => <div className="pair"><span>{a}</span><strong>{b ?? 'Unknown'}</strong></div>;
  return <div className="side">
    <h2>{p.name}</h2>
    <small>{p.code} · <span data-stage={stage}>{status[stage].label}</span></small>
    {stage === 'tested' && game.id === 'dmc' &&
      <p>Deathmatch Classic loaded dmc_dm2 on loopback and exited cleanly from its own Windows console. Player queries and multiplayer joins remain unverified.</p>}
    {stage === 'tested' && game.id === 'gmod' &&
      <p>Garry's Mod passed Windows startup, private console status, clean shutdown, full restore and relaunch. UDP queries and multiplayer joins remain unverified.</p>}
    {stage === 'tested' && game.id === 'unturned' &&
      <p>PEI loaded on Windows. The local player query, clean Shutdown, backup and restore passed. LAN multiplayer joins remain untested.</p>}
    {stage === 'tested' && game.id === 'valheim-crossplay' &&
      <p>PlayFab registered an unlisted lobby on Windows. Wait for Join details to get the active code. Client joins remain untested.</p>}
    {stage === 'tested' && game.id === 'valheim' &&
      <p>The Steam adapter passed start, stop, save, restore and relaunch tests on the development PC. Multiplayer remains untested.</p>}
    {game?.shutdown==='operator' && <p>Operator required. Start here, then save and exit in the server window. Automated restarts are disabled.</p>}
    {stage === 'experimental' &&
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
      <button className="primary" onClick={() => open({type:'create', preset:game})}><Plus/>Configure server</button>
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
  const [query,setQuery] = useState(''), [view,setView] = useState('local'), [shown,show] = useState(null);
  const [stage,setStage] = useState(''), [gap,setGap] = useState(''), [limit,setLimit] = useState(28);
  const groups = useMemo(() => {
    const games = new Map(data.games.filter(g => g.id !== 'practice').map(g => [g.id,g]));
    const local = catalog.local.map(p => coverage(p,games));
    const bundled = (catalog.bundled || []).map(p => coverage(p,games));
    return {
      local, bundled,
      plugin: local.filter(row => row.p.source === 'plugin'),
      adapters: bundled.filter(row => row.game),
      more: catalog.more.map(p => coverage(p,games))
    };
  }, [catalog, data.games]);
  const rows = groups[view];
  const search = query.trim().toLowerCase();
  const tokens = search.split(/\s+/);
  const matches = rows.filter(row => {
    const {p,game,gaps} = row;
    if (stage && row.stage !== stage || gap && !gaps.includes(gap)) return false;
    const text = [p.name,p.appId,p.code,p.executableHint,p.migration,p.source,game?.name,
      status[row.stage].label,...gaps].join(' ').toLowerCase();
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
        <div className="row">{[['local','Catalogue'],['bundled','Bundled'],['plugin','Installed'],['adapters','Mapped'],['more','Discover']].map(([key,label]) =>
          <button key={key} className={'compact ' + (view === key ? 'on' : 'bare')} aria-pressed={view === key}
            onClick={() => tab(key)}>{label} · {groups[key].length}</button>)}</div>
        <label className="search"><Search/><input type="search" value={query}
          onChange={e => {setQuery(e.target.value); setLimit(28); show(null);}}
          placeholder="Game, code or Steam ID"/></label>
      </div>
      <CoverageBar rows={rows} stage={stage} gap={gap} filter={filter}/>
      <div className="library">
        <div className="items" key={[view,stage,gap,query].join('|')}>
          <table><thead><tr><th>Game</th><th>Source</th><th>Steam ID</th><th>Support</th></tr></thead>
            <tbody>{visible.map(({p,stage}) => <tr key={p.id} className={current?.p.id === p.id ? 'current' : ''} onClick={() => show(p.id)}>
              <td><button className="name" title={p.name}>{p.name}</button><small>{p.code}</small></td>
              <td>{source[p.source]}</td><td>{p.appId || '—'}</td>
              <td data-stage={stage}>{status[stage].label}</td>
            </tr>)}</tbody>
          </table>
          {matches.length > limit && <button className="more" onClick={() => setLimit(limit + 40)}>Show more · {matches.length-limit} remaining</button>}
          {!matches.length && <div className="pad">
            <p>No profiles match these filters.</p>
            <button className="compact" onClick={() => tab(view)}>Reset filters</button>
          </div>}
        </div>
        {current && <ProfileDetails key={current.p.id} row={current} data={data} peers={peers} open={open}
          original={original} viewBundled={viewBundled}/>}
      </div>
      <div className="strip">
        <small aria-live="polite">{matches.length} matching profiles</small>
        <small>{catalog.builtInCount} built-in and bundled entries · {catalog.installedCount} installed plugins</small>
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
