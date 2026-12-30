'use strict';
// The SCM adapter owns stdin. No peer on the dashboard can stop the service.
const path=require('node:path');
const {createInterface}=require('node:readline');
const {serviceRoot}=require('./client.cjs');
const {bind}=require('./transport.cjs');

async function main(){
  if(process.argv.length!==3||!['--service','--console-test'].includes(process.argv[2])||
      process.versions.electron||process.platform!=='win32')throw Error();
  const fixture=process.argv[2]==='--console-test';
  const root=fixture?path.resolve(__dirname,'../../../fixture'):serviceRoot();
  let stop;
  const stopping=new Promise(resolve=>{stop=resolve;});
  const commands=createInterface({input:process.stdin,terminal:false});
  commands.on('line',line=>{if(line==='STOP'||line==='PRESHUTDOWN')stop();});
  commands.once('close',stop);
  process.once('SIGTERM',stop);
  process.once('SIGINT',stop);
  process.env.LWC_VALHEIM_CONPTY='1';
  // Acquire the exclusive endpoint before any ownership or startup pass.
  const socket=await bind(root);
  let manager;
  try{
    manager=await require('./runtime.cjs').runtime(root,{fixture});
    socket.activate(manager.dispatch);
    process.stdout.write('READY\n');
    const startup=manager.startup().catch(()=>{});
    await stopping;
    process.stdout.write('STOPPING\n');
    await manager.close();
    await startup;
  }finally{
    await socket.close();
    commands.close();
    process.stdin.destroy();
  }
  process.stdout.write('STOPPED\n');
}
if(require.main===module)main().catch(()=>{
  process.exitCode=1;
  process.stdout.write('ERROR\n',()=>process.exit(1));
});
