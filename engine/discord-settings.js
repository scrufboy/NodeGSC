'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { createDiscord, validWebhook, publicText, labels, results, games } = require('./discord');

const standard = Object.fromEntries(Object.keys(labels).map(key => [key,'{event} · {result}']));
const presets = {
  standard:{sender:'Node GSC',brand:'Node GSC',titles:standard},
  detailed:{sender:'Node GSC',brand:'Server activity',titles:{
    ...standard, start:'{server} · Launch', ready:'{server} · Server ready', stop:'{server} · Shutdown',
    restart:'{server} · Restart', exit:'{server} · Unexpected exit', backup:'{server} · Server backup',
    restore:'{server} · Server restore', mods:'{server} · Mod sync', update:'{server} · Game update',
    modsAvailable:'{server} · New mod versions available',
  }},
};
const defaults = () => ({
  ...structuredClone(presets.standard), enabled:false, webhook:'', routes:{},
  events:['start','ready','stop','restart','exit','backup','restore','update','mods','modsAvailable'],
  results:Object.keys(results),
});
const requireValue = (condition, message = 'Review the Discord settings and try again.') => {
  if (!condition) throw Object.assign(new Error(message), {expose:true});
};
const record = obj => obj && typeof obj === 'object' && !Array.isArray(obj);
const validId = id => typeof id === 'string' && /^[a-z0-9-]{1,64}$/i.test(id) && !Object.hasOwn(Object.prototype,id);
const available = storage => {
  try {
    return storage?.isEncryptionAvailable() === true &&
      !['basic_text','unknown'].includes(storage.getSelectedStorageBackend?.());
  } catch { return false; }
};
const choice = (list, valid) => {
  requireValue(Array.isArray(list) && list.length <= Object.keys(valid).length &&
    list.every(key => typeof key === 'string' && Object.hasOwn(valid,key)));
  return [...new Set(list)];
};
function destination(url, old, remove) {
  if (remove === true) return '';
  if (url == null || url === '') return old || '';
  requireValue(validWebhook(url), 'Paste the original HTTPS Discord webhook URL without query options.');
  return url;
}

function validate(body, previous = defaults(), ids) {
  requireValue(record(body) && typeof body.enabled === 'boolean' && record(body.routes) && record(body.titles));
  const {sender, brand, enabled} = body;
  requireValue(publicText(sender,32) && publicText(brand,48), 'Use short public text for the sender and footer.');
  const titles = {};
  for (const key of Object.keys(labels)) {
    const text = body.titles[key] ?? standard[key];
    requireValue(publicText(text,86,true), 'Check the title for ' + labels[key] + '. Use short public text and supported fields.');
    const longest = text.replace(/\{server\}/g,'x'.repeat(40)).replace(/\{(?:event|result|game)\}/g,'x'.repeat(24));
    requireValue(longest.length <= 256, 'Shorten the title for ' + labels[key] + '.');
    titles[key] = text;
  }
  const webhook = destination(body.webhook, previous.webhook, body.clear);
  const routes = {};
  requireValue(Object.keys(body.routes).length <= 200);
  for (const [id, route] of Object.entries(body.routes)) {
    requireValue(validId(id) && (!ids || ids.has(id)) && record(route) &&
      ['inherit','mute','custom'].includes(route.mode));
    const alias = route.alias ?? '';
    requireValue(alias === '' || publicText(alias,40), 'Use short public server labels without links, codes or mentions.');
    const url = route.mode === 'custom' ? destination(route.webhook, previous.routes[id]?.webhook, route.clear) : '';
    requireValue(route.mode !== 'custom' || url, 'Add a webhook for each custom destination.');
    if (route.mode !== 'inherit' || alias) routes[id] = {mode:route.mode, alias, webhook:url};
  }
  const events = choice(body.events,labels), outcomes = choice(body.results,results);
  if (enabled) {
    requireValue(webhook || Object.values(routes).some(r => r.webhook), 'Add a default webhook or a custom destination.');
    requireValue(events.length && outcomes.length, 'Choose an event and at least one outcome.');
  }
  return {sender,brand,titles,events,results:outcomes,enabled,webhook,routes};
}

