'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { nextTime, schedulePlan } = require('./schedule');
const { normalizeBranch } = require('./branches');
const { createSupervisor } = require('./supervisor');
const { createDiscord } = require('./discord');
const { reservation } = require('./plugin-games');
const { hostProfiles:profiles, buildLaunch, queryPlayers, checkPorts } = require('./games');
const storage = require('./storage');
const {writeZip,listLegacy} = require('./zip');
const installer = require('./installer');
const games = [{id:'practice',name:'Practice server',defaultPort:27015,defaultSlots:10,shutdown:'stdin',
  description:'A working local process with a small test world. No ports, Steam downloads or game files.'},...profiles];
const profile = s => games.find(p => p.id === s.game);
const practice = s => s.game === 'practice';
const occupied = s => reservation(profile(s)||{},s.port);
const steamManaged = s => !practice(s)&&!!profile(s)?.appId&&!profile(s).manual;
const nowISO = () => new Date().toISOString();
const required = (condition, message) => { if (!condition) throw Object.assign(new Error(message),{expose:true}); };
const networkBlocked = s => s.game==='risingworld' && s.allowRisingWorldNetwork!==true;
const networkNotice = 'Rising World opens UDP sockets on all interfaces. Select Edit to allow external networking for this server.';
function hosting(game, input, previous, slots) {
  required(input.allowRisingWorldNetwork===undefined||game==='risingworld','This network permission is only for Rising World.');
  if (game !== 'zomboid') {
    required(input.zomboidMode === undefined,'Hosting mode is only available for Project Zomboid.');
    if (game==='risingworld') {
      const allow=input.allowRisingWorldNetwork;
      required(allow===undefined||typeof allow==='boolean','Invalid Rising World network permission.');
      return {allowRisingWorldNetwork:allow===undefined?previous?.allowRisingWorldNetwork===true:allow};
    }
    return {};
  }
  const { mode } = require('./zomboid');
  let selected;
  try {
    const old = mode(previous?.zomboidMode);
    selected = input.zomboidMode === undefined ? old : mode(input.zomboidMode);
    required(!previous || old === selected,'Use a new instance to change Project Zomboid hosting mode.');
  } catch (err) {
    if (err.expose) throw err;
    required(false,'Invalid Project Zomboid hosting mode.');
  }
  required(selected !== 'loopback' || slots === 1,'Local-only Project Zomboid requires one slot.');
  return {zomboidMode:selected};
}
function settings(input, previous) {
  const game = previous?.game ?? input.game;
  const name = String(input.name ?? '').trim(), world = previous?.world ?? String(input.world ?? '').trim();
  const port = Number(input.port), slots = Number(input.slots), schedule = String(input.schedule || '').trim();
  required(profile({game}),'Unknown game.');
  required(/^[\p{L}\p{N}][\p{L}\p{N} ._'-]{0,63}$/u.test(name),'Choose a short name starting with a letter or digit.');
  required(/^[a-z0-9][a-z0-9_-]{0,47}$/i.test(world) && !/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(world),'Choose a world name with 1 to 48 letters, numbers, underscores or hyphens.');
  required(Number.isInteger(port) && port>=1024 && port<=65534,'Choose a port from 1024 to 65534.');
  required(Number.isInteger(slots) && slots>=1 && slots<=254,'Choose 1 to 254 slots.');
  required(occupied({game,port}).every(n=>n>=1024&&n<=65535),profile({game}).pluginCode?'Choose a base port that keeps game and query ports from 1024 through 65535.':'The server needs more consecutive ports. Choose a lower base port.');
  required(game!=='valheim-crossplay'||slots<=10,'Valheim Crossplay supports up to 10 slots.');
  required(game!=='unturned' || slots<=24,'Unturned supports up to 24 slots.');
  const def = profile({game});
  required(!def.maxSlots||slots<=def.maxSlots,'Match slots to the game limit of '+def.maxSlots+'.');
  const operator=def.shutdown==='operator';
  if(operator)required(!schedule&&!input.autoStart&&!input.backupSchedule,'This server needs an operator to save and exit. Leave schedules and automatic startup off.');
  const backupOnStop = !def.externalSaves && input.backupOnStop !== false;
  required(!schedule || backupOnStop,'Scheduled restarts require a backup on stop.');
  let branch;
  try {branch=normalizeBranch(input.branch??previous?.branch??def.defaultBranch??'');}
  catch(e){required(false,e.message);}
  required(!branch||steamManaged({game}),'Select a Steam game to use branches.');
  if(def.defaultBranch)required(branch===normalizeBranch(def.defaultBranch),'The selected edition requires its matching Steam branch.');
  required(!previous||branch===(previous.branch||''),'Use a new instance for a different Steam branch.');
  const backupSchedule=String(input.backupSchedule||'').trim();
  const updateOnRestart=!!schedule && input.updateOnRestart===true;
  const deferIfPlayers=!!schedule && input.deferIfPlayers===true;
  required(!updateOnRestart||steamManaged({game}),'Only a Steam game can update on restart.');
  required(!updateOnRestart||def.storage!=='installation','Use a fresh installation for games that store saves alongside binaries.');
  return {game,name,world,port,slots,...hosting(game,input,previous,slots),schedule,backupOnStop,backupOnStart:!def.externalSaves&&(input.backupOnStart??previous?.backupOnStart)===true,autoStart:input.autoStart===true,next:nextTime(schedule),
    branch,backupSchedule,nextBackup:nextTime(backupSchedule),updateOnRestart,deferIfPlayers};
}
function message(err){
  if(err.expose) return err.message;
  if(/^(Check HLDS steam_appid\.txt\.|Check Source server\.cfg\.|Steam branch |SteamCMD did not |Configure a dedicated local SteamCMD |Keep SteamCMD outside |(?:TCP|UDP) port \d+|Match slots to|Set a distinct|Game files missing|Project Zomboid Build|Check the existing process|Choose a display|Requires Windows|Check the server INI|Linked or special file|Instance path must)/.test(err.message)) return err.message;
  if(/timed out|did not exit|still running/i.test(err.message)) return 'Graceful stop was not confirmed. No forced stop or backup was attempted.';
  if(/lock|switch/i.test(err.message)) return 'Unresolved process or file lock. Check the instance before continuing.';
  if(/modified|collision|unmarked|stock|conflict/i.test(err.message)) return 'Update blocked to protect local files. Verify the installation against its stock manifest.';
  if(/ZIP/i.test(err.message)) return 'Could not verify the ZIP. The original snapshot is preserved.';
  if(/snapshot|integrity|manifest|digest|checksum/i.test(err.message)) return 'Backup verification failed. Check the snapshot and its manifest.';
  return 'Operation failed. Check the console, available storage and file permissions.';
}
async function createManager({home,read,write,live=false,steam,chooseFolder,credentials,initial,verifySteam,discord=createDiscord({webhook:''}),paused=()=>false,enqueue=fn=>fn(),logger=console,timers=true}) {
  const parent = path.resolve(home,'instances');
  fs.mkdirSync(parent,{recursive:true});
  required(fs.realpathSync.native(parent)===parent,'Instance storage must be local and free of links.');
  initial = (await read()) ?? initial;
  const state = initial ?? {version:1,servers:[],events:[]};
  required(state.version === 1 && Array.isArray(state.servers) && state.servers.every(s=>/^[a-f0-9-]{36}$/.test(s.id)&&profile(s)),'Unrecognized instance store.');
  const announced=new Map();
  for (const [i,server] of state.servers.entries()) {
    server.slot??=i+1;
    if(server.game==='risingworld')server.allowRisingWorldNetwork=server.allowRisingWorldNetwork===true;
    Object.assign(server, hosting(server.game,server,null,server.slots));
  }
  const password=s=>credentials ? credentials(s.id) : process.env['LWC_PASSWORD_'+s.port];
  const root = s => path.join(parent,s.id);
  const get = id => {
    const server = state.servers.find(s=>s.id===id);
    required(server,'Server not found. Refresh and try again.');
    const dir=root(server);
    required(fs.existsSync(dir) && fs.realpathSync.native(dir)===dir,'Instance folder missing or redirected.');
    return server;
  };
  let writing=Promise.resolve(), closing=false, syncing=false, ticking=false, usage={};
  const jobs=new Map(), players=new Map(), pending=new Set();
  // Reserve each affected row until its operation, including persistence,
  // finishes. Closing other rows must never wait on unrelated Steam work.
  function reserve(keys,text){
    const {promise,resolve}=Promise.withResolvers();
    const job={text,done:promise,stopFailed:false,release(){
      for(const key of keys)jobs.delete(key);
      resolve();
    }};
    for(const key of keys)jobs.set(key,job);
    return job;
  }
  // Build each write from the last committed state, inside the queue. Never
  // expose a pending edit to a concurrent writer or a failure notification.
  function persist(server,{patch,entry,revision}){
    const operation=writing.then(async()=>{
      if(revision!==undefined && server.revision!==revision)return false;
      const data=structuredClone(state);
      const creating=entry?.action==='create' && entry.result==='ok';
      if(patch){
        if(creating || entry?.action==='edit'){
          const others=data.servers.filter(x=>x.id!==server.id);
          required(!others.some(x=>x.name.toLowerCase()===patch.name.toLowerCase()),'This name is already in use.');
          required(!others.some(x=>occupied(x).some(port=>occupied(patch).includes(port))),'The game port pair, query port or fixed port overlaps another instance.');
        }
        if(creating){
          required(data.servers.length<200,'Instance limit reached.');
          patch.slot=data.servers.length+1;
          data.servers.push({...server,...patch});
        }else Object.assign(data.servers.find(x=>x.id===server.id),patch);
      }
      if(entry)data.events=[entry,...data.events].slice(0,200);
      const made=[];
      try {
        if(creating){
          for(const folder of ['','game','data','backups']){
            const dir=path.join(root(server),folder);
            fs.mkdirSync(dir);
            made.push(dir);
          }
        }
        await write(data);
      }catch(err){
        // Only empty directories newly made for this failed creation qualify.
        for(const dir of made.reverse()){
          try{fs.rmdirSync(dir);}catch{logger.warn('Could not remove an incomplete instance directory.');}
        }
        throw err;
      }
      if(patch)Object.assign(server,patch);
      if(creating)state.servers.push(server);
      if(entry)state.events=data.events;
      return true;
    });
    writing=operation.catch(()=>{});
    return operation;
  }
  async function record(server, action, result, actor, note='',patch){
    const entry={at:nowISO(),id:server.id,name:patch?.name??server.name,action,result,actor,note};
    await persist(server,{entry,patch});
    if (live && !practice(server) && discord.enabled) {
      void discord.notify({id:server.id,name:server.name, action, result}).catch(()=>{});
    }
  }
  const supervisor=createSupervisor({onExit(id,event){
    announced.delete(id);
    players.delete(id);
    const s=state.servers.find(x=>x.id===id);
    if(s&&profile(s).shutdown==='operator'&&event.expected){
      const idle= !jobs.has(id);
      const backup=s.backupOnStop&&idle&&!status(s).blocked;
      const task=backup?run({action:'backup',id},'Monitor',true):Promise.resolve();
      void track(task.then(()=>record(s,'stop','ok','Monitor',backup?'Operator exit and backup confirmed.':'Operator exit confirmed. Check saved data.'),
        ()=>record(s,'stop','failed','Monitor','Exited, but backup failed. Check storage.'))).catch(()=>logger.error('Could not record operator exit.'));
    }
    if(s && !event.expected) {
      let note='Unexpected exit. Check the console before starting again.';
      if(s.game==='eco'&&event.code===1000) {
        note='Eco exited with code 1000. Strange Cloud sign-in may have been canceled. Check the server console and local log before trying again.';
      }
      if(s.game==='bw'&&event.unverifiedBlackwakeExit===true) {
        note='Blackwake did not confirm a clean exit. Check the private crash reports before restarting.';
      }
      void record(s,'exit','failed','Monitor',note).catch(()=>logger.error('Could not record exit.'));
    }
  }});
  function status(s){
    const running=supervisor.status(s.id,root(s));
    const blocked=!!(running.blocked || !fs.existsSync(root(s)) || fs.realpathSync.native(root(s))!==root(s) || fs.existsSync(path.join(root(s),'.lwc-switch')));
    const installed=practice(s)||(!blocked&&installer.ready(root(s)));
    // Losing SteamCMD must not strand local saves. Ownership and storage are
    // checked again at dispatch and by storage.offline before any file change.
    const offlineRecovery=!live && installed && !blocked && !running.running && !s.archived &&
      steamManaged(s) && !profile(s).externalSaves;
    let reason='';
    if (blocked) reason='Check the process lock or incomplete file operation.';
    else if (!practice(s)) {
      if(!live&&!(profile(s).manual&&chooseFolder)) reason='Native games are disabled in practice mode.';
      else if(!installed&&profile(s).manual) reason='Import a trusted Windows dedicated server folder before starting.';
      else if(!installed) reason='Install the game files first.';
      else if(networkBlocked(s)) reason=networkNotice;
      else if(['manual','unsupported'].includes(profile(s).shutdown)) reason='No verified graceful stop on this platform.';
      else if(profile(s).requiresPassword!==false&&!password(s)) reason='Set a private server password before starting.';
    }
    return {...running,installed,blocked,offlineRecovery,reason,task:jobs.get(s.id)?.text||null,responding:running.running&&(practice(s)||running.confirmed||(!['valheim-crossplay','zomboid'].includes(s.game)&&Number.isInteger(players.get(s.id)))),
      players:running.running?(practice(s)?0:players.get(s.id)??null):null,
      ...(running.running?usage[s.id]:{})};
  }
  function fleet(){
    return {servers:state.servers.map(s=>{
      const attempt=jobs.get(s.id)?.restartBackup || s.restartBackup;
      return {...s,...status(s),...(attempt?{restartBackup:{...attempt}}:{})};
    }),events:state.events.slice(0,50),games,
      live,steam:!!(live&&steam),discord:discord.enabled,platform:process.platform,zone:Intl.DateTimeFormat().resolvedOptions().timeZone,now:nowISO()};
  }
  const historyCache=new Map();
  async function detail(id){
    const s=get(id);
    let h=historyCache.get(id);
    // Share one scan between dashboards. A scan invalidated during a backup
    // cannot put a stale result back into the cache when it finishes.
    if(!h || Date.now()-h.at>=30000){
      h={at:Date.now(),scan:Promise.all([storage.listBackups(root(s),s.game),listLegacy(path.join(root(s),'backups'))])};
      if(!jobs.has(id))historyCache.set(id,h);
    }
    let backups,zips;
    try{[backups,zips]=await h.scan;}
    catch(error){if(historyCache.get(id)===h)historyCache.delete(id);throw error;}
    return {logs:supervisor.logs(id),backups,zips,events:state.events.filter(e=>e.id===id).slice(0,35)};
  }
  async function launch(s){
    const info=status(s);
    required(!info.reason,info.reason);
    required(!info.running,'Already running.');
    if(profile(s).externalSaves)required(!state.servers.some(other=>other.id!==s.id&&other.game===s.game&&
      (jobs.has(other.id)||status(other).running||status(other).blocked)),'Another instance may be using this external game profile.');
    let launch;
    if(practice(s)) {
      const data=path.join(root(s),'data');
      required(fs.realpathSync.native(data)===data,'Check the practice data directory.');
      launch={file:process.execPath,args:[path.join(__dirname,'practice.js')],cwd:data,
        env:process.versions.electron?{ELECTRON_RUN_AS_NODE:'1'}:{},lockRoot:root(s),stopLine:'quit',timeoutMs:15000};
    } else {

      if(['valheim','valheim-crossplay'].includes(s.game))await require('./loader').verifyStart(root(s));
      launch=await buildLaunch(root(s),s,password(s));
      await checkPorts(s);
    }
    required(!closing,'Manager is closing. Launch cancelled.');
    if(profile(s).family==='goldsrc')require('./source-games').prepareGoldSrc(launch.cwd,profile(s));
    const def=profile(s);
    if(def.pluginCode==='hldm')require('./plugin-games').prepareHalfLife(launch.cwd,def);
    if(def.nativeSourceConsole&&def.family==='source')require('./source-games').prepareSource(launch.cwd,def,s.name);
    const consoleGame={name:s.name,port:s.port,slots:s.slots,map:def.map};
    // Insurgency opens an all-interface TCP console even with a loopback IP.
    // Reserve that TCP port without listening. Gameplay uses UDP.
    const reserveTcp=s.game==='ins'?async()=>{
      const guard=await require('./ins-port').reserveInsTcp(s.port);
      if(closing){
        await guard.release();
        throw Error('Manager is closing.');
      }
      return guard;
    }:undefined;
    await supervisor.start(s.id,{...launch,reserveTcp,zomboid:s.game==='zomboid',goldsrc:def.family==='goldsrc',
      gmod:s.game==='gmod'?consoleGame:null,srcds:def.nativeSourceConsole?consoleGame:null,
      crossplay:s.game==='valheim-crossplay'?s.name:false});
    if(practice(s)) required(status(s).running,'The practice server exited unexpectedly.');
  }
  async function snapshot(s){
    required(!status(s).running && !status(s).blocked,'Confirm a clean stop first.');
    jobs.get(s.id).text='Backing up world';
    // Legacy ZIP names are precise only to the second. Reserve the next
    // wall-clock second without losing either snapshot on fast restarts.
    const last=Date.parse(s.latestZipTime || s.latest || '');
    if(Math.floor(last/1000)===Math.floor(Date.now()/1000))
      await new Promise(resolve=>setTimeout(resolve,1010-Date.now()%1000));
    required(!status(s).running && !status(s).blocked,'Server state changed before backup.');
    const snap=await storage.backup(root(s),s.game);
    jobs.get(s.id).text='Verifying ZIP';
    const archive=await writeZip(root(s),snap,s.slot);
    s.latest=snap.createdAt;
    s.latestZip=archive.name; s.latestZipTime=snap.createdAt;
    return snap;
  }
  function scheduleSafe(s,action,actor) {
    required(!s.archived,'Return the server to the active list first.');
    const info=status(s);
    required(!info.blocked,'Check the process or storage lock.');
    const recovery=info.offlineRecovery && (actor==='Desktop'||actor==='Owner') &&
      (action==='backup'||action==='restore');
    required(live||practice(s)||(profile(s).manual&&chooseFolder)||recovery,'Native operations are disabled in practice mode.');
    return info;
  }
  async function run(body,actor,shutdownStop=false){
    required(!closing || shutdownStop,'Manager is closing.');
    required(body && typeof body==='object' && !Array.isArray(body),'Invalid request.');
    const {action,id}=body;
    if(action==='preview') return {next:nextTime(body.schedule)};
    if(action==='branches'||action==='catalogBranches'){
      const lookup=action==='catalogBranches';
      const g=lookup?null:profile({game:body.game});
      required(live && steam && (lookup||(g&&steamManaged({game:g.id}))),'Choose a game and configure SteamCMD first.');
      required(!jobs.has('steam'),'SteamCMD is busy.');
      const query=reserve(['steam'],'Checking branches');
      try{
        if(lookup)return await installer.catalogBranches({code:body.code,appId:body.appId,steam,verifySteam});
        return await installer.listBranches({profile:g,steam,verifySteam});
      }
      catch(err){required(false,message(err));}finally{query.release();}
    }
    required(['create','edit','policy','archive','recover','start','stop','restart','backup','restore','distribute','install','importFolder','update','command'].includes(action),'Unknown action.');
    const s=action==='create'?{id:randomUUID(),revision:0}:get(id);
    // Launch requests, maintenance and remote actions cannot grant access.
    // A restart must be rejected before it can stop the existing process.
    if(body.allowRisingWorldNetwork!==undefined){
      required((action==='create'||action==='edit')&&(actor==='Owner'||actor==='Desktop'),
        'Change the Rising World network permission in desktop server settings.');
    }
    if(action==='start'||action==='restart')required(!networkBlocked(s),networkNotice);
    const source=action==='distribute'?get(body.source):null;
    required(!source || (source!==s && source.game===s.game && !practice(s)),'Choose a different installation of this game.');
    required(!source||(s.branch||'')===(source.branch||''),'Use a source on the same Steam branch.');
    if(action!=='create' && profile(s).shutdown==='operator'){
      required(!['restart','stop'].includes(action),'Save and exit in the game server window. The manager will keep monitoring until it closes.');
      if(action==='start')required(actor==='Desktop'||actor==='Owner','Start this game from the desktop with an operator present.');
      if(profile(s).externalSaves)required(!['backup','restore'].includes(action),'The game saves outside this installation. Use the game backup tools.');
    }
    if(action==='install'||action==='update')required(steamManaged(s),'This profile requires a prepared local folder.');
    if(action==='update'||action==='distribute')required(profile(s).storage!=='installation','Updates and stock sharing require a fresh instance for this game.');
    const scheduledUpdate=actor==='Schedule' && action==='restart' && s.updateOnRestart===true;
    if(scheduledUpdate)required(steamManaged(s)&&profile(s).storage!=='installation','Automatic updates are unavailable for this profile.');
    const keys=[s.id,...(source?[source.id]:[]),...((scheduledUpdate||['install','update'].includes(action))?['steam']:[])];
    required(!keys.some(key=>jobs.has(key)),'A job is already working on this instance or installer.');
    if(action!=='create' && body.revision!==undefined) required(body.revision===s.revision,'Settings changed. Refresh before continuing.');
    if(action!=='create' && action!=='recover') required(!s.archived,'This server is archived.');
    const job=reserve(keys,action);
    const mark=outcome=>{
      if(action==='restart')job.restartBackup={outcome,at:nowISO()};
    };
    const outcomePatch=()=>job.restartBackup?{restartBackup:job.restartBackup}:undefined;
    mark('checking');
    let note='', patch;
    try {
      if(action==='policy'){
        const v=settings({...s,schedule:body.schedule,backupSchedule:body.backupSchedule,
          updateOnRestart:body.updateOnRestart,deferIfPlayers:body.deferIfPlayers,backupOnStop:body.backupOnStop,backupOnStart:body.backupOnStart},s);
        patch={revision:s.revision+1};
        for(const k of ['schedule','next','backupSchedule','nextBackup','updateOnRestart','deferIfPlayers','backupOnStop','backupOnStart'])patch[k]=v[k];
        note='Maintenance settings saved.';
      }else if(action==='create'||action==='edit'){
        required(action!=='edit'||(!status(s).running && !status(s).blocked),'Stop the server before editing.');
        const values=settings(body,action==='edit'?s:null);
        patch={...values,revision:s.revision+1};
        note=values.schedule?'Next restart '+values.next:'Manual restarts';
      } else if(action==='archive'||action==='recover'){
        required(!status(s).running && !status(s).blocked,'Confirm a clean stop first.');
        const archived=action==='archive';
        patch={archived,revision:s.revision+1,next:archived?null:nextTime(s.schedule),
          nextBackup:archived?null:nextTime(s.backupSchedule)};
        note='All world and backup files retained.';
      } else {
        const info=scheduleSafe(s,action,actor);
        if(action==='command'){
          required(info.running && practice(s) && ['status','help','save'].includes(body.line),'Only practice commands are enabled.');
          supervisor.send(id,body.line);
          return {id};
        }
        if(action==='start'){
          if(s.backupOnStart&&!info.running&&!info.reason){
            await snapshot(s);
            await record(s,'backup','ok',actor,'Verified backup before launch.');
          }
          await launch(s);
        }
        else if(action==='restart'||action==='stop'){
          required(info.running,'The server is already stopped.');
          if(action==='restart'){
            // Commit an interruption marker before a stop. A crash or power
            // loss must not leave a previous restart reporting success.
            await persist(s,{patch:{restartBackup:{at:nowISO(),outcome:'unconfirmed'}}});
          }
          if(scheduledUpdate){
            job.text='Validating SteamCMD';
            required(live && steam && verifySteam && await verifySteam(steam),'SteamCMD verification failed. The server was left running.');
          }
          if(actor==='Schedule'){
            const count=!s.deferIfPlayers?0:practice(s)?0:s.game==='valheim-crossplay'?null:await queryPlayers(s);
            const latest=status(s);
            if(paused()||closing||latest.blocked||!latest.running||info.pid!==latest.pid||count!==0){
              const why=count!==0?'No confirmed empty server. Deferred to the next slot.':'Server state changed during maintenance.';
              mark('deferred');
              await record(s,action,'skipped',actor,why,outcomePatch());return {id,note:why};
            }
          }
          const current=status(s);
          required(current.running && !current.blocked && current.pid===info.pid,'Server changed before stop.');
          if(action==='restart')required(!closing,'Restart cancelled during shutdown.');
          mark('stopping');
          job.text='Waiting for clean exit';
          try{
            await supervisor.stop(id);
            required(!status(s).running && !status(s).blocked,'Clean exit could not be confirmed.');
            if(s.backupOnStop){
              mark('writing');
              await snapshot(s);
              mark('verified');
              note='Backup verified after stop.';
              if(!practice(s)) await record(s,'backup','ok',actor,note);
            }else mark('disabled');
          }catch(err){
            mark(job.restartBackup?.outcome==='writing'?'failed':job.restartBackup?.outcome==='verified'?'verified':'unclean');
            job.stopFailed=true;throw err;
          }
          if(scheduledUpdate && !closing){
            try{
              await installer.install({root:root(s),profile:profile(s),steam,verifySteam,branch:s.branch,progress:text=>{job.text=text;}});
              note='Backup and Steam update verified.';
              await record(s,'update','ok',actor,note);
            }catch(err){
              await record(s,'update','failed',actor,message(err));
              required(false,'Scheduled update failed. The server remains stopped with a verified backup. Check Activity before retrying.');
            }
          }
          if(action==='restart'){
            if(closing){
              note=(note?note+' ':'')+'Restart cancelled during shutdown. Server left stopped.';
              await record(s,action,'skipped',actor,note,outcomePatch());
              return {id,note};
            }
            job.text='Starting';
            await launch(s);
          }
        } else {
          required(!info.running,'Stop the server before modifying files.');
          if(action==='importFolder'){
            const def=profile(s);
            const fallback=live&&!s.branch&&require('./folder-import').nuclearDawn(def);
            required(actor==='Desktop'&&(def.manual||fallback)&&chooseFolder&&!info.installed,'Only a new local server can import game files.');
            const selection=await chooseFolder(def,s.name);
            if(!selection)return {id,cancelled:true};
            required(!closing&&!status(s).running&&!status(s).blocked,'Server state changed. Check the instance before importing.');
            const result=await require('./folder-import').importFolder({
              root:root(s),folder:selection.folder,profile:def,branch:s.branch??'',
              progress:text=>{job.text=text;},
              validate:(dest,game)=>!closing&&require('./adapters').complete(dest,game)
            });
            note=result.files+' local files imported. Check the server settings before starting.';
          } else if(action==='backup'){
            const snap=await snapshot(s);
            note=snap.files+' files · '+snap.size+' bytes';
          } else if(action==='restore'){
            required(typeof body.name==='string' && (await storage.listBackups(root(s),s.game)).some(b=>!b.invalid && b.name===body.name),'Select an existing backup.');
            const restored=await storage.restore(root(s),body.name,s.game);
            if(restored.safety){s.latest=restored.safety.createdAt;}
            note='Restored with a safety snapshot of the previous world.';
          } else if(source) {
            scheduleSafe(source);
            required(!status(source).running && status(source).installed,'The source must be installed and stopped.');
            installer.checkDistribution({sourceRoot:root(source),targetRoot:root(s),profile:profile(s),branch:s.branch});
            const result=await storage.distribute(root(source),root(s));
            note=result.files+' verified stock files copied.';
          } else {
            required(!practice(s) && steam,'Configure a dedicated SteamCMD path on the host first.');
            required((action==='update')===info.installed,'Refresh the install status.');
            if(verifySteam)required(await verifySteam(steam),'Valve signature check failed. Select a valid SteamCMD installation.');
            required(!closing,'Manager is closing. Installation cancelled.');
            await installer.install({root:root(s),profile:profile(s),steam,verifySteam,branch:s.branch,progress:text=>{job.text=text;}});
            note='Game files staged separately from world data.';
          }
        }
      }
      await record(s,action,'ok',actor,note,outcomePatch() || patch);
      return {id:s.id,note};
    } catch(err) {
      const note=message(err);
      if(job.restartBackup?.outcome==='checking')mark('skipped');
      if(action!=='create') await record(s,action,'failed',actor,note,outcomePatch());
      required(false,note);
    } finally { job.release(); if(['stop','restart','restore','backup'].includes(action))historyCache.delete(id); }
  }
  function track(p){
    pending.add(p);
    p.then(()=>pending.delete(p),()=>pending.delete(p));
    return p;
  }
  function act(body,actor='Owner') {return track(run(body,actor));}
  function tick(at=new Date()) {return track(evaluate(at));}
  function scheduleSkipped(s,action,reason){
    // A skipped schedule must not overwrite a restart already in progress.
    const patch=action==='restart'&&!jobs.has(s.id)?{restartBackup:{at:nowISO(),outcome:'deferred'}}:undefined;
    return record(s,action,'skipped','Schedule',reason,patch);
  }
  async function evaluate(at) {
    if(ticking||closing||paused())return;
    ticking=true;
    try {
      for(const s of state.servers){
        if(closing)return;
        const isDue=(expr,next)=>expr && !(Date.parse(next)>at.getTime());
        if(s.archived||(!isDue(s.schedule,s.next)&&!isDue(s.backupSchedule,s.nextBackup)))continue;
        const revision=s.revision;
        let info=status(s);
        if(s.deferIfPlayers && info.running && !practice(s)){
          const fresh=s.game==='valheim-crossplay'?null:await queryPlayers(s);
          if(s.revision!==revision||s.archived)continue;
          info={...status(s),players:fresh};
        }
        const {patch,actions}=schedulePlan(s,info,at,{steamReady:!!(live&&steam),steamBusy:jobs.has('steam'),paused:paused()||closing});
        if(!actions.length)continue;
        try {
          if(!await persist(s,{patch,revision}))continue;
        }catch{
          // No dispatch without durable cursors. Retry within this minute
          // and still evaluate the rest of the fleet on this tick.
          for(const job of actions){
            await record(s,job.action,'failed','Schedule','Could not save the schedule. No job was dispatched.')
              .catch(()=>logger.warn('Could not record schedule failure.'));
          }
          continue;
        }
        for(const job of actions){
          if(!job.run){await scheduleSkipped(s,job.action,job.reason);continue;}
          const queuedAt=Date.now();
          void enqueue(async()=>{
            const current=status(s);
            if(closing||paused()||s.revision!==revision||s.archived||current.pid!==info.pid||jobs.has(s.id)||
                (job.update&&jobs.has('steam'))||Date.now()-queuedAt>=60000)
              return scheduleSkipped(s,job.action,'Maintenance slot expired or the server changed.');
            return act({action:job.action,id:s.id,revision},'Schedule');
          }).catch(()=>{});
        }
      }
    } finally {ticking=false;}
  }
  async function sample(){
    if(syncing||closing)return;
    syncing=true;
    try {
      const running=state.servers.filter(s=>status(s).running);
      usage=running.length?await supervisor.sampleUsage():{};
      await Promise.all(running.filter(s=>!practice(s)).map(async s=>{
        const {pid,stopping}=status(s);
        if(!pid||stopping||closing)return;
        let count=s.game==='valheim-crossplay'?null:await queryPlayers(s);
        if(closing)return;
        // This display fallback never authorizes a scheduled stop or restart.
        if(count===null&&s.game==='gmod')count=await supervisor.gmodPlayers(s.id,pid);
        if(profile(s).family==='goldsrc'||(profile(s).nativeSourceConsole&&s.game!=='zps')){
          if(count===null)count=await supervisor.consolePlayers(s.id,pid,profile(s).map,s.slots);
          else supervisor.discardConsoleSample(s.id,pid);
        }
        const current=supervisor.status(s.id);
        if(closing||current.stopping||!current.running||current.pid!==pid)return;
        players.set(s.id,count);
        if((current.confirmed||(s.game!=='zomboid'&&Number.isInteger(count)))&&announced.get(s.id)!==pid){
          announced.set(s.id,pid);
          await record(s,'ready','ok','Monitor');
        }
      }));
    } finally {syncing=false;}
  }
  const intervals=timers?[tick,sample].map(fn=>setInterval(()=>fn().catch(()=>logger.warn('NodeGSC polling skipped.')),10000).unref()):[];
  let closePromise;
  async function stopForExit(s){
    const job=jobs.get(s.id);
    if(job){
      await job.done;
      // A concurrent stop already tried once. A retry needs a new close
      // request, and a failed backup must not look like a successful exit.
      if(job.stopFailed)throw Error('Stop or backup failed. Check server activity.');
    }
    if(supervisor.status(s.id).running)await run({action:'stop',id:s.id},'Exit',true);
  }
  async function drain(){
    // Stop every available server immediately. Still wait for other pending
    // work before releasing the manager, including jobs without a server.
    const [results]=await Promise.all([
      Promise.allSettled(state.servers.map(stopForExit)),
      Promise.allSettled([...pending]),
    ]);
    const failed=results.filter(r=>r.status==='rejected');
    if(failed.length)throw new AggregateError(failed.map(r=>r.reason),'Could not finish shutdown. Check server activity.');
    await writing;
    await supervisor.shutdown();
    intervals.forEach(clearInterval);
  }
  function close(){
    if(closePromise)return closePromise;
    closing=true;
    closePromise=drain().catch(err=>{
      closing=false;
      closePromise=undefined;
      throw err;
    });
    return closePromise;
  }
  function connectSteam(tool){
    required(!closing && !jobs.has('steam') && typeof tool==='string' && !!tool,'Installer is busy or unavailable.');
    live=true;steam=tool;
  }
  function joinCode(id,pid){
    const s=get(id);
    return live && s.game==='valheim-crossplay' && !s.archived && !status(s).blocked
      ? supervisor.joinCode(id,pid) : null;
  }
  async function modOperation(id,profilePath,operation,params){
    const s=get(id);
    const info=status(s);
    required(live && !closing && !s.archived && ['valheim','valheim-crossplay'].includes(s.game),'Select an active Valheim instance.');
    const writeMods=operation==='apply'||operation==='loaderApply';
    required(info.installed && !info.blocked && !jobs.has(id) && !info.stopping && (!writeMods||!info.running),'Finish current work and stop the installed server before making changes.');
    required(typeof profilePath==='string' && path.isAbsolute(profilePath),'Choose a local profile first.');
    required(['choose','refresh','apply','loader','loaderApply'].includes(operation),'Unknown profile operation.');
    const mods=require('./mods');
    const input={root:root(s),profile:profilePath};
    // Slot values and policy always come from the reserved manager instance.
    const capacity={game:s.game,slots:s.slots,revision:s.revision};
    const job=reserve([id],writeMods?'Applying add-ons':'Inspecting add-ons');
    try{
      if(operation==='loader')return await require('./loader').preview({...input,includeAssemblies:params?.includeAssemblies===true});
      if(!writeMods)return await mods.preview({...input,running:info.running,capacity});
      const result=operation==='loaderApply'
        ? await require('./loader').apply({...input,revision:params?.revision,stopped:true,authorized:params?.authorized===true,includeAssemblies:params?.includeAssemblies===true})
        : await mods.apply({...input,revision:params?.revision,packages:params?.packages,stopped:true,
            capacity,approveCapacity:params?.approveCapacity===true});
      await record(s,'mods','ok','Desktop',result.files+' add-on files verified.');
      return result;
    } catch(err){
      if(writeMods)await record(s,'mods','failed','Desktop','Check the add-on preview and instance lock.');
      required(false,err.expose?err.message:'Could not process this profile. Check the selection and refresh the preview.');
    } finally {job.release();}
  }
  const modAction=(...args)=>track(modOperation(...args));
  function modAlert(id,count,staged=0){
    const s=get(id);
    if(!closing && live && !s.archived && ['valheim','valheim-crossplay'].includes(s.game) && Number.isSafeInteger(count) && count>0){
      return track(record(s,'modsAvailable','ok','Monitor',count+' mod updates · '+staged+' staged · '+(count-staged)+' upstream. Review in Mods.'));
    }
  }
  function startupSkipped(row,reason){
    // Use the persisted identity even for a missing or inaccessible instance
    // folder. Never log a supplied row, diagnostic, path or credential.
    const s=state.servers.find(server=>server.id===row?.id);
    if(closing || !s || s.archived || !s.autoStart)return;
    const allowed=[
      'Check the process or storage lock.', 'Another operation is in progress.',
      'Unable to verify server status.', 'Install the server before starting it.',
      'Check the server’s startup requirements.', 'Server settings changed during startup.',
      'Server exited during startup.',
    ];
    return track(record(s,'start','skipped','Startup',allowed.includes(reason)?reason:'Startup skipped.'));
  }
  // Steam catalogue queries do not own a server row, but still hold a job.
  return {fleet,detail,act,tick,sample,close,connectSteam,joinCode,modAction,modAlert,startupSkipped,busy:()=>jobs.size>0};
}
module.exports={createManager,nextTime,settings};
