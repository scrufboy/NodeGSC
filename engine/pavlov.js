'use strict';
// Standalone foreground host for the Linux-only catalogue entry. Validate
// staged files from either OS. Only start explicitly on Linux x64.
const fs=require('node:fs'), path=require('node:path');
const {spawn}=require('node:child_process');
const plugin=require('./game-ports.json').plugins.find(p=>p.code==='pavlov');
function check(folder,port=7777) {
  if(!Number.isInteger(port)||port<1024||port>65135)throw Error('Choose a game port from 1024 to 65135.');
  if(plugin.platform!=='linux'||plugin.steam!==622970||plugin.executable!=='Pavlov/Binaries/Linux/PavlovServer')
    throw Error('Check the Pavlov plugin identity.');
  if(typeof folder!=='string'||folder.startsWith('\\\\')||!path.isAbsolute(folder)||path.resolve(folder)!==folder||
    path.relative(folder,fs.realpathSync.native(folder))||!fs.lstatSync(folder).isDirectory())throw Error('Choose an absolute local folder without links.');
  const file=rel=>{
    const parts=rel.split('/');
    let current=folder;
    for(const [i,part] of parts.entries()){
      current=path.join(current,part);
      const s=fs.lstatSync(current);
      if(i<parts.length-1?!s.isDirectory():!s.isFile()||s.nlink!==1||!s.size)throw Error('Missing or linked Pavlov file.');
    }
    return current;
  };
  const bin=file(plugin.executable);
  const launcher=file('PavlovServer.sh');
  const fd=fs.openSync(bin,'r');
  try {
    const b=Buffer.alloc(20);
    if(fs.readSync(fd,b,0,b.length,0)!==b.length||b.readUInt32BE()!==0x7f454c46||b[4]!==2||b[5]!==1||b.readUInt16LE(18)!==62)
      throw Error('Expected a 64-bit Linux game binary.');
  }finally{fs.closeSync(fd);}
  const args=require('./game-ports').plan('pavlov',{port,param:[]});
  if(args.length!==2||args[0]!=='-port='+port||args[1]!=='-log')throw Error('Check the Pavlov command.');
  return {bin,launcher,args,ports:[port,port+400]};
}
function main(argv) {
  const [action,folder,port='7777']=argv;
  if(!['--check','--start'].includes(action)||argv.length>3||!/^\d{4,5}$/.test(port))
    throw Error('Use --check or --start followed by the absolute server directory and optional port.');
  const spec=check(folder,Number(port));
  if(action==='--check'){console.log('Found Linux server files. Required UDP ports '+spec.ports.join(' and ')+'.');return;}
  if(process.platform!=='linux'||process.arch!=='x64'||process.getuid()===0)
    throw Error('Run the Pavlov server on a Linux x64 game account without root privileges.');
  for(const f of [spec.bin,spec.launcher])fs.accessSync(f,fs.constants.X_OK);
  const child=spawn(spec.launcher,spec.args,{cwd:folder,shell:false,stdio:'inherit'});
  child.once('error',()=>{console.error('Cannot launch the Linux server.');process.exitCode=1;});
  child.once('exit',code=>{process.exitCode=code??1;});
}
if(require.main===module)try{main(process.argv.slice(2));}catch(e){
  console.error(e.code?'Check the local server files and permissions.':e.message);process.exitCode=1;
}
module.exports={check};
