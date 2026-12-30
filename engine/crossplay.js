'use strict';

// Kept only for the lifetime of one owned child. Never include this object in
// fleet snapshots, IPC, log history, notifications or a persistent save.
function createCrossplay(name) {
  let code = null;
  function accept(line) {
    const message = line.trim().replace(/^(?:\d{1,4}[.\/-]){2}\d{1,4}\s+\d{1,2}:\d\d:\d\d(?: [AP]M)?:?\s+/i, '');
    const active = /^Session "([^"]+)" with join code (\d{6})(?: and IP \S+)? is active with \d+ player/i.exec(message);
    if (active && active[1] === name) code = active[2];
    else if (/^(?:Created (?:new join code|PlayFab lobby)|Deactivated PlayFab lobby|(?:Failed to|Lost|Disconnected from|Error .*|Closing|Leaving) .*(?:relay|PlayFab|lobby)|PlayFab.*(?:failed|disconnected|error)|Session .* is (?:inactive|closed))/i.test(message)) code = null;
    return /join[ -]?code|connection[ -]?string|playfab|lobby|relay|(?:\d{1,3}\.){3}\d{1,3}|[0-9]{6}|[a-f0-9]{12,}/i.test(line);
  }
  return {accept, get code(){return code;}};
}
module.exports = {createCrossplay};
