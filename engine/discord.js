'use strict';

// Outbound webhook transport only. Validate the original string before URL
// normalization can strip control characters, credentials or path segments.
const endpoint = /^https:\/\/discord\.com\/api\/(?:v10\/)?webhooks\/([1-9][0-9]{16,19})\/([A-Za-z0-9_-]{32,128})$/;
const displayName = /^[\p{L}\p{N}][\p{L}\p{N} ._'-]{0,63}$/u;
const sensitive = /(?:pass(?:word|phrase|wd)|credentials?|tokens?|secrets?|api.?key|private.?key|authorization|bearer|webhooks?|join.?code|invite.?code|\d{5}|[a-z0-9_-]{30}|\w\.\w)/i;
const labels = Object.freeze({
  start:'Start', ready:'Ready', stop:'Stop', restart:'Restart', exit:'Unexpected exit',
  backup:'Backup', restore:'Restore', install:'Install', update:'Update', distribute:'Copy game files',
  mods:'Mod sync', modsAvailable:'Mod updates available',
  create:'Create server', edit:'Edit settings', policy:'Maintenance policy',
  archive:'Archive', recover:'Recover',
});
const results = Object.freeze({ok:'Confirmed', failed:'Failed', skipped:'Skipped'});
const games = Object.freeze({valheim:'Valheim', 'valheim-crossplay':'Valheim Crossplay', zomboid:'Project Zomboid', unturned:'Unturned'});

function validWebhook(url) {
  const match = typeof url === 'string' && url.length <= 220 && endpoint.exec(url);
  return Boolean(match && BigInt(match[1]) <= 18446744073709551615n);
}

function publicText(value, max, template = false) {
  if (typeof value !== 'string' || !value || value !== value.trim() || value.length > max) return false;
  const literal = template ? value.replace(/\{(?:server|event|game|result)\}/g, 'Field') : value;
  return /^[\p{L}\p{N} .,'!()·•|–—:-]+$/u.test(literal) && !sensitive.test(literal);
}

function message(report, event, match) {
  const {name, action, result} = event;
  if (!Object.hasOwn(labels, action) || !Object.hasOwn(results, result) ||
      typeof action !== 'string' || typeof result !== 'string' || typeof name !== 'string' ||
      name.includes(match[1]) || name.includes(match[2]) || sensitive.test(name)) return;
  const allowed_mentions = {parse:[]};
  if (!report) {
    if (name !== name.trim() || !displayName.test(name)) return;
    return {
      content:'Serves-U-Right · `' + name + '` · ' + action + ' · ' + result,
      allowed_mentions, flags:4,
    };
  }
  const {sender,brand,titles} = report;
  const template = titles[action];
  if (!publicText(name, 40) || !publicText(sender, 32) || !publicText(brand, 48) ||
      !publicText(template, 86, true)) return;
  const game = Object.hasOwn(games,event.game) ? games[event.game] : 'Dedicated server';
  const values = {server:name, event:labels[action], game, result:results[result]};
  const title = template.replace(/\{(server|event|game|result)\}/g, (_,field) => values[field]);
  if (title.length > 256) return;
  return {username:sender, allowed_mentions, embeds:[{
    title, color:result === 'failed' ? 0xe16a70 : result === 'skipped' ? 0xe1ae60 : 0x51c59f,
    description:[name,game,labels[action],results[result]].join(' · '),
    footer:{text:brand}, timestamp:new Date().toISOString(),
  }]};
}

function createDiscord({webhook = process.env.LWC_DISCORD_WEBHOOK, fetchImpl = globalThis.fetch,
  report, signal} = {}) {
  const enabled = validWebhook(webhook);
  const match = enabled && endpoint.exec(webhook);
  let pauseUntil = 0, status = 'idle';

  async function notify(event) {
    if (!enabled || signal?.aborted || Date.now() < pauseUntil) return false;
    try {
      const body = message(report, event, match);
      if (!body) return false;
      const timeout = AbortSignal.timeout(5000);
      const response = await fetchImpl(webhook + '?wait=true', {
        method:'POST', redirect:'error', credentials:'omit', cache:'no-store',
        signal:signal ? AbortSignal.any([signal,timeout]) : timeout,
        headers:{'Content-Type':'application/json'}, body:JSON.stringify(body),
      });
      status = response.ok === true ? 'sent' : 'failed';
      if (response.status === 429) {
        const seconds = Number(response.headers?.get('retry-after'));
        pauseUntil = Date.now() + (Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 60000);
        status = 'limited';
      } else if ([401,403,404].includes(response.status)) {
        pauseUntil = Infinity;
        status = 'rejected';
      }
      // Never expose provider errors, request headers or response bodies.
      await response.body?.cancel();
      return status === 'sent';
    } catch {
      status = 'failed';
      return false;
    }
  }
  return Object.freeze({enabled, invalid:Boolean(webhook) && !enabled, notify, get status(){return status;}});
}

module.exports = {createDiscord, validWebhook, publicText, labels, results, games};
