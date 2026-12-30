'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { promisify } = require('node:util');
const { requestHldsClose, readHldsPlayers } = require('../engine/hlds-close');

const windows = { skip: process.platform !== 'win32' };
function fixture(t) {
  const parent = fs.realpathSync.native(process.cwd());
  const home = fs.mkdtempSync(path.join(parent, "qa-hlds O'Brien & "));
  t.after(() => {
    assert.equal(path.dirname(home), parent);
    assert.equal(fs.realpathSync.native(home), home);
    fs.rmSync(home, { recursive: true, maxRetries: 3 });
  });
  const id = randomUUID();
  const pid = process.pid + 17;
  const dir = path.join(home, 'instances', id);
  fs.mkdirSync(path.join(dir, 'game'), { recursive: true });
  const exe = path.join(dir, 'game', 'hlds.exe');
  const lock = path.join(dir, '.lwc-process.lock');
  const header = { id, owner: process.pid, created: new Date().toISOString(), nonce: randomUUID() };
  function write(owner = header, child = { pid }) {
    fs.writeFileSync(lock, JSON.stringify(owner) + '\n' + JSON.stringify(child) + '\n');
  }
  fs.writeFileSync(exe, 'synthetic');
  write();
  return { id, pid, dir, lock, header, exe, write, invoke: () => requestHldsClose(pid, exe, dir, id) };
}

test('refuses invalid PIDs and never attempts a platform fallback', async t => {
  const calls = t.mock.method(cp, 'execFile', () => { throw Error(); });
  for (const pid of [0, -1, 1.5, process.pid, null, '7', 2 ** 32]) {
    await assert.rejects(requestHldsClose(pid, 'hlds.exe', '.', randomUUID()), /No forced termination/);
  }
  assert.equal(calls.mock.callCount(), 0);
});

test('requires the exact supervisor record and isolated image', windows, async t => {
  const calls = t.mock.method(cp, 'execFile', () => { throw Error(); });
  const f = fixture(t);
  for (const patch of [
    { owner: process.pid + 1 }, { id: randomUUID() }, { created: 'bad' },
    { created: new Date(0).toISOString() }, { created: new Date(Date.now() + 60000).toISOString() },
    { nonce: null },
  ]) {
    f.write({ ...f.header, ...patch });
    await assert.rejects(f.invoke());
  }
  f.write(f.header, { pid: f.pid + 1 });
  await assert.rejects(f.invoke());
  f.write();
  fs.appendFileSync(f.lock, '{"pid":1}\n');
  await assert.rejects(f.invoke());
  f.write();
  await assert.rejects(requestHldsClose(f.pid, f.exe, f.dir, randomUUID()));
  await assert.rejects(requestHldsClose(f.pid, f.exe + '.other', f.dir, f.id));
  fs.linkSync(f.exe, path.join(f.dir, 'link'));
  await assert.rejects(f.invoke());
  fs.unlinkSync(path.join(f.dir, 'link'));
  fs.linkSync(f.lock, path.join(f.dir, 'alias'));
  await assert.rejects(f.invoke());
  assert.equal(calls.mock.callCount(), 0);
});

