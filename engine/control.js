'use strict';

// A dedicated Discord application, one guild command, and explicit per-user,
// per-instance grants. The only manager inputs are the preselected action,
// current local instance ID and revision. Never evaluate chat text or arguments.
const fs = require('node:fs');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const actions = Object.freeze({status:'Status',start:'Start',stop:'Stop',restart:'Restart',backup:'Backup',players:'Players',update:'Update'});
const command = {
  type:1, name:'nodegsc', description:'Manage an allowed Node GSC server slot',
  default_member_permissions:'0',
  options:[
    {type:3,name:'action',description:'Choose a permitted operation',required:true,
      choices:Object.entries(actions).map(([value,name]) => ({name,value}))},
    {type:4,name:'slot',description:'Local server slot number',required:true,min_value:1,max_value:200},
  ],
};
const snowflake = value => typeof value === 'string' && /^[1-9]\d{16,19}$/.test(value) &&
  BigInt(value) <= 18446744073709551615n;
const validBot = value => typeof value === 'string' && /^[\w-]{16,100}\.[\w-]{4,64}\.[\w-]{16,160}$/.test(value);
const eligible = server => server && !server.archived && server.game !== 'practice' &&
  typeof server.id === 'string' && /^[a-z0-9-]{1,64}$/i.test(server.id) &&
  Number.isInteger(server.slot) && server.slot >= 1 && server.slot <= 200;
const check = (pass, message) => {
  if (!pass) throw Object.assign(new Error(message),{expose:true});
};
const defaults = () => ({enabled:false,token:'',guild:'',channel:'',grants:[]});

function validate(body, previous, fleet) {
  const {enabled,guild,channel,grants} = body;
  const token = body.token === '' || body.token === undefined ? previous.token : body.token;
  check(typeof enabled === 'boolean' && Array.isArray(grants) && grants.length <= 100,
    'Check the bot settings and limit access to 100 grants.');
  check((!enabled && token === '') || validBot(token),'Paste the bot token without a prefix.');
  for (const id of [guild,channel]) check((!enabled && id === '') || snowflake(id),
    'Enter numeric Discord server and channel IDs.');
  check(!enabled || grants.length,'Add at least one user and server grant.');
  const seen = new Set();
  const rules = grants.map(grant => {
    check(grant && snowflake(grant.user) && typeof grant.server === 'string' &&
      /^[a-z0-9-]{1,64}$/i.test(grant.server) &&
      Array.isArray(grant.actions) && grant.actions.length && grant.actions.length <= Object.keys(actions).length &&
      grant.actions.every(key => typeof key === 'string' && Object.hasOwn(actions,key)),
      'Choose an individual Discord user, a server and at least one allowed action per grant.');
    const unique = grant.user + ':' + grant.server;
    check(!seen.has(unique),'Combine actions into one grant per user and server.');
    seen.add(unique);
    if (enabled && fleet) check(fleet.some(s => eligible(s) && s.id === grant.server),
      'Remove grants for missing, archived or practice servers.');
    return {user:grant.user,server:grant.server,actions:[...new Set(grant.actions)]};
  });
  return {enabled,token,guild,channel,grants:rules};
}

function storage(home,safeStorage) {
  const file = path.join(home,'discord-control.dat');
  function secure() {
    try {
      return safeStorage.isEncryptionAvailable() === true &&
        !['unknown','basic_text'].includes(safeStorage.getSelectedStorageBackend?.());
    } catch {return false;}
  }
  function inspect() {
    if (!path.isAbsolute(home) || /^[\\/]{2}/.test(home) ||
        fs.realpathSync.native(home) !== home || !fs.lstatSync(home).isDirectory()) throw Error();
    const stat = fs.lstatSync(file,{throwIfNoEntry:false});
    if (stat && (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1)) throw Error();
    return stat;
  }
  function load() {
    const stat = inspect();
    if (!stat) return defaults();
    if (!secure() || !stat.size || stat.size > 65536) throw Error();
    const body = JSON.parse(safeStorage.decryptString(fs.readFileSync(file)));
    if (body.version !== 1) throw Error();
    return validate(body,defaults());
  }
  function write(body) {
    const stat = inspect();
    if (!body) {
      if (stat) fs.unlinkSync(file);
      return;
    }
    if (!secure()) throw Error();
    const bytes = safeStorage.encryptString(JSON.stringify({...body,version:1}));
    if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > 65536) throw Error();
    const tmp = file + '.' + randomUUID();
    const fd = fs.openSync(tmp,'wx',0o600);
    try {
      try { fs.writeFileSync(fd,bytes); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
      fs.renameSync(tmp,file);
    } catch (err) {
      try {fs.unlinkSync(tmp);} catch {}
      throw err;
    }
  }
  return {secure,load,write};
}

