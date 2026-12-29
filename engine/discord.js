'use strict';

// Outbound notifications only. Never accept a webhook from admin request data.
// Use the unmodified Discord URL so the hostname and path cannot be changed by
// URL normalization, credentials, redirects, proxy endpoints or query options.
const endpoint = /^https:\/\/discord\.com\/api\/(?:v10\/)?webhooks\/([1-9][0-9]{16,19})\/([A-Za-z0-9_-]{32,128})$/;
const displayName = /^[\p{L}\p{N}][\p{L}\p{N} ._'-]{0,63}$/u;
const sensitive = /\b(?:pass(?:word|phrase|wd)|credentials?|tokens?|secrets?|api.?key|private.?key|authorization|bearer|webhooks?)\b/i;
const actions = new Set([
  'create', 'edit', 'start', 'stop', 'restart', 'backup', 'restore', 'distribute',
  'install', 'update', 'exit', 'archive', 'recover',
]);
const results = new Set(['ok', 'failed']);

function createDiscord({ webhook = process.env.LWC_DISCORD_WEBHOOK, fetchImpl = globalThis.fetch } = {}) {
  const match = typeof webhook === 'string' && webhook.length <= 220 && endpoint.exec(webhook);
  const enabled = Boolean(match && BigInt(match[1]) <= 18446744073709551615n);
  let pauseUntil = 0;

  async function notify(event) {
    if (!enabled || Date.now() < pauseUntil) return false;
    try {
      // No log text, error detail, addresses, IDs, paths, arbitrary commands,
      // passwords or credentials belong in a Discord alert.
      const { name, action, result } = event;
      if (!actions.has(action) || !results.has(result) || typeof name !== 'string' ||
          name !== name.trim() || !displayName.test(name) || sensitive.test(name) ||
          name.includes(match[1]) || name.includes(match[2])) return false;

      const response = await fetchImpl(webhook + '?wait=true', {
        method: 'POST',
        redirect: 'error',
        credentials: 'omit',
        cache: 'no-store',
        signal: AbortSignal.timeout(5000),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: 'Serves-U-Right · ' + '`' + name + '`' +
            ' · ' + action + ' · ' + result,
          allowed_mentions: { parse: [] },
          flags: 4, // Suppress embeds
        }),
      });
      if (response.status === 429) {
        const seconds = Number(response.headers?.get('retry-after'));
        pauseUntil = Date.now() + (Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 60000);
      }
      // We never need the returned message object. Do not surface provider
      // errors, which may include the URL and its bearer credential.
      await response.body?.cancel();
      return response.ok === true;
    } catch {
      return false;
    }
  }

  return Object.freeze({ enabled, invalid: Boolean(webhook) && !enabled, notify });
}

module.exports = { createDiscord };
