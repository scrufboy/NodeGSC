'use strict';

// Declarative catalogue records can select a reviewed implementation by exact
// code and app ID only. No plugin source, paths or caller arguments execute.
const catalogue = require('./builtins.json');
const providers = [require('./source-games'),require('./minecraft-games'),require('./dedicated-games'),require('./hosting-games'),require('./sandbox-games'),require('./world-games'),require('./classic-games'),require('./attended-games'),require('./legacy-games'),require('./survival-games'),require('./licensed-games'),require('./tactical-games'),require('./frontier-games'),require('./strategy-games'),require('./arena-games')];
const implementations = new Map();
const definitions = [];
for (const provider of providers) {
  for (const item of provider.definitions) {
    const identity = catalogue.find(row => row.code === item.code);
    if (!identity || identity.appId !== item.appId || implementations.has(item.id) ||
        item.id !== item.code.toLowerCase() || !/^[a-z0-9_-]+$/.test(item.id) ||
        (!Number.isSafeInteger(item.appId) && !item.manual) ||
        !['conpty','stdin','window','operator'].includes(item.shutdown?.win32) ||
        !item.executable?.win32?.split('/').every(p=>/^[a-z0-9_][a-z0-9_ .-]*$/i.test(p)&&!/[ .]$/.test(p))) {
      throw Error('Check the Windows adapter for ' + item.code);
    }
    const def = Object.freeze({
      ...item, storage:'installation',
      transport: item.transport || (['source','goldsrc'].includes(item.family) ? 'both' : 'udp'),
      portSpan: item.portSpan || 2, experimental: true,
    });
    if (!Number.isInteger(def.portSpan) || def.portSpan<2 || def.portSpan>16 ||
        !['udp','tcp','both'].includes(def.transport) ||
        !['installation','data'].includes(def.storage)) throw Error('Invalid Windows adapter settings.');
    definitions.push(def);
    implementations.set(def.id, { provider, def });
  }
}

function complete(folder, game) {
  if(game.pluginCode)return require('./plugin-games').complete(folder,game);
  const row=implementations.get(game.id);
  if (!row || row.def.appId!==game.appId || row.def.code!==game.code) return false;
  try { return row.provider.complete(folder,row.def)===true; } catch { return false; }
}
async function launch(options, game) {
  if(game.pluginCode)return require('./plugin-games').launch(options,game);
  const row=implementations.get(game.id);
  if (!row || !complete(options.cwd,game)) throw Error('Game files missing or incompatible with this profile.');
  return row.provider.launch(options,row.def);
}
module.exports = { definitions:Object.freeze(definitions), complete, launch };
