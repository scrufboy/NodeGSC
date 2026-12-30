'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const {promisify} = require('node:util');
const fs = require('node:fs');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const {EventEmitter} = require('node:events');
const {PassThrough} = require('node:stream');
const terminal = require('../engine/terminal');
const {createSupervisor} = require('../engine/supervisor');
const helper = require('../engine/sandstorm-stop');
const windows = {skip: process.platform !== 'win32'};

function fixture(t) {
  const parent = fs.realpathSync.native(process.cwd());
  const temp = fs.mkdtempSync(path.join(parent, "test-sandstorm & O'Brien-"));
  t.after(() => {
    assert.equal(fs.realpathSync.native(temp), temp);
    assert.equal(path.dirname(temp), parent);
    fs.rmSync(temp, { recursive:true, maxRetries:3 });
  });
  const id = randomUUID(), pid = process.pid + 23;
  const root = path.join(temp, 'instances', id), cwd = path.join(root,'game');
  const exe = path.join(cwd,'Insurgency','Binaries','Win64','InsurgencyServer-Win64-Shipping.exe');
  const lock = path.join(root,'.lwc-process.lock');
  fs.mkdirSync(path.dirname(exe),{recursive:true});
  fs.writeFileSync(exe,'fixture');
  function write(fields={}, target=pid) {
    const identity = {id, owner:process.pid, created:new Date().toISOString(), nonce:randomUUID(), ...fields};
    fs.writeFileSync(lock,JSON.stringify(identity)+'\n'+JSON.stringify({pid:target})+'\n');
  }
  const invoke = () => helper.requestSandstormStop(pid,exe,root,id);
  return {id,pid,root,cwd,exe,lock,write,invoke};
}

test('rejects wrong identity and ambiguous Sandstorm ownership before any console access',windows,async t=>{
  const f=fixture(t);
  const spy=t.mock.method(cp,'execFile',()=>{throw Error();});
  for(const changes of [{owner:1},{id:randomUUID()},{nonce:'bad'},{nonce:[randomUUID()]},
    {created:'invalid'},{created:new Date(0).toISOString()},{extra:true}]){
    f.write(changes);
    await assert.rejects(f.invoke());
  }
  f.write({},f.pid+1);
  await assert.rejects(f.invoke());
  f.write();
  for(const pid of [process.pid,0,0.5,2**32,'19']) {
    await assert.rejects(helper.requestSandstormStop(pid,f.exe,f.root,f.id));
  }
  await assert.rejects(helper.requestSandstormStop(f.pid,path.join(f.cwd,path.basename(f.exe)),f.root,f.id));
  await assert.rejects(helper.requestSandstormStop(f.pid,f.exe,f.root,randomUUID()));
  for(const item of [f.exe,f.lock]){
    fs.linkSync(item,item+'.alias');
    await assert.rejects(f.invoke());
    fs.unlinkSync(item+'.alias');
  }
  fs.appendFileSync(f.lock,'{}\n');
  await assert.rejects(f.invoke());
  assert.equal(spy.mock.callCount(),0);
});

test('fixed helper checks an exclusive private console and never retries ambiguous delivery',windows,async t=>{
  const f=fixture(t);
  f.write();
  const execute=promisify(cp.execFile);
  const spy=t.mock.method(cp,'execFile',(ps,args,opt,cb)=>cb(Error('private status'),'delivered'));
  await assert.rejects(f.invoke(),err=>/Sandstorm/.test(err.message)&&!/private status/.test(err.message));
  spy.mock.mockImplementation((ps,args,opt,cb)=>cb(null,'delivered\nother'));
  await assert.rejects(f.invoke());
  spy.mock.mockImplementation((ps,args,opt,cb)=>cb(null,'delivered\r\n'));
  await f.invoke();
  assert.equal(spy.mock.callCount(),3);
  const [ps,args,opts]=spy.mock.calls[0].arguments;
  spy.mock.restore();
  assert.equal(ps,path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'));
  assert.ok(opts.windowsHide && !opts.shell && opts.timeout===30000 && !opts.env.PATH);
  const data=JSON.parse(Buffer.from(opts.env.GSC_SANDSTORM,'base64'));
  assert.equal(data.pid,f.pid);
  assert.equal(data.exe,f.exe);
  assert.equal(data.raw,fs.readFileSync(f.lock,'utf8'));
  const source=Buffer.from(args.at(-1),'base64').toString('utf16le');
  assert.match(source,/GetConsoleProcessList\(ids,4\)==2/);
  assert.match(source,/File.ReadAllText\(file\)==raw/);
  assert.match(source,/window==ambient/);
  assert.match(source,/\$p\.Path -ine \$r\.exe/);
  assert.match(source,/\$p\.SessionId -ne \$owner\.SessionId/);
  assert.equal(source.match(/Owned\(child,owner,window,file,raw\)/g).length,2);
  assert.equal(source.match(/GenerateConsoleCtrlEvent\(0,0\)/g).length,1);
  assert.doesNotMatch(source,/SendKeys|TerminateProcess|Stop-Process|taskkill|WriteConsoleInput|Invoke-Expression|O'Brien/i);
  // Compile the class only. Never invoke a console API or inspect a live PID.
  const code=source.split('$r=[Text.Encoding]')[0];
  assert.doesNotMatch(code,/::Request\(|Get-Process/);
  await execute(ps,[...args.slice(0,-1),Buffer.from(code,'utf16le').toString('base64')],
    {...opts,env:{...opts.env,GSC_SANDSTORM:'',TEMP:f.root,TMP:f.root}});
});

test('keeps the managed terminal, serializes one native stop, never switches consoles on failure',windows,async t=>{
  const f=fixture(t),s=createSupervisor();
  const child=Object.assign(new EventEmitter(),{pid:f.pid,stdout:new PassThrough(),stderr:new PassThrough(),interrupt:t.mock.fn()});
  const spawn=t.mock.method(terminal,'spawnTerminal',()=>{queueMicrotask(()=>child.emit('spawn'));return child;});
  const stop=t.mock.method(helper,'requestSandstormStop',async()=>{throw Error('ownership lost');});
  const plan={file:f.exe,cwd:f.cwd,lockRoot:f.root,stopSignal:'CTRL_C_EVENT',sandstorm:true};
  await assert.rejects(s.start(f.id,{...plan,file:path.join(f.cwd,'other.exe')}));
  await assert.rejects(s.start(f.id,{...plan,stopSignal:'CONPTY_QUIT',stopLine:'quit'}));
  assert.equal(spawn.mock.callCount(),0);
  await s.start(f.id,plan);
  await assert.rejects(s.stop(f.id),/ownership lost/);
  assert.ok(s.status(f.id).running && fs.existsSync(f.lock));
  assert.deepEqual(stop.mock.calls[0].arguments,[f.pid,f.exe,f.root,f.id]);
  stop.mock.mockImplementation(async()=>{child.emit('close',0,null);});
  await Promise.all([s.stop(f.id),s.stop(f.id)]);
  assert.equal(stop.mock.callCount(),2);
  assert.equal(child.interrupt.mock.callCount(),0);
  assert.ok(!s.status(f.id).running && !fs.existsSync(f.lock));
  await s.shutdown();
});