test('delivery is a single bounded command with literal credentials-free input and static failures', windows, async t => {
  const f = fixture(t);
  const replies = [Error('private detail'), 'unexpected output', 'delivered\r\n'];
  const calls = t.mock.method(cp, 'execFile', (exe, args, options, callback) => {
    const reply = replies.shift();
    if (reply instanceof Error) callback(reply);
    else callback(null, reply);
  });
  await assert.rejects(f.invoke(), err => !/private detail/.test(err.message) && /HLDS/.test(err.message));
  await assert.rejects(f.invoke());
  await f.invoke();
  assert.equal(calls.mock.callCount(), 3);
  const [ps, args, options] = calls.mock.calls[2].arguments;
  assert.equal(ps, path.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'));
  assert.deepEqual(args.slice(0, -1), ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand']);
  assert.equal(options.shell, false);
  assert.ok(options.windowsHide && options.timeout <= 20000);
  const request = JSON.parse(Buffer.from(options.env.GSC_HLDS, 'base64').toString('utf8'));
  assert.equal(request.raw, fs.readFileSync(f.lock, 'utf8'));
  assert.equal(request.exe, f.exe);
  assert.equal(request.owner, process.pid);
  const script = Buffer.from(args.at(-1), 'base64').toString('utf16le');
  assert.match(script, /GetConsoleProcessList\(members, 4\) != 2/);
  assert.match(script, /GetConsoleWindow\(\) != window/);
  assert.match(script, /File.ReadAllText\(file\) != expected/);
  assert.match(script, /child\.Path -ine \$request\.exe/);
  assert.doesNotMatch(script, /SendKeys|TerminateProcess|Stop-Process|\.Kill\(|taskkill|Invoke-Expression|O'Brien/i);
});

test('SRCDS stop requires an exact dedicated image, attached lock and explicit quit action',windows,async t=>{
  const f=fixture(t);
  const {requestSrcdsClose}=require('../engine/hlds-close');
  const exe=path.join(f.dir,'game','srcds.exe');
  fs.writeFileSync(exe,'synthetic');
  const calls=t.mock.method(cp,'execFile',(file,args,options,cb)=>cb(null,'delivered'));
  await assert.rejects(requestSrcdsClose(f.pid,f.exe,f.dir,f.id),/SRCDS/);
  await assert.rejects(requestHldsClose(f.pid,exe,f.dir,f.id),/HLDS/);
  assert.equal(calls.mock.callCount(),0);
  await requestSrcdsClose(f.pid,exe,f.dir,f.id);
  assert.equal(calls.mock.callCount(),1);
  const req=JSON.parse(Buffer.from(calls.mock.calls[0].arguments[2].env.GSC_HLDS,'base64'));
  assert.equal(req.image,'srcds');
  assert.equal(req.action,'quit');
  assert.equal(req.exe,exe);
  const nd=path.join(f.dir,'game','ndsrv.exe');
  fs.writeFileSync(nd,'synthetic');
  await assert.rejects(requestSrcdsClose(f.pid,nd,f.dir,f.id,'zps_cinema'),/SRCDS/);
  await assert.rejects(requestSrcdsClose(f.pid,exe,f.dir,f.id,'downtown'),/SRCDS/);
  await requestSrcdsClose(f.pid,nd,f.dir,f.id,'downtown');
  assert.equal(calls.mock.callCount(),2);
  const second=JSON.parse(Buffer.from(calls.mock.calls[1].arguments[2].env.GSC_HLDS,'base64'));
  assert.equal(second.image,'ndsrv');
  assert.equal(second.action,'quit');
});

test('TF2 quit uses the locked x86 or x64 server and its exact map',windows,async t=>{
  const f=fixture(t);
  const {requestSrcdsClose}=require('../engine/hlds-close');
  const calls=t.mock.method(cp,'execFile',(file,args,options,cb)=>cb(null,'delivered'));
  for (const image of ['srcds','srcds_win64']){
    const exe=path.join(f.dir,'game',image+'.exe');
    fs.writeFileSync(exe,'synthetic');
    const stop=map=>requestSrcdsClose(f.pid,exe,f.dir,f.id,map);
    await assert.rejects(stop('2fort'),/SRCDS/);
    if(image==='srcds_win64')await assert.rejects(stop('de_dust2'),/SRCDS/);
    await stop('ctf_2fort');
    assert.equal(calls.mock.calls.at(-1).arguments[2].timeout,30000);
    const request=JSON.parse(Buffer.from(calls.mock.calls.at(-1).arguments[2].env.GSC_HLDS,'base64'));
    assert.equal(request.image,image);
    assert.equal(request.action,'quit');
  }
  assert.equal(calls.mock.callCount(),2);
});

test('an SRCDS console timeout never retries or signals the game',windows,async t=>{
  const f=fixture(t);
  const {requestSrcdsClose}=require('../engine/hlds-close');
  const exe=path.join(f.dir,'game','srcds_win64.exe');
  fs.writeFileSync(exe,'synthetic');
  const cmd=t.mock.method(cp,'execFile',(_file,_args,options,cb)=>{
    assert.equal(options.timeout,30000);
    cb(Object.assign(new Error('timeout'),{killed:true}));
  });
  const signal=t.mock.method(process,'kill',()=>{throw Error('No signals');});
  await assert.rejects(requestSrcdsClose(f.pid,exe,f.dir,f.id,'ctf_2fort'),/No forced termination/);
  assert.equal(cmd.mock.callCount(),1);
  assert.equal(signal.mock.callCount(),0);
  assert.ok(fs.existsSync(f.lock));
});

test('read-only HLDS status keeps missing, malformed or stale counts unknown', windows,async t=>{
  const f=fixture(t);
  const responses=['0\r\n','2','3','00','-1','0\n1','ignored',null];
  const calls=t.mock.method(cp,'execFile',(exe,args,options,callback)=>{
    const request=JSON.parse(Buffer.from(options.env.GSC_HLDS,'base64'));
    assert.equal(request.action,'read');
    assert.equal(request.slots,2);
    assert.equal(request.map,'rc_arena');
    const response=responses.shift();
    callback(response===null?Error('no response'):null,response);
  });
  const poll=(map='rc_arena',slots=2)=>readHldsPlayers(f.pid,f.exe,f.dir,f.id,map,slots);
  assert.equal(await poll('not-a-map'),null);
  assert.equal(await poll('rc_arena',99),null);
  assert.equal(calls.mock.callCount(),0);
  for(const expected of [0,2,null,null,null,null,null,null])assert.equal(await poll(),expected);
  f.write({...f.header,owner:process.pid+1});
  assert.equal(await poll(),null);
  assert.equal(calls.mock.callCount(),8);
});

test('native HLDS parser accepts only the matching live status header',windows,async t=>{
  const f=fixture(t);
  const execute=promisify(cp.execFile);
  const calls=t.mock.method(cp,'execFile',(exe,args,options,callback)=>callback(null,'delivered'));
  await f.invoke();
  const [ps,args,options]=calls.mock.calls[0].arguments;
  calls.mock.restore();
  const source=Buffer.from(args.at(-1),'base64').toString('utf16le').split('$request=[Text.Encoding]')[0];
  const probe=source + "\n$m=[HldsConsole].GetMethod('ParseHeader',[Reflection.BindingFlags]'NonPublic,Static')\n"+
    "foreach($s in @('  100.0 fps  0/ 2 on         rc_arena  ','23.2 fps 1/2 on rc_arena','100 fps 3/2 on rc_arena','10 fps 0/3 on rc_arena','10 fps 0/2 on other','chat 10 fps 0/2 on rc_arena','10 fps 0/2 on rc_arena extra','',('100.0 fps  0/ 2 on            rc_arena'+([string][char]0)*42+(' '*40)),('10 fps 0/2 on'+[char]0+' rc_arena'))){$m.Invoke($null,@($s,'rc_arena',[int]2))}";
  const {stdout}=await execute(ps,[...args.slice(0,-1),Buffer.from(probe,'utf16le').toString('base64')],options);
  assert.deepEqual(stdout.trim().split(/\s+/).map(Number),[0,1,-1,-1,-1,-1,-1,-1,0,-1]);
});

test('Windows PowerShell can compile the helper and pack only quit + Enter without attaching', windows, async t => {
  const f = fixture(t);
  const execute = promisify(cp.execFile);
  const calls = t.mock.method(cp, 'execFile', (exe, args, options, callback) => callback(null, 'delivered'));
  await f.invoke();
  const [ps, args, options] = calls.mock.calls[0].arguments;
  calls.mock.restore();
  const source = Buffer.from(args.at(-1), 'base64').toString('utf16le');
  const parts = source.split('$request=[Text.Encoding]');
  assert.equal(parts.length, 2);
  // Compile the real helper, but invoke only the key builder.
  const method = parts[0].match(/static byte\[\] QuitKeys\(\) \{[\s\S]+?return keys;\s*\}/);
  assert.ok(method);
  const probe = parts[0] + "\n$m=[HldsConsole].GetMethod('QuitKeys',[Reflection.BindingFlags]'NonPublic,Static')\n" +
    "[Convert]::ToBase64String($m.Invoke($null,$null))\n";
  assert.doesNotMatch(probe, /::Request\(|Get-Process|GSC_HLDS/);
  const { stdout } = await execute(ps, [...args.slice(0, -1), Buffer.from(probe, 'utf16le').toString('base64')],
    { ...options, env: { ...options.env, GSC_HLDS: '', TMP: f.dir, TEMP: f.dir } });
  const records = Buffer.from(stdout.trim(), 'base64');
  assert.equal(records.length, 200);
  for (let index = 0; index < 10; index++) {
    const offset = index * 20;
    const q = 'quit\r'[Math.floor(index / 2)];
    assert.equal(records.readUInt16LE(offset), 1);
    assert.equal(records.readUInt32LE(offset + 4), 1 - index % 2);
    assert.equal(records.readUInt16LE(offset + 8), 1);
    assert.equal(records.readUInt16LE(offset + 10), q.toUpperCase().charCodeAt(0));
    assert.equal(records.readUInt16LE(offset + 14), q.charCodeAt(0));
  }
});
