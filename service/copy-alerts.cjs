'use strict';

// The game connector owns ordinary launches, stops, saves and player messages.
// This observer never forwards logs, notes, player data, arguments or join codes.
const fs = require('node:fs');
const path = require('node:path');
const {createDiscord, validWebhook, publicText} = require('../engine/discord');

const report = {
  sender:'Munin', brand:'LWC · Munin',
  titles:{
    ready:'{server} · World ready', backup:'{server} · World backup',
    update:'{server} · Game update', mods:'{server} · Mod sync',
    modsAvailable:'{server} · New mod versions available',
    start:'{server} · Launch failed', restart:'{server} · Restart failed',
    stop:'{server} · Shutdown failed', exit:'{server} · Unexpected exit',
    restore:'{server} · World restore failed',
  },
};
const controls = new Set(['discordalert','discordwebhook','autostartalert',
  'autorestartalert','autoupdatealert','restartcrontabalert','crashalert']);

function settings(file) {
  if (typeof file !== 'string' || !path.isAbsolute(file) || /^[/\\]{2}/.test(file)) return;
  const meta = fs.lstatSync(file);
  if (!meta.isFile() || meta.nlink !== 1 || meta.size > 1024 * 1024 ||
      fs.realpathSync.native(file) !== file) return;
  const cfg = Object.create(null);
  for (const line of fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'').split(/\r?\n/)) {
    const field = /^\s*([a-z]+)\s*=\s*(.*?)\s*$/i.exec(line);
    if (!field) continue;
    const key = field[1].toLowerCase();
    if (!controls.has(key)) continue;
    if (Object.hasOwn(cfg,key)) return;
    const text = field[2].replace(/^"([^"]*)"$/,'$1');
    cfg[key] = key === 'discordwebhook' ? text : /^(?:1|true)$/i.test(text);
  }
  return cfg;
}

function display(value) {
  const name = typeof value === 'string' ? value.replace(/[‘’]/g,"'") : '';
  return publicText(name,40) ? name : 'Valheim realm';
}

function startGate(action, actor) {
  if (action === 'restart' && actor === 'Schedule') return 'restartcrontabalert';
  if (action === 'restart' || actor === 'Recovery') return 'autorestartalert';
  return 'autostartalert';
}

function createCopyAlerts({configFile, fetchImpl} = {}) {
  let transport, endpoint, previousId, initialized = false, announced = false;
  let gate = 'autostartalert', closed = false, cursor = -1, sameTime = new Set();
  let snapshot = {supported:false, enabled:false, status:'unavailable'};
  const status = () => ({...snapshot});

  function refresh() {
    let cfg;
    try { cfg = settings(configFile); } catch { /* no local paths or settings in diagnostics */ }
    if (!cfg || !cfg.discordalert || !validWebhook(cfg.discordwebhook)) {
      endpoint = transport = undefined;
      snapshot = {supported:!!cfg, enabled:false,
        status:!cfg ? 'unavailable' : cfg.discordalert ? 'rejected' : 'disabled'};
      return;
    }
    // Keep the transport between polls to retain rate limits and rejected-hook backoff.
    if (endpoint !== cfg.discordwebhook) {
      endpoint = cfg.discordwebhook;
      transport = createDiscord({webhook:endpoint, report, fetchImpl});
    }
    snapshot = {supported:true, enabled:true, status:transport.status};
    return cfg;
  }

  async function visit({events, ready, owner, server, now = Date.now()} = {}) {
    const cfg = refresh();
    if (!Array.isArray(events) || !Number.isSafeInteger(now) || now < 0 ||
        typeof server?.id !== 'string' || !server.id || !['valheim','valheim-crossplay'].includes(server.game)) {
      snapshot = {supported:false,enabled:false,status:'unavailable'};
      return status();
    }
    if (previousId !== server.id) {
      previousId = server.id;
      initialized = false;
      cursor = -1;
      sameTime.clear();
      gate = 'autostartalert';
      closed = false;
      announced = false;
    }
    const publish = initialized && owner === 'node' && !!cfg;
    const pending = [];
    // A high-water timestamp plus action/result pairs handles same-millisecond
    // records, cloned snapshots and rotation of the bounded activity list.
    for (const row of events.slice(0,200).reverse()) {
      if (row?.id !== server.id || typeof row.action !== 'string' ||
          !Object.hasOwn(report.titles,row.action) || !['ok','failed'].includes(row.result)) continue;
      const at = typeof row.at === 'string' ? Date.parse(row.at) : row.at;
      if (!Number.isSafeInteger(at) || at < 0 || at > now || at < cursor) continue;
      const {action,result,actor} = row;
      const key = action + '/' + result;
      if (at === cursor && sameTime.has(key)) continue;
      if (at > cursor) { cursor = at; sameTime.clear(); }
      sameTime.add(key);
      if ((action === 'start' || action === 'restart') && result === 'ok') {
        gate = startGate(action,actor);
        closed = announced = false;
      }
      if ((action === 'stop' && result === 'ok') || action === 'exit') {
        closed = true;
        announced = true;
      }
      if (!publish || action === 'ready') continue;
      if (['start','restart','stop','exit','restore'].includes(action) && result !== 'failed') continue;
      if (['start','restart'].includes(action) && !cfg[startGate(action,actor)]) continue;
      if (result === 'failed' && !cfg.crashalert) continue;
      if ((action === 'update' || action === 'modsAvailable') && !cfg.autoupdatealert) continue;
      pending.push({action,result});
    }
    // Do not replay an already-live session on service startup. A temporary
    // lost readiness sample does not create a new session.
    if (!initialized) {
      announced = ready === true;
      closed = false;
      initialized = true;
      cursor = Math.max(cursor,now);
    }
    if (owner === 'node' && ready === true && !announced && !closed) {
      announced = true;
      if (publish && cfg[gate]) pending.push({action:'ready',result:'ok'});
    }
    if (publish && pending.length) {
      const name = display(server.name);
      for (const event of pending) {
        await transport.notify({...event,name,game:server.game});
        snapshot.status = transport.status;
        if (transport.status !== 'sent') break;
      }
    }
    return status();
  }

  let queue = Promise.resolve();
  function poll(input) {
    queue = queue.then(() => visit(input)).catch(() => {
      snapshot.status = 'failed';
      return status();
    });
    return queue;
  }
  return Object.freeze({poll,status});
}

module.exports = {createCopyAlerts};
