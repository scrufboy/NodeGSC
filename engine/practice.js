'use strict';
// The practice instance is a real foreground process with a tiny persistent world.
// It never opens a socket, evaluates user input or accesses an installed game.
const fs = require('node:fs');
const lines = require('node:readline').createInterface({input: process.stdin});
const file = 'practice-world.json';
let world = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file,'utf8')) : {saves:0};
function save(){
  world.saves++;
  fs.writeFileSync(file + '.new', JSON.stringify(world));
  fs.renameSync(file + '.new', file);
  console.log('World saved · revision ' + world.saves);
}
if (!fs.existsSync(file)) save();
console.log('Practice world ready · revision ' + world.saves + ' · commands: status, save, help');
lines.on('line', command => {
  switch(command.trim()) {
    case 'quit': save(); console.log('World closed'); lines.close(); process.stdin.destroy(); break;
    case 'save': save(); break;
    case 'status': console.log('Online · 0 players · revision ' + world.saves); break;
    default: console.log('Available commands: status, save, help');
  }
});
