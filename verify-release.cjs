'use strict';

// Release from reviewed, committed source only. Do not stage a running installation.
const fs = require('node:fs');
const {createHash} = require('node:crypto');
const {execFileSync} = require('node:child_process');
const path = require('node:path');
const root = __dirname;
const git = args => execFileSync('git',args,{cwd:root,encoding:'utf8',maxBuffer:16*1024*1024});
const check = (ok,reason) => { if (!ok) throw Error(reason); };
const inventory = 'public-source.sha256';
function verify() {
  const approved = new Map();
  for (const line of fs.readFileSync(path.join(root,inventory),'utf8').trimEnd().split(/\r?\n/)) {
    const row = /^([a-f0-9]{64})  ([\w.\/-]+)$/.exec(line);
    check(row && !row[2].split('/').some(p=>!p||p==='.'||p==='..') && !approved.has(row[2]),'Invalid release inventory');
    approved.set(row[2],row[1]);
  }
  const files = git(['ls-files','--stage','-z']).split('\0').filter(Boolean);
  check(files.length===approved.size+1,'Unexpected file count. Review staged files before release.');
  for(const entry of files){
    const m = /^100644 [a-f0-9]+ 0\t(.+)$/.exec(entry);
    check(m,'Only ordinary files may be released');
    const file = m[1];
    if(file===inventory)continue;
    check(approved.has(file),'Unreviewed source file');
    const source=path.join(root,file),stat=fs.lstatSync(source);
    check(stat.isFile() && stat.nlink===1 && !path.relative(source,fs.realpathSync.native(source)), 'Linked file');
    const data=fs.readFileSync(source);
    check(createHash('sha256').update(data).digest('hex')===approved.get(file),'Review changed source before release: '+file);
  }
  check(!git(['status','--porcelain','--untracked-files=no']).trim(),'Commit reviewed changes before packaging');
  console.log('Verified '+approved.size+' public files and the release inventory.');
}
verify();
