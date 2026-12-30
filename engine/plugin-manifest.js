'use strict';

// Interpret the data-only run.args format. This is not a command runner.
// Paths, hooks, environment, raw defaults and executables never get authority
// from this parser. Only a reviewed adapter may consume the result.
const allowed = new Set(['name','ip','port','queryPort','map','maxPlayers','gslt','paramRaw','serverFiles','appId','dataDir']);
function scalar(v) {
  if (v == null) return '';
  if (Number.isSafeInteger(v)) return String(v);
  if (typeof v !== 'string' || /[\x00-\x1f]/.test(v) || v.length > 8192) throw Error('Invalid plugin argument.');
  return v;
}

function renderArgs(manifest, values) {
  const args = manifest?.run?.args ?? [];
  if (!manifest?.run || !Array.isArray(args) || args.length > 256) throw Error('Invalid argument template.');
  const read = key => Object.hasOwn(values,key) ? values[key] : undefined;
  function part(template) {
    let missing = false;
    const result = template.replace(/\{([a-zA-Z]+)(?:\+(\d{1,5}))?\}|[{}]/g, (_,key,offset) => {
      if (!allowed.has(key)) throw Error('Unknown plugin placeholder.');
      const value = scalar(read(key));
      if (!value) missing = true;
      if (!value || !offset) return value;
      if (!/^\d+$/.test(value) || Number(value) + Number(offset) > 65535) throw Error('Invalid plugin port offset.');
      return String(Number(value) + Number(offset));
    });
    return missing ? null : result;
  }
  function expand(token) {
    if (typeof token !== 'string' || !token || scalar(token).length > 2048) throw Error('Invalid plugin token.');
    if (token === '{param}' || (token === '{map}' && Array.isArray(read('map')))) {
      const list = read(token.slice(1,-1)) ?? [];
      if (!Array.isArray(list) || list.length > 128) throw Error('Expected separate plugin arguments.');
      const words = list.map(scalar);
      return words.length && words.every(Boolean) ? words : null;
    }
    let text = '', i = 0;
    // Expand once. Braces and brackets inside a value are plain text.
    for (const match of token.matchAll(/\[([^\[\]]*)\]|[\[\]]/g)) {
      if (match[1] === undefined) throw Error('Invalid optional plugin argument.');
      const prefix = part(token.slice(i, match.index));
      if (prefix === null) return null;
      text += prefix + (part(match[1]) ?? '');
      i = match.index + match[0].length;
    }
    const tail = part(token.slice(i));
    return tail === null || !(text + tail) ? null : [scalar(text + tail)];
  }
  const argv = [];
  for (const group of args) {
    const tokens = Array.isArray(group) ? group : [group];
    if (!tokens.length || tokens.length > 64) throw Error('Invalid plugin argument group.');
    const parts = tokens.map(expand);
    if (parts.every(Boolean)) argv.push(...parts.flat());
    if (argv.length > 512) throw Error('Too many plugin arguments.');
  }
  if (argv.join(' ').length > 30000) throw Error('Plugin command too long.');
  return argv;
}

module.exports = { renderArgs };