function createDiscordSettings({home, safeStorage, servers, fetchImpl = globalThis.fetch}) {
  const file = path.join(home,'discord-alerts.dat');
  let config = defaults(), revision = 0, locked = false, last = null;
  let controller = new AbortController();
  const clients = new Map();

  function inspect() {
    requireValue(path.isAbsolute(home) && !/^[\\/]{2}/.test(home) && fs.realpathSync.native(home) === home &&
      fs.lstatSync(home).isDirectory(), 'Check the local settings folder.');
    const stat = fs.lstatSync(file,{throwIfNoEntry:false});
    requireValue(!stat || (stat.isFile() && stat.nlink === 1 && !stat.isSymbolicLink()),
      'The Discord settings file is linked or invalid.');
    return stat;
  }
  try {
    const stat = inspect();
    if (stat) {
      requireValue(available(safeStorage) && stat.size > 0 && stat.size <= 262144);
      const saved = JSON.parse(safeStorage.decryptString(fs.readFileSync(file)));
      requireValue(saved.version === 1);
      config = validate(saved);
    }
  } catch {
    locked = true;
  }

  function status() {
    const {webhook,routes,...settings} = config;
    return structuredClone({
      ...settings, revision, locked, encryption:available(safeStorage), configured:!!webhook,
      labels, outcomes:results, presets, games, last,
      routes:Object.fromEntries(Object.entries(routes).map(([id,r]) =>
        [id,{mode:r.mode,alias:r.alias,configured:!!r.webhook}])),
    });
  }
  function save(body) {
    requireValue(body?.revision === revision, 'Reload Discord settings before saving.');
    let next = defaults();
    if (body.reset !== true) {
      requireValue(!locked && available(safeStorage), 'Secure storage is unavailable. No settings were changed.');
      const ids = new Set(servers().filter(s => s.game !== 'practice').map(s => s.id));
      next = validate(body,config,ids);
    }
    try {
      const stat = inspect();
      if (body.reset === true) {
        if (stat) fs.unlinkSync(file);
      } else {
        const encrypted = safeStorage.encryptString(JSON.stringify({...next,version:1}));
        if (!Buffer.isBuffer(encrypted) || !encrypted.length || encrypted.length > 262144) throw new Error();
        const temp = file + '.' + randomUUID();
        let owned = false;
        try {
          const fd = fs.openSync(temp,'wx',0o600);
          owned = true;
          try { fs.writeFileSync(fd,encrypted); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
          fs.renameSync(temp,file);
          owned = false;
        } finally {
          if (owned) { try { fs.unlinkSync(temp); } catch {} }
        }
      }
    } catch {
      requireValue(false,'Could not save Discord settings. Check secure storage and local file access.');
    }
    config = next;
    locked = false;
    revision++;
    controller.abort();
    controller = new AbortController();
    clients.clear();
    last = null;
    return status();
  }

  async function notify(event) {
    try {
      const {id,action,result} = event;
      if (!config.enabled || !available(safeStorage) || !validId(id) ||
          !config.events.includes(action) || !config.results.includes(result)) return false;
      const route = config.routes[id];
      const url = route?.mode === 'custom' ? route.webhook : config.webhook;
      if (!url || route?.mode === 'mute') return false;
      const server = servers().find(s => s.id === id);
      if (!server || server.game === 'practice') return false;
      // Never pass the raw instance name, world, logs or event details to the sender.
      const slot = Number.isInteger(server.slot) && server.slot > 0 && server.slot < 10000 ? ' ' + server.slot : '';
      const name = route?.alias || 'Server' + slot;
      const key = revision;
      let client = clients.get(url);
      if (!client) {
        const transport = createDiscord({webhook:url, fetchImpl, report:config, signal:controller.signal});
        client = {transport, queue:Promise.resolve(), pending:0};
        clients.set(url,client);
      }
      // Serialize each destination so a rate limit applies before the next send.
      if (client.pending >= 12) return false;
      client.pending++;
      const game = server.game;
      const task = client.queue.then(async () => {
        if (key !== revision) return false;
        const ok = await client.transport.notify({name,game,action,result});
        if (key !== revision) return false;
        last = {action,time:new Date().toISOString(),status:client.transport.status};
        return ok;
      });
      client.queue = task.catch(() => false);
      try { return await task; } finally { client.pending--; }
    } catch { return false; }
  }
  return Object.freeze({get enabled(){return !locked && config.enabled && available(safeStorage);}, status, save, notify});
}

module.exports = {createDiscordSettings};
