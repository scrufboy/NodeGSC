'use strict';

// Real host + local Node + a synthetic line protocol. Never call the SCM,
// open a game directory, read a profile or install a service.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {spawn} = require('node:child_process');
const out = path.resolve(__dirname,'../../../obj/service-host');
const base = 'NodeGSC.ServiceHost';

test('framework-dependent service host console fixtures', {skip:process.platform!=='win32'}, async t=>{
  assert.equal(process.arch,'x64');
  assert.equal(path.basename(process.execPath).toLowerCase(),'node.exe');
  const root = await fs.mkdtemp(path.join(out,'host fixture-'));
  const identity = await fs.lstat(root,{bigint:true});
  t.after(async()=>{
    const current = await fs.lstat(root,{bigint:true});
    assert.equal(path.dirname(root),out);
    assert.match(path.basename(root),/^host fixture-[A-Za-z0-9]{6}$/);
    assert.ok(!current.isSymbolicLink() && current.ino===identity.ino && current.dev===identity.dev);
    await fs.rm(root,{recursive:true,maxRetries:3});
  });
  const host = path.join(root,'host'), program=path.join(root,'program');
  const daemon=path.join(program,'service','daemon.cjs');
  await fs.mkdir(host);
  await fs.mkdir(path.dirname(daemon),{recursive:true});
  for(const ext of ['.exe','.dll','.deps.json','.runtimeconfig.json']){
    await fs.copyFile(path.join(out,'host',base+ext),path.join(host,base+ext));
  }
  await fs.copyFile(process.execPath,path.join(program,'node.exe'));
  async function run(script,request='STOP\n',args=['--console-test']){
    if(script!==null)await fs.writeFile(daemon,
      "setTimeout(()=>process.exit(96),10000).unref();\n"+script);
    const child=spawn(path.join(host,base+'.exe'),args,{
      cwd:root,windowsHide:true,shell:false,
      env:{...process.env,NODE_PATH:'sensitive',NODE_OPTIONS:'--bad-option',HOST_TEST_SECRET:'sensitive'}
    });
    let output='',errors='',sent=false;
    child.stdout.setEncoding('utf8');
    child.stdout.on('data',chunk=>{
      output+=chunk;
      if(!sent&&output.includes('READY')){
        sent=true;
        child.stdin.end(request);
      }
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data',chunk=>{errors+=chunk;});
    child.stdin.on('error',()=>{});
    const code=await new Promise((resolve,reject)=>{
      child.on('error',reject);
      child.on('close',resolve);
    });
    assert.doesNotMatch(output+errors,/sensitive|fixture-|NodeGSC\.ServiceHost/);
    return {code,lines:output.trim().split(/\r?\n/)};
  }
  const good=expected=>[
    "const path=require('node:path');",
    "const env=process.env;",
    "if(process.argv.length!==3||process.argv[2]!=='--console-test'||process.cwd()!==path.dirname(__dirname))process.exit(41);",
    "if(env.NODE_PATH||env.NODE_OPTIONS||env.HOST_TEST_SECRET||!env.ProgramData||!env.SystemRoot||!env.Path.toLowerCase().includes('system32'))process.exit(42);",
    "process.stderr.write('sensitive'.repeat(16000));",
    "process.stdout.write('sensitive'.repeat(16000)+'READY\\nREA');",
    "process.stdout.write('DY\\r\\n');",
    "const lines=require('node:readline').createInterface({input:process.stdin});",
    "lines.once('line',line=>{",
    " if(line!=='"+expected+"')process.exit(43);",
    " process.stdout.write('STOPPING\\n');",
    " setTimeout(()=>{process.stdout.write('STOPPED\\n');process.stdin.destroy();},35);",
    "});"
  ].join('\n');
  await t.test('rejects a missing daemon and path overrides',async()=>{
    assert.deepEqual(await run(null),{code:10,lines:['ERROR']});
    assert.equal((await run(null,'',['--console-test','other.cjs'])).code,2);
  });
  for(const [request,expected] of [['STOP','STOP'],['SHUTDOWN','PRESHUTDOWN'],['PRESHUTDOWN','PRESHUTDOWN'],['','STOP']]){
    await t.test('drains on '+(request||'EOF')+' with redaction and fixed arguments',async()=>{
      const sent=request?'sensitive\n'+request+'\r\nSTOP\n':'';
      assert.deepEqual(await run(good(expected),sent),{code:0,lines:['READY','STOPPING','STOPPED']});
    });
  }
  await t.test('rejects zero exit before readiness',async()=>{
    assert.deepEqual(await run("console.log('sensitive');"),{code:12,lines:['ERROR']});
  });
  await t.test('rejects an unsolicited or incomplete shutdown',async()=>{
    assert.notEqual((await run("console.log('READY\\nSTOPPING\\nSTOPPED');")).code,0);
    const partial=await run(good('STOP').replace("process.stdout.write('STOPPED\\n');",''));
    assert.deepEqual(partial,{code:16,lines:['READY','STOPPING','ERROR']});
  });
  await t.test('rejects abnormal exit even after both stop notifications',async()=>{
    const failed=await run(good('STOP')+'\nprocess.exitCode=5;');
    assert.deepEqual(failed,{code:17,lines:['READY','STOPPING','ERROR']});
  });
  await t.test('rejects duplicate terminal events',async()=>{
    assert.equal((await run(good('STOP').replace('STOPPED','STOPPED\\nSTOPPED'))).code,16);
  });
});
