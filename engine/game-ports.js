'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { renderArgs } = require('./plugin-manifest');
const { definitions,complete } = require('./plugin-games');
const { plugins } = require('./game-ports.json');
const byCode = new Map(plugins.map(p => [p.code, p]));
const byProfile = new Map(plugins.filter(p => p.target).map(p => [p.target,p]));
if (byCode.size !== plugins.length) throw Error('Duplicate game plugin.');

function plan(code, fields = {}) {
  const p = byCode.get(code);
  if (!p) throw Error('Unknown game plugin.');
  const values = {port:p.port, queryPort:p.query, maxPlayers:p.slots, map:p.map, appId:p.steam,
    name:'Local server', serverFiles:'game', dataDir:'data', ip:'127.0.0.1', param:[], ...fields};
  return renderArgs({run:{args:p.recipe}}, values);
}

// Each plugin resolves to one reviewed built-in edition, or to file checks
// and launch previews only. Never select an executable from renderer input.
function catalogue(bundled) {
  return plugins.map(p => {
    const base = bundled.find(b => b.code === p.target && b.appId === p.steam);
    if (p.target && !base?.adapter) throw Error('Profile mismatch for ' + p.code);
    const attended = definitions.find(d=>d.pluginCode===p.code);
    const issues = [];
    if (p.code==='hivepzbeta') issues.push('Uses the managed Build 42 runtime. Select the appropriate Steam branch when creating the server.');
    if (p.needsWork) issues.push('Upstream flagged this plugin for review.');
    if (p.platform !== 'win32') issues.push('Linux host only. Use the Pavlov runner from the source package. Reserve the game port and its offset of 400.');
    if (!p.executable) issues.push('The original executable was a placeholder.');
    if (p.hook) issues.push('Prepare the files locally. Third-party installation scripts are disabled.');
    if (p.sourceSteam && p.sourceSteam !== p.steam) issues.push('Using the local profile instead of the published app ID ' + p.sourceSteam + '.');
    if (!p.recipe.length) issues.push('No command-line template supplied. Check the server configuration.');
    if (!base && !attended && p.platform==='win32') issues.push('No managed launch yet. Verify files and review the launch plan.');
    return {
      id:'port-'+p.code, source:'port', code:p.code, name:p.name, appId:p.steam,
      adapter:base?.adapter ?? attended?.id ?? null, executableHint:p.executable, steamLookup:!!p.steam,
      defaultPort:p.port, queryPort:p.query, defaultSlots:p.slots, version:p.version,
      author:p.author, install:p.install==='steam'?'SteamCMD':'Prepared folder', issues,
      migration:base?'Managed profile':attended?'Attended Windows server':'File checks and preview', variants:[...p.variants],
      preview:plan(p.code), configs:[...p.configs], stop:p.stop || 'Check server instructions',
    };
  }).sort((a,b) => a.name.localeCompare(b.name));
}

function branchEntry(code, appId) {
  const p = byCode.get(code);
  if (!p || !Number.isSafeInteger(appId) || appId < 1 || appId !== p.steam) return null;
  return { code, appId };
}

// The chooser supplies the directory. No writes, file execution or reading
// configuration contents. Refuse path redirects at every component.
function inspect(folder, code) {
  const p = byCode.get(code);
  const failed = detail => ({ready:false,detail});
  if (!p?.executable) return failed('No server executable specified.');
  try {
    if (code==='pavlov') {
      const {ports}=require('./pavlov').check(folder);
      return {ready:true,detail:'Found the Linux server and launcher. UDP ports '+ports.join(' and ')+'.'};
    }
    if (!path.isAbsolute(folder) || folder.startsWith('\\\\') || path.resolve(folder)!==folder ||
        path.relative(folder,fs.realpathSync.native(folder)) || !fs.lstatSync(folder).isDirectory()) return failed('Choose a local folder without links.');
    function regular(file) {
      const parts = file.split('/');
      let current = folder;
      for (const part of parts) {
        if (!/^[a-z0-9_][a-z0-9_ .-]*$/i.test(part) || /[. ]$/.test(part)) return false;
        current = path.join(current,part);
        const stat = fs.lstatSync(current,{throwIfNoEntry:false});
        if (!stat || stat.isSymbolicLink()) return false;
        if (current === path.join(folder,...parts)) return stat.isFile() && stat.nlink === 1 && stat.size > 0;
        if (!stat.isDirectory()) return false;
      }
      return false;
    }
    if (!regular(p.executable)) return failed('Missing, empty or linked file · ' + p.executable);
    const missing = p.configs.filter(f => !regular(f));
    const note = missing.length ? ' Config files absent or linked · ' + missing.join(', ') : '';
    const attended=definitions.find(d=>d.pluginCode===p.code);
    if (attended && !complete(folder,attended)) return failed('Check the Windows executable, runtime and game requirements.'+note);
    if (p.target) {
      const {profiles}=require('./games');
      const game=profiles.find(g=>g.code===p.target && g.appId===p.steam);
      if (game && !require('./adapters').complete(folder,game)) return failed('Found the executable. Required game files are missing or incompatible.'+note);
    }
    return {ready:true, detail:'Found '+p.executable+'. No process was started.'+note};
  } catch { return failed('Cannot verify that folder. Check local access and file types.'); }
}

function forProfile(code) { return byProfile.get(code)?.code ?? null; }
module.exports = { plan, catalogue, branchEntry, inspect, forProfile };
