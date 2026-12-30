'use strict';

// Read installed plugin metadata only. Never load a plugin assembly, run C#,
// import a config, or expose a source path or raw declaration to the renderer.
const fs = require('node:fs/promises');
const path = require('node:path').win32;
const { createHash } = require('node:crypto');
const CODE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/;
const unsafe = /(?:https?|www\.|password|credential|apikey|token|secret|webhook|authkey|[a-z]:[\\/])/i;

function number(value, max) {
  if (typeof value !== 'string' || !/^\d{1,10}$/.test(value)) return null;
  const n = Number(value);
  return n > 0 && n <= max ? n : null;
}

// These are hints for a developer reviewing a port. They never become a
// process path or an input to SteamCMD. Relative paths only, no shell tools.
function executable(value) {
  if (!value || value.length > 200 || unsafe.test(value) || /\s[-/]/.test(value)) return null;
  const parts = value.replace(/\\+/g, '/').split('/');
  if (parts.length > 10 || !parts.every(p =>
    /^[a-z0-9_][a-z0-9_. -]{0,90}$/i.test(p) && !/[ .]$/.test(p) &&
    !/^(?:nul|prn|con|aux|com[0-9]|lpt[0-9])(?:\.|$)/i.test(p))) return null;
  const file = parts.at(-1);
  if (!/\.(exe|jar)$/i.test(file) ||
      /^(?:cmd|powershell|pwsh|cscript|wscript|mshta|regsvr32|msiexec|rundll32)\.exe$/i.test(file)) return null;
  return parts.join('/');
}

