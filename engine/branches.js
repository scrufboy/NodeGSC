'use strict';

// Only a public branch *name* is accepted, never SteamCMD flags, passwords
// or scripts. The empty string is the pre-existing stable install behavior.
function normalizeBranch(value = '') {
  if (value === '' || value === 'public') return '';
  if (typeof value !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(value) ||
      value.includes('..') || value.endsWith('.')) {
    throw new Error('Steam branch names must use 1–64 lowercase letters, digits, dots, underscores or hyphens.');
  }
  return value;
}

const validBuild = value => typeof value === 'string' && /^[1-9][0-9]{0,18}$/.test(value);

function requireData(ok) {
  if (!ok) throw new Error('Steam branch metadata could not be verified.');
}

// Parse one named KeyValues block. SteamCMD prints status chatter around
// app_info_print. Only the requested app's depots/branches section counts.
// Maps avoid object prototype keys. Ambiguous scalar or section names fail
// closed instead of guessing which copy Steam used.
function section(raw, key, lookup = false) {
  requireData(typeof raw === 'string' && raw.length <= 4194304 && !raw.includes('\0'));
  const text = raw.replace(/^\uFEFF/, '').replace(/\x1b\[[0-9;]*m/g, '');
  const target = new RegExp('^[\\t ]*"' + key + '"\\s*\\{', 'gim');
  const root = target.exec(text);
  requireData(root);
  let index = target.lastIndex;
  // A depot ID can equal its enclosing app ID. For an app_info_print
  // lookup check the boundaries of the parsed root, not every nested key.
  // Keep the independent AppState verification on its original strict path.
  const outside = part => !/[{}]|^[\t ]*"/m.test(part);
  if (lookup) requireData(outside(text.slice(0, root.index)));
  else requireData(!target.exec(text));
  const token = /\s+|\/\/[^\r\n]*|[{}]|"((?:\\.|[^"\\])*)"/y;
  let count = 0;
  function read() {
    for (;;) {
      token.lastIndex = index;
      const part = token.exec(text);
      requireData(part && ++count < 250000);
      index = token.lastIndex;
      if (part[0][0] === '"') return { value: part[1] };
      if (part[0] === '{' || part[0] === '}') return { brace: part[0] };
    }
  }
  function subtree(depth) {
    requireData(depth < 32);
    const values = new Map();
    for (;;) {
      const k = read();
      if (k.brace === '}') return values;
      requireData(k.value !== undefined);
      const v = read();
      requireData(v.brace !== '}');
      const data = v.brace === '{' ? subtree(depth + 1) : v.value;
      const name = k.value.toLowerCase();
      values.set(name, values.has(name) ? null : { name: k.value, data });
    }
  }
  const result = subtree(0);
  if (lookup) requireData(outside(text.slice(index)));
  return result;
}

function field(fields, key) {
  requireData(fields instanceof Map && fields.get(key) !== null);
  return fields.get(key)?.data;
}

// Some Windows app_info_print records contain unescaped quotes in unrelated
// descriptions. Only recover from the multiline SteamCMD layout with a
// unique root and consistently indented, balanced sections. The entire
// branches subtree must still pass the normal KeyValues grammar.
function printedBranches(raw, key) {
  requireData(typeof raw === 'string' && raw.length <= 4194304 && !raw.includes('\0'));
  const text = raw.replace(/^\uFEFF/, '').replace(/\x1b\[[0-9;]*m/g, '');
  const lines = text.split(/\r?\n/, 250000);
  requireData(lines.length < 250000);
  const start = lines.findIndex(line => /[{}]|^[\t ]*"/.test(line));
  requireData(start >= 0 && lines[start].trimEnd() === '"' + key + '"' &&
    lines[start + 1]?.trimEnd() === '{');
  const unit = /^(\t| {1,8})"/.exec(lines[start + 2])?.[1];
  requireData(unit);
  let i = start + 2;
  function child(depth, target) {
    requireData(depth < 32);
    const indent = unit.repeat(depth);
    const close = unit.repeat(depth - 1) + '}';
    let found;
    while (i < lines.length) {
      const line = lines[i++].trimEnd();
      if (line === close) return found;
      requireData(line.startsWith(indent));
      const match = /^"([^"\\]+)"(?:[ \t]+"(.*)")?$/.exec(line.slice(indent.length));
      requireData(match);
      const wanted = match[1].toLowerCase() === target;
      if (wanted) requireData(!found && match[2] === undefined);
      if (match[2] !== undefined) {
        // Never discard structural tokens or a conflicting app identifier.
        requireData(!/[{}]/.test(match[2]));
        if (depth === 1 && match[1].toLowerCase() === 'appid') requireData(match[2] === key);
        continue;
      }
      requireData(lines[i++]?.trimEnd() === indent + '{');
      const from = i;
      const nested = child(depth + 1, wanted && depth === 1 ? 'branches' : null);
      if (wanted) {
        found = depth === 1 ? nested : lines.slice(from, i - 1);
        requireData(found);
      }
    }
    requireData(false);
  }
  const branchLines = child(1, 'depots');
  requireData(branchLines && lines.slice(i).every(line => !/[{}]|^[\t ]*"/.test(line)));
  return section('"branches" {\n' + branchLines.join('\n') + '\n}', 'branches', true);
}

function parseBranches(output, appId) {
  requireData(Number.isSafeInteger(appId) && appId > 0);
  const key = String(appId);
  let app;
  try { app = section(output, key, true); } catch { /* try the strict printed layout */ }
  if (app?.has('appid')) requireData(field(app, 'appid') === key);
  const branches = app ? field(field(app, 'depots'), 'branches') : printedBranches(output, key);
  requireData(branches instanceof Map && branches.size <= 2048);
  const result = [];
  for (const entry of branches.values()) {
    requireData(entry && entry.data instanceof Map);
    const { name, data } = entry;
    if (!name) continue;
    try { normalizeBranch(name); } catch { continue; }
    if (data.has('pwdrequired') && field(data, 'pwdrequired') !== '0') continue;
    const buildId = field(data, 'buildid');
    if (validBuild(buildId)) result.push({ name, buildId });
  }
  requireData(result.some(item => item.name === 'public'));
  return result.sort((a, b) => a.name === 'public' ? -1 : b.name === 'public' ? 1 : a.name.localeCompare(b.name, 'en'));
}

function verifyManifest(output, appId, branch, expectedBuild) {
  const wanted = normalizeBranch(branch);
  const app = section(output, 'AppState');
  const buildId = field(app, 'buildid');
  requireData(field(app, 'appid') === String(appId) && field(app, 'stateflags') === '4' && validBuild(buildId));
  const target = field(app, 'targetbuildid');
  requireData(!target || target === '0' || target === buildId);
  // A matching build number alone proves nothing when two branches share
  // the same build. Require explicit opt-in for the requested named branch.
  let declared = false;
  for (const scope of ['userconfig', 'mountedconfig']) {
    const block = field(app, scope);
    if (block === undefined) continue;
    const name = field(block, 'betakey');
    if (name === undefined) continue;
    requireData(typeof name === 'string' && normalizeBranch(name) === wanted);
    declared = true;
  }
  requireData(!wanted || (declared && expectedBuild === buildId));
  return buildId;
}

module.exports = { normalizeBranch, parseBranches, verifyManifest, validBuild };