function compatible(cmd, legacy = false) {
  const [a,s] = cmd.options || [];
  return snowflake(cmd.id) && (cmd.description === command.description ||
    cmd.description === 'Manage an allowed Serves-U-Right server slot') &&
    cmd.default_member_permissions === '0' && cmd.options?.length === 2 &&
    a?.name === 'action' && a.type === 3 && a.required === true &&
    a.choices?.length === (legacy ? 5 : command.options[0].choices.length) &&
    a.choices.every((c,i) => c.value === command.options[0].choices[i].value) &&
    s?.name === 'slot' && s.type === 4 && s.required === true &&
    s.min_value === 1 && s.max_value === 200;
}

function createControl({home,safeStorage,servers,enqueue,act,fetchImpl=globalThis.fetch,WebSocketImpl=globalThis.WebSocket}) {
  const store = storage(home,safeStorage);
  let config = defaults(), locked = false, revision = 0, state = 'off', last = null;
  try { config = store.load(); } catch { locked = true; state = 'locked'; }
  let run = null, cooldown = 0;
  const seen = new Map(), busy = new Set(), recent = new Map();

  function status() {
    const {token,...publicFields} = config;
    return structuredClone({...publicFields, configured:!!token, revision, actions, state, last,
      encryption:store.secure(), locked});
  }
  function current(session) {
    return run === session && !session.signal.aborted && config.enabled;
  }
  function close() {
    const old = run;
    run = null;
    if (old) {
      old.abort.abort();
      clearTimeout(old.retry);
      old.disconnect?.();
    }
    state = locked ? 'locked' : 'off';
  }
  async function save(body) {
    check(body && body.revision === revision,'Refresh Discord controls before saving changes.');
    const reset = body.reset === true;
    check(reset || (!locked && store.secure()),'Secure bot storage is unavailable.');
    const next = reset ? defaults() : validate(body,config,servers());
    try {store.write(reset ? null : next);} catch {
      check(false,'Could not save bot settings. Check local file access and secure storage.');
    }
    locked = false;
    close();
    config = next;
    revision++;
    last = null;
    if (config.enabled) start(true);
    return status();
  }

  // The Bot authorization header is never attached to interaction callbacks.
  // Only fixed Discord API routes, validated snowflakes and an opaque
  // interaction token can enter a URL. No redirects or raw exceptions escape.
  async function request(session, route, {method='GET', body, bot=false, json=false, timeout=6000}={}) {
    if (!current(session) || Date.now() < cooldown) throw Error();
    const headers = {'Content-Type':'application/json'};
    if (bot) headers.Authorization = 'Bot ' + config.token;
    const response = await fetchImpl('https://discord.com/api/v10/' + route, {
      method, headers, body:body && JSON.stringify(body), credentials:'omit', cache:'no-store',
      redirect:'error', signal:AbortSignal.any([session.signal,AbortSignal.timeout(timeout)]),
    });
    if (!current(session)) {await response.body?.cancel(); throw Error();}
    if (response.status === 429) {
      const seconds = Number(response.headers?.get('retry-after'));
      cooldown = Date.now() + (Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 60000);
    }
    if (response.ok && json) return response.json();
    await response.body?.cancel();
    if (!response.ok) throw Object.assign(Error(),{status:response.status});
  }

  async function register(session,application) {
    const route = 'applications/' + application + '/guilds/' + config.guild + '/commands';
    const commands = await request(session,route,{bot:true,json:true});
    if (!Array.isArray(commands)) throw Error();
    let found = commands.find(c => c.name === command.name && c.type === 1);
    if (!found && session.create) {
      // Upgrade only a matching legacy command in this application's guild.
      const legacy = commands.find(c => c.name === 'sur' && c.type === 1 &&
        c.application_id === application && c.guild_id === config.guild && compatible(c, true));
      session.create = false;
      found = await request(session, legacy ? route + '/' + legacy.id : route, {
        bot:true, json:true, method:legacy ? 'PATCH' : 'POST', body:command,
      });
    }
    if (!found || !compatible(found) || found.application_id !== application || found.guild_id !== config.guild ||
        found.name !== command.name || found.type !== 1) throw Object.assign(Error(),{conflict:true});
    session.create = false;
    return found.id;
  }

  function permitted(session, input) {
    if (!current(session) || state !== 'online' || !store.secure() ||
        config.guild !== input.guild || config.channel !== input.channel) return;
    const targets = servers().filter(s => eligible(s) && s.slot === input.slot);
    if (targets.length !== 1) return;
    const target = targets[0];
    if (config.grants.some(rule => rule.server === target.id && rule.user === input.user &&
        rule.actions.includes(input.action))) return target;
  }

  async function interaction(session, d) {
    if (!current(session) || state !== 'online' || d?.type !== 2 || d.data?.type !== 1 ||
        d.data?.name !== command.name || d.data.id !== session.command ||
        d.application_id !== session.application || d.guild_id !== config.guild ||
        d.channel_id !== config.channel || !snowflake(d.id) || !snowflake(d.member?.user?.id) ||
        d.member.user.bot || d.member.user.system || d.member.pending || d.user ||
        (d.context !== undefined && d.context !== 0) ||
        typeof d.token !== 'string' || !/^[\w.-]{16,512}$/.test(d.token)) return;
    const started = Date.now();
    for (const [id,expires] of seen) if (expires <= started) seen.delete(id);
    if (seen.has(d.id) || seen.size >= 2048) return;
    seen.set(d.id,started+900000);
    const callback = 'interactions/' + d.id + '/' + d.token + '/callback';
    const reply = content => request(session,callback,{
      method:'POST', body:{type:4,data:{flags:64,content,allowed_mentions:{parse:[]}}}, timeout:2400,
    });
    const options = Array.isArray(d.data.options) ? d.data.options : [];
    const action = options.find(o => o?.name === 'action' && o.type === 3)?.value;
    const slot = options.find(o => o?.name === 'slot' && o.type === 4)?.value;
    if (options.length !== 2 || typeof action !== 'string' || !Object.hasOwn(actions,action) ||
        !Number.isInteger(slot) || slot < 1 || slot > 200) return reply('Command unavailable.');
    const input = {guild:d.guild_id,channel:d.channel_id,user:d.member.user.id,action,slot};
    const server = permitted(session,input);
    if (!server) return reply('Command unavailable.');
    const label = 'Server ' + slot + ' · ';
    if (action === 'players') {
      const known = server.running && !server.blocked && !server.stopping &&
        Number.isInteger(server.players) && server.players >= 0 &&
        Number.isInteger(server.slots) && server.players <= server.slots;
      return reply(label + (known ? 'Players ' + server.players + ' / ' + server.slots : 'Player count unavailable.'));
    }
    if (action === 'status') {
      const summary = server.blocked ? 'Needs attention' : server.stopping || server.task ? 'Busy' :
        server.running ? 'Running' : 'Stopped';
      return reply(label + summary);
    }
    const {id,revision:serverRevision} = server;
    if (busy.has(id) || server.blocked || server.stopping || server.task ||
        started < (recent.get(id) || 0) || busy.size >= 8) return reply('Server unavailable or busy. Try later.');
    const operation = async () => {
      // Authorization and instance identity must still match after waiting in
      // the same manager queue as desktop operations and schedule changes.
      const fresh = permitted(session,input);
      if (!fresh || fresh.id !== id || fresh.revision !== serverRevision ||
          fresh.task || fresh.stopping || fresh.blocked || Date.now() - started > 15000 ||
          ((action === 'stop' || action === 'restart') !== fresh.running)) return 'Request expired or server state changed.';
      if (action === 'update' && !fresh.installed) return 'Install the game before requesting an update.';
      recent.set(id, Date.now()+15000);
      await act({action,id,revision:serverRevision});
      return actions[action] + ' completed.';
    };
    busy.add(id);
    try {
      // A confirmed ephemeral acknowledgement is required before any change.
      await request(session,callback,{method:'POST',body:{type:5,data:{flags:64}},timeout:2400});
      if (!current(session) || Date.now()-started > 3000) return;
      let result;
      try { result = await enqueue(operation); }
      catch { result = 'Operation failed. Check Activity in the manager.'; }
      if (!current(session) || Date.now()-started >= 890000) return;
      last = {action,at:new Date().toISOString()};
      await request(session,'webhooks/' + session.application + '/' + d.token + '/messages/@original',{
        method:'PATCH',body:{content:label + result,allowed_mentions:{parse:[]}},
      });
    } finally { busy.delete(id); }
  }

  function halt(session, reason) {
    if (!current(session)) return;
    close();
    state = reason;
  }
  function reconnect(session, resume) {
    if (!current(session) || session.retry) return;
    session.disconnect?.();
    if (!resume) session.resume = null;
    if (++session.failures > 7) return halt(session,'offline');
    state = 'retrying';
    const delay = Math.max(6000 * 2 ** Math.min(session.failures-1,5), cooldown - Date.now());
    session.retry = setTimeout(() => {
      session.retry = null;
      connect(session).catch(err => problem(session,err));
    },Math.min(2147483647,delay + Math.floor(Math.random()*1500)));
    session.retry.unref?.();
  }
  function problem(session,err) {
    if (err?.conflict) return halt(session,'conflict');
    if ([400,401,403,404].includes(err?.status)) return halt(session,'credentials');
    reconnect(session,false);
  }

  async function connect(session) {
    if (!current(session)) return;
    if (!store.secure()) return halt(session,'locked');
    state = 'connecting';
    if (!session.gateway) {
      const meta = await request(session,'gateway/bot',{bot:true,json:true});
      if (!current(session)) return;
      if (!/^wss:\/\/gateway\.discord\.gg\/?$/.test(meta.url) ||
          meta.session_start_limit?.remaining === 0) return halt(session,'offline');
      session.gateway = 'wss://gateway.discord.gg';
    }
    const target = session.resume?.url || session.gateway;
    const ws = new WebSocketImpl(target + '/?v=10&encoding=json');
    let interval, beat, deadline, closed = false, waiting = false, identified = false;
    let sequence = session.resume?.seq ?? null;
    const active = () => !closed && current(session);
    session.disconnect = () => {
      if (closed) return;
      closed = true;
      clearTimeout(beat);
      clearTimeout(deadline);
      try {ws.close(4000);} catch {}
    };
    const send = (op,d) => {
      if (active()) ws.send(JSON.stringify({op,d}));
    };
    const heartbeat = () => {
      if (!active()) return;
      if (waiting) return reconnect(session,true);
      try {send(1,sequence);} catch {return reconnect(session,true);}
      waiting = true;
      beat = setTimeout(heartbeat,interval);
      beat.unref?.();
    };
    deadline = setTimeout(() => {if (active()) reconnect(session,false);},30000);
    deadline.unref?.();
    ws.addEventListener('close', event => {
      if (!active()) return;
      if ([4004,4010,4011,4012,4013,4014].includes(event.code)) return halt(session,'credentials');
      reconnect(session,![4007,4009].includes(event.code));
    });
    ws.addEventListener('error',() => {if (active()) reconnect(session,true);});
    ws.addEventListener('message', event => {
      if (!active()) return;
      try {
        if (typeof event.data !== 'string' || event.data.length > 1048576) return;
        const {op,s,t,d} = JSON.parse(event.data);
        if (Number.isSafeInteger(s)) {
          sequence = s;
          if (session.resume) session.resume.seq = s;
        }
        if (op === 10 && !identified) {
          interval = d.heartbeat_interval;
          if (!Number.isInteger(interval) || interval < 1000 || interval > 120000) throw Error();
          beat = setTimeout(heartbeat,Math.floor(Math.random()*interval));
          beat.unref?.();
          identified = true;
          if (session.resume) {
            send(6,{token:config.token,session_id:session.resume.id,seq:sequence});
          } else {
            send(2,{token:config.token,intents:0,properties:{
              os:process.platform,browser:'Node GSC',device:'Node GSC',
            }});
          }
        } else if (op === 11) waiting = false;
        else if (op === 1) {send(1,sequence); waiting = true;}
        else if (op === 7 || op === 9) reconnect(session,op === 7 || d === true);
        else if (op === 0 && identified && t === 'READY' && state === 'connecting') {
          if (!snowflake(d.application?.id) || !d.user?.bot || d.user.id !== d.application.id)
            return halt(session,'credentials');
          state = 'registering';
          session.application = d.application.id;
          register(session,session.application).then(id => {
            if (!active()) return;
            session.command = id;
            if (typeof d.session_id === 'string' && sequence !== null &&
                /^wss:\/\/gateway(?:-[a-z0-9-]+)?\.discord\.gg\/?$/.test(d.resume_gateway_url)) {
              session.resume = {id:d.session_id,url:d.resume_gateway_url.replace(/\/$/,''),seq:sequence};
            }
            clearTimeout(deadline);
            state = 'online';
            session.failures = 0;
          }).catch(err => {if (active()) problem(session,err);});
        } else if (op === 0 && identified && t === 'RESUMED' && session.resume && session.command) {
          clearTimeout(deadline);
          state = 'online';
          session.failures = 0;
        } else if (op === 0 && t === 'INTERACTION_CREATE') {
          void interaction(session,d).catch(() => {});
        }
      } catch {reconnect(session,false);}
    });
  }

  function start(create = false) {
    if (!config.enabled || run || locked) return;
    const abort = new AbortController();
    const session = {abort,signal:abort.signal,create:create === true,failures:0};
    run = session;
    void connect(session).catch(err => problem(session,err));
  }
  return Object.freeze({start:() => start(), close, status, save});
}

module.exports = {createControl};