function lifecycle(text) {
  // Only count recognized, declared methods. Drop comments and strings so a
  // launch argument, README excerpt or commented-out method cannot add a hook.
  const code = text.replace(/\/\/[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)|@"(?:""|[^"])*"|"(?:\\.|[^"\\])*"/g, ' ');
  const methods = /\b(?:public|internal|protected|private)\s+(?:(?:async|override|static|virtual|sealed|new)\s+){0,6}[\w.?<>\[\],]{1,90}\s+(\w{1,100})\s*\(/gi;
  const groups = new Map([
    ['start', 'Launch'], ['stop', 'Shutdown'], ['install', 'Install'],
    ['update', 'Update'], ['createservercfg', 'Settings'], ['isinstallvalid', 'Validation'],
  ]);
  const hooks = new Set();
  let hookCount = 0;
  let patchCount = 0;
  for (const match of code.matchAll(methods)) {
    const key = match[1].toLowerCase();
    if (groups.has(key)) hooks.add(groups.get(key));
    else if (/patch|inject|^modify|^apply|^fix|^merge|^update.+mod|^install.+api|^updatemods/.test(key)) {
      hooks.add('Patch or mod helper');
      patchCount++;
    } else continue;
    hookCount++;
  }
  return { hooks: Array.from(hooks), hookCount, patchCount };
}

// Project only explicit, literal CustomServerSetting declarations. Do not
// infer types from defaults, evaluate expressions or forward option values.
const settingTypes = new Map([
  ['string', 'Text'], ['text', 'Text'], ['textbox', 'Text'],
  ['bool', 'Boolean'], ['boolean', 'Boolean'], ['checkbox', 'Boolean'], ['toggle', 'Boolean'],
  ['int', 'Integer'], ['integer', 'Integer'], ['int32', 'Integer'], ['uint', 'Integer'],
  ['float', 'Number'], ['double', 'Number'], ['decimal', 'Number'], ['number', 'Number'], ['numeric', 'Number'],
  ['dropdown', 'Dropdown'], ['select', 'Dropdown'], ['choice', 'Dropdown'], ['combobox', 'Dropdown'],
]);

function settingHints(text) {
  if (!text.includes('CustomServerSetting')) return [];
  const settings = new Map();
  // Consume comments, quoted text and nested initializer values as units.
  // Ignore unsupported raw strings rather than treating their content as code.
  if (text.includes('"""')) return [];
  const tokens = /\/\/[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)|@"(?:""|[^"])*(?:"|$)|"(?:\\[\s\S]|[^"\\])*(?:"|$)|'(?:\\[\s\S]|[^'\\])*(?:'|$)|\bnew\s+(?:[\w]+\.){0,6}CustomServerSetting\b|\w+|\S/g;
  let active = false, depth = 0, part = [], position = 0;
  let first = null, type = null, name = null, key = null;
  const append = () => {
    const field = part.join('');
    const named = /^(key|name|settingname|displayname|type|valuetype|settingtype|inputtype|controltype)[:=](.+)$/i.exec(field);
    const prop = named?.[1].toLowerCase();
    const value = named?.[2] || field;
    const label = /^@?"([a-z][a-z0-9 _.-]{0,47})"$/i.exec(value)?.[1];
    const kind = /^(?:\w+\.){0,6}([a-z][a-z0-9]{0,23})$/i.exec(value)?.[1] || label;
    if (prop === 'key') key = label || '';
    else if (prop === 'name' || prop === 'settingname') name = label || '';
    else if (prop === 'displayname') name ??= label || '';
    else if (prop?.endsWith('type')) type = settingTypes.get(kind?.toLowerCase());
    else if (!position && !prop) first = label;
    else if (position === 1 && first && !prop && /^(?:\w+\.)*\w*Type\.\w+$/.test(value)) {
      name ??= first;
      type ??= settingTypes.get(kind?.toLowerCase());
    }
    position++;
    part = [];
  };
  for (const [token] of text.matchAll(tokens)) {
    if (token.startsWith('//') || token.startsWith('/*')) continue;
    if (!active) {
      if (!/^new\s/.test(token)) continue;
      active = true;
      continue;
    }
    if (/^[({\[]$/.test(token)) {
      if (depth++ === 1) part.push('?');
    } else if (/^[)}\]]$/.test(token) && depth) {
      if (--depth) continue;
      append();
      if (token === ')' && !type) continue;
      const label = key ?? name;
      if (type && label && !unsafe.test(label) && !/(?:pass(?:wd|phrase)?|api[_. -]?key|private[_. -]?key|bearer|\.{2}|[a-f0-9]{20})/i.test(label)) {
        const id = label.toLowerCase();
        if (!settings.has(id)) settings.set(id, { name: label, type });
        else if (settings.get(id)?.type !== type) settings.set(id, null);
        if (settings.size >= 64) break;
      }
      active = false;
    } else if (!depth || token === ';') {
      active = false;
      depth = 0;
    } else if (depth === 1 && token === ',') append();
    else if (depth === 1 && part.length < 20) part.push(token.length <= 64 ? token : '?');
    if (!active) {
      part = [];
      position = 0;
      first = type = name = key = null;
    }
  }
  return Array.from(settings.values()).filter(Boolean);
}

