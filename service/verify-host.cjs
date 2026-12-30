'use strict';
// Run only on the dedicated console fixture produced by Stage-Service.ps1.
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {createInterface}=require('node:readline');
const path=require('node:path'),fs=require('node:fs');
const assert=require('node:assert/strict');
const {setTimeout:delay}=require('node:timers/promises');
async function verify(){
  const stage=path.resolve(process.argv[2]);
  assert(/^service-stage-[a-f0-9]{32}$/.test(path.basename(stage))&&fs.realpathSync.native(stage)===stage);
  const root=path.join(stage,'fixture'),out=path.join(stage,'payload');
  assert(!fs.existsSync(path.join(root,'fleet','fleet.json')),'Fixture already used');
  const {client,connection}=require(path.join(out,'program','service','client.cjs'));
  const call=client(root);
  const fleet=()=>call('fleet');
  const profile={game:'practice',name:'Isolated fixture',port:27015,slots:8,world:'Fixture',backupOnStop:true,autoStart:true};
  let id;
  for(const op of ['PRESHUTDOWN','STOP']){
    const proc=spawn(path.join(out,'host','NodeGSC.ServiceHost.exe'),['--console-test'],{
      cwd:out,windowsHide:true,env:{...process.env,DOTNET_ROOT_X64:path.join(out,'dotnet'),NODE_PATH:''},stdio:['pipe','pipe','pipe']
    });
    proc.stderr.resume();
    const exit=once(proc,'exit');
    const lines=createInterface({input:proc.stdout,crlfDelay:Infinity});
    const seen=[];lines.on('line',l=>seen.push(l));
    try{
      for(let i=0;i<250&&!seen.length&&proc.exitCode===null;i++)await delay(100);
      assert.equal(seen[0],'READY','Host did not announce READY');
      const initial=await fleet();
      assert.equal(initial.service,true);
      assert.equal(initial.live,false);
      if(!id){
        const {ca,port}=connection(root);
        const evidence=await new Promise((resolve,reject)=>{
          const req=require('node:https').request({host:'127.0.0.1',port,ca,agent:false,
            path:'/v1/control',headers:{'Content-Type':'application/json'},method:'POST'},res=>{res.resume();resolve(res.statusCode);});
          req.on('error',reject);req.end('{}');
        });
        assert.equal(evidence,403);
        await assert.rejects(call('exit'));
        ({id}=await call('action',{action:'create',...profile}));
        await call('action',{action:'start',id});
      }
      let row;
      for(let n=0;n<100;n++){
        row=(await fleet()).servers[0];if(row.running&&!row.task)break;
        await delay(100);
      }
      assert(row.running&&row.id===id&&row.pid);
      if(op==='STOP')assert.equal((await call('detail',id)).backups.length,1);
      const reopened=client(root);
      assert.equal((await reopened('fleet')).servers[0].pid,row.pid);
      await delay(350);
      proc.stdin.end(op+'\n');
      const [code]=await exit;
      assert.deepEqual(seen,['READY','STOPPING','STOPPED']);
      assert.equal(code,0);
      const saved=JSON.parse(fs.readFileSync(path.join(root,'fleet','fleet.json')));
      assert(saved.servers[0].latest && saved.servers[0].latestZip);
      assert(!fs.existsSync(path.join(root,'fleet','instances',id,'.lwc-process.lock')));
      console.log('PASS',op,'with real host, authenticated reconnect, graceful save and ZIP');
    }finally{proc.stdin.end();}
  }
}
verify().catch(e=>{console.error(e.name,e.code||'',e.message?.slice(0,155));process.exitCode=1;});