function metadata(code, text, warnings) {
  // Consume comments and unrelated strings as tokens. Match simple C# fields,
  // expression-bodied properties, initializers and literal getters only.
  const declarations = /\/\/[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)|@"(?:""|[^"])*"|"(?:\\.|[^"\\])*"|\b(?:public|private|protected|internal)\s+(?:(?:static|override|readonly|const|virtual|new|sealed)\s+){0,6}(?:string|u?int|int32|uint32|ushort|bool|boolean)\s+(FullName|AppId|SteamAppId|Maxplayers|Port|QueryPort|StartPath|LoginAnonymous|Platforms?|OperatingSystem)\s*(?:=>?|{\s*get\s*{\s*return\s+|{\s*get\s*;\s*(?:set\s*;\s*)?}\s*=)\s*(?:@?"([^"\r\n]{0,280})"|(\d{1,10}|true|false))\s*;/gi;
  const fields = new Map();
  for (const match of text.matchAll(declarations)) {
    if (!match[1]) continue;
    const key = match[1].toLowerCase();
    const value = (match[2] ?? match[3]).trim();
    fields.set(key, fields.has(key) && fields.get(key) !== value ? null : value);
  }
  if (!fields.has('fullname') && !(fields.has('port') && fields.has('maxplayers'))) return null;
  const raw = (fields.get('fullname') || '').replace(/\s*\([A-Za-z0-9_-]+\.cs\)\s*$/i, '').trim();
  const name = /^[\p{L}\p{N}][\p{L}\p{N} ._()':,™®&!+\-–\[\]]{0,99}$/u.test(raw) &&
    !unsafe.test(raw) && !/\s--?\w/.test(raw) ? raw : code;
  // A branch selector occasionally follows the numeric ID. Drop the entire
  // suffix, including every install option. Never equate GameId with AppId.
  const app = fields.get('appid') ?? fields.get('steamappid');
  const appId = number(/^(\d{1,10})(?=\s|$)/.exec(app || '')?.[1], 4294967295);
  const steamOptions = Boolean(appId && /^\d+\s+\S/.test(app));
  const anonymous = fields.get('loginanonymous')?.toLowerCase();
  const steamAnonymous = anonymous === 'true' ? true : anonymous === 'false' ? false : null;
  const executableHint = executable(fields.get('startpath'));
  const behavior = lifecycle(text);
  // A matching adapter is a separate implementation, never a trust decision.
  // Strict profile keys route the two Valheim variants separately.
  const customSettings = settingHints(text);
  const nativeAdapter = !warnings.length && (
    (/^valheim(?:crossplay)?$/i.test(code) && appId === 896660 && /^valheim_server\.exe$/i.test(executableHint)) ||
    (/^projectzomboid42$/i.test(code) && appId === 380870 && /^jre64\/bin\/java\.exe$/i.test(executableHint)));
  const migration = nativeAdapter ? 'Node adapter' :
    !appId ? 'Custom installer' :
    steamAnonymous === false ? 'Steam login required' :
    behavior.hookCount || customSettings.length || warnings.length || steamOptions || !executableHint || steamAnonymous !== true ? 'Custom behavior' :
    'Launch review';
  const platforms = [];
  const labels = fields.get('platforms') || fields.get('platform') || fields.get('operatingsystem') || '';
  for (const label of labels.toLowerCase().split(/[\s,;|/]+/)) {
    const os = { win32: 'Windows', win64: 'Windows', windows: 'Windows', linux: 'Linux', macos: 'macOS' };
    if (Object.hasOwn(os, label) && !platforms.includes(os[label])) platforms.push(os[label]);
  }
  return {
    id: 'local-' + createHash('sha256').update(code.toLowerCase()).digest('hex').slice(0, 20),
    name, code, appId, platforms, customSettings, warnings,
    executableHint, steamAnonymous, steamOptions, nativeAdapter, migration, ...behavior,
    queryPort: number(fields.get('queryport'), 65535),
    defaultPort: number(fields.get('port'), 65535),
    defaultSlots: number(fields.get('maxplayers'), 65535),
    source: 'plugin',
    description: 'Installed WindowsGSM plugin · ' + code + ' · ' + migration + '.',
  };
}

async function physical(item, folder) {
  const stat = await fs.lstat(item);
  if (folder ? !stat.isDirectory() : !stat.isFile() || stat.nlink !== 1 || stat.size > 2097152) return false;
  return !stat.isSymbolicLink() && !path.relative(item, await fs.realpath(item));
}

function candidate(name) {
  const stem = name.replace(/\.cs$/i, '').replace(/_v\d{1,8}(?:[._-]\d{1,8}){1,3}$/i,
    suffix => suffix.replace(/\./g, '_'));
  return /\.cs$/i.test(name) && CODE.test(stem) && !unsafe.test(stem) ? stem : null;
}

function chooseSource(folder, contents) {
  const files = contents.filter(f => /\.cs$/i.test(f.name));
  const base = name => name.toLowerCase().replace(/_v\d{1,8}(?:[._-]\d{1,8}){0,3}\.cs$/, '.cs');
  const exact = files.filter(f => f.name.toLowerCase() === folder.toLowerCase());
  const matches = exact.length ? exact : files.filter(f => base(f.name) === base(folder));
  // Preserve the existing single-file fallback for variant folders. Never
  // guess which of several similarly versioned scripts is authoritative.
  const versioned = base(folder) !== folder.toLowerCase();
  const options = matches.length || versioned ? matches : files;
  if (options.length !== 1) return { reason: options.length ? 'ambiguous-file' : 'missing-file' };
  const [file] = options;
  if (!file.isFile() || !candidate(file.name)) {
    return { reason: 'unsafe-file' };
  }
  return { file: file.name, warnings: exact.length ? [] : ['folder-name-mismatch'] };
}

async function readCatalogReport(root) {
  const collected = new Map();
  const diagnostics = [];
  const rejected = (code, reason) => diagnostics.push({ code, reason });
  const empty = reason => ({ rows: [], diagnostics: [{ code: null, reason }] });
  // The trusted main process supplies the approved local plugin root. This is
  // never a path from plugin text, a renderer request, or a shell argument.
  if (typeof root !== 'string' || !/^[A-Za-z]:[\\/]/.test(root) ||
      /[<>:"|?*\x00-\x1f]/.test(root.slice(2)) || root.split(/[\\/]/).includes('..')) return empty('invalid-root');
  root = path.normalize(root);
  if (root === path.parse(root).root) return empty('invalid-root');
  // The built-in list is compiled into the manager. Never infer its count
  // from plugin folders, inspect a binary, or add guessed game definitions.
  try {
    if (!await physical(root, true)) return empty('unavailable-root');
    const entries = await fs.readdir(root, { withFileTypes: true });
    for (const entry of entries) {
      if (!/\.cs$/i.test(entry.name)) continue;
      const code = candidate(entry.name);
      if (!code) {
        rejected(null, 'invalid-name');
        continue;
      }
      try {
        const item = path.join(root, entry.name);
        let file = item;
        let warnings = [];
        if (entry.isDirectory()) {
          if (!await physical(item, true)) {
            rejected(code, 'unsafe-folder');
            continue;
          }
          const chosen = chooseSource(entry.name, await fs.readdir(item, { withFileTypes: true }));
          if (chosen.reason) {
            rejected(code, chosen.reason);
            continue;
          }
          file = path.join(item, chosen.file);
          warnings = chosen.warnings;
        } else if (!entry.isFile()) {
          rejected(code, 'unsafe-file');
          continue;
        }
        if (!await physical(file, false)) {
          rejected(code, 'unsafe-file');
          continue;
        }
        const bytes = await fs.readFile(file);
        const encoding = bytes[0] === 255 && bytes[1] === 254 ? 'utf16le' : 'utf8';
        const record = metadata(code, bytes.toString(encoding), warnings);
        if (!record) rejected(code, 'invalid-metadata');
        else if (collected.has(record.id)) rejected(code, 'duplicate-plugin');
        else collected.set(record.id, record);
      } catch {
        // One removed, malformed or inaccessible plugin must not hide others.
        rejected(code, 'unreadable');
      }
    }
  } catch {
    return empty('unavailable-root');
  }
  const list = Array.from(collected.values());
  const counts = new Map();
  for (const item of list) {
    const key = item.name.toLowerCase();
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  for (const item of list) {
    if (counts.get(item.name.toLowerCase()) > 1) item.name += ' (' + item.code + ')';
  }
  const rows = list.sort((a, b) => a.name.localeCompare(b.name, 'en') || a.code.localeCompare(b.code, 'en'));
  return { rows, diagnostics };
}

async function readCatalog(root) {
  return (await readCatalogReport(root)).rows;
}

module.exports = { readCatalog, readCatalogReport };
