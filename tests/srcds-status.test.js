'use strict';
const { test }=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const cp=require('node:child_process');
const { randomUUID }=require('node:crypto');
const { promisify }=require('node:util');
const { readSrcdsPlayers }=require('../engine/srcds-status');
const windows={skip:process.platform!=='win32'};
const game={map:'dm_lockdown',name:'Test server',slots:8,port:37112};

function fixture(t) {
  const parent=fs.realpathSync.native(process.cwd());
  const temp=fs.mkdtempSync(path.join(parent,"test-srcds O'Brien & "));
  t.after(()=>{
    assert.equal(fs.realpathSync.native(temp),temp);
    assert.equal(path.dirname(temp),parent);
    fs.rmSync(temp,{recursive:true,maxRetries:3});
  });
  const id=randomUUID(), pid=process.pid+22;
  const root=path.join(temp,'instances',id);
  fs.mkdirSync(path.join(root,'game'),{recursive:true});
  const exe=path.join(root,'game','srcds.exe');
  const lock=path.join(root,'.lwc-process.lock');
  fs.writeFileSync(exe,'synthetic');
  const owner={id,owner:process.pid,nonce:randomUUID(),created:new Date().toISOString()};
  const write=(updates={},child=pid)=>fs.writeFileSync(lock,JSON.stringify({...owner,...updates})+'\n'+JSON.stringify({pid:child})+'\n');
  const probe=(updates={})=>readSrcdsPlayers(pid,exe,root,id,{...game,...updates});
  write();
  return {probe,write,lock,exe,pid,root,id};
}

test('invalid probes always fail closed without starting a helper',async t=>{
  const calls=t.mock.method(cp,'execFile',()=>{throw Error();});
  for(const pid of [null,-1,0,1.5,process.pid,'11',2**32]){
    assert.equal(await readSrcdsPlayers(pid,'wrong.exe','.',randomUUID(),game),null);
  }
  assert.equal(calls.mock.callCount(),0);
});

test('allows only verified SRCDS profiles, lock identity, regular files and current ownership',windows,async t=>{
  const f=fixture(t);
  const calls=t.mock.method(cp,'execFile',()=>{throw Error();});
  for(const patch of [{map:'2fort'},{map:'zps_cinema'},{map:'downtown'},{map:'gm_construct'},{map:'de_dust2;quit'},{name:'bad\nname'},
    {slots:17},{slots:0},{port:65535},{port:100},{port:'27015'}])assert.equal(await f.probe(patch),null);
  for(const patch of [{nonce:'invalid'},{nonce:[randomUUID()]},{extra:true},{id:randomUUID()},{owner:1},{created:'bad'},
    {created:new Date(0).toISOString()},{created:new Date(Date.now()+30000).toISOString()}]){
    f.write(patch);
    assert.equal(await f.probe(),null);
  }
  f.write({},f.pid+1);
  assert.equal(await f.probe(),null);
  f.write();
  fs.appendFileSync(f.lock,'{}\n');
  assert.equal(await f.probe(),null);
  f.write();
  assert.equal(await readSrcdsPlayers(f.pid,f.exe+'.old',f.root,f.id,game),null);
  assert.equal(await readSrcdsPlayers(f.pid,f.exe,f.root,randomUUID(),game),null);
  for(const name of [f.lock,f.exe]){
    fs.linkSync(name,name+'.alias');
    assert.equal(await f.probe(),null);
    fs.unlinkSync(name+'.alias');
  }
  assert.equal(calls.mock.callCount(),0);
});

test('Nuclear Dawn requires its own server image for private player status',windows,async t=>{
  const f=fixture(t);
  const exe=path.join(f.root,'game','ndsrv.exe');
  fs.writeFileSync(exe,'synthetic');
  const calls=t.mock.method(cp,'execFile',(file,args,opt,cb)=>cb(null,'0'));
  assert.equal(await readSrcdsPlayers(f.pid,exe,f.root,f.id,game),null);
  assert.equal(await readSrcdsPlayers(f.pid,exe,f.root,f.id,{...game,map:'downtown'}),0);
  assert.equal(calls.mock.callCount(),1);
  const input=JSON.parse(Buffer.from(calls.mock.calls[0].arguments[2].env.GSC_SRCDS,'base64'));
  assert.equal(input.image,'ndsrv');
  assert.equal(input.exe,exe);
});

test('source status distinguishes the two TF2 images for the same map',windows,async t=>{
  const f=fixture(t);
  const exe=path.join(f.root,'game','srcds_win64.exe');
  fs.writeFileSync(exe,'synthetic');
  const calls=t.mock.method(cp,'execFile',(file,args,opt,cb)=>cb(null,'0'));
  assert.equal(await readSrcdsPlayers(f.pid,exe,f.root,f.id,game),null);
  for (const file of [exe,f.exe]) {
    assert.equal(await readSrcdsPlayers(f.pid,file,f.root,f.id,{...game,map:'ctf_2fort'}),0);
    const req=JSON.parse(Buffer.from(calls.mock.calls.at(-1).arguments[2].env.GSC_SRCDS,'base64'));
    assert.equal(req.image,path.basename(file,'.exe'));
    assert.equal(req.exe,file);
  }
  assert.equal(calls.mock.callCount(),2);
});

test('accepts only bounded counts, excludes credentials and serializes each child',windows,async t=>{
  const f=fixture(t);
  let release;
  const calls=t.mock.method(cp,'execFile',(file,args,opts,callback)=>{release=callback;});
  const first=f.probe({password:'must never appear'});
  assert.equal(await f.probe(),null);
  assert.equal(calls.mock.callCount(),1);
  release(null,'0\r\n');
  assert.equal(await first,0);
  for(const [map,output,expected] of [['dod_anzio','2',2],['de_dust2','8',8],['dm_lockdown','9',null],
    ['dm_lockdown','02',null],['dm_lockdown','-1',null],['dm_lockdown','1\n2',null],['dm_lockdown','',null]]){
    const pending=f.probe({map});
    release(null,output);
    assert.equal(await pending,expected);
  }
  const failed=f.probe();
  release(Error('private details'));
  assert.equal(await failed,null);
  const changed=f.probe();
  f.write({nonce:randomUUID()});
  release(null,'0');
  assert.equal(await changed,null);
  const [ps,args,opts]=calls.mock.calls[0].arguments;
  assert.equal(ps,path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'));
  assert.equal(opts.shell,false);
  assert.ok(opts.windowsHide&&opts.timeout<=20000&&opts.maxBuffer<=8192);
  const input=JSON.parse(Buffer.from(opts.env.GSC_SRCDS,'base64'));
  assert.equal(input.address,'127.0.0.1:37112');
  assert.equal(input.name,game.name);
  assert.doesNotMatch(JSON.stringify(input),/must never appear/);
  const source=Buffer.from(args.at(-1),'base64').toString('utf16le');
  assert.match(source,/GetConsoleProcessList\(members,4\)==2/);
  assert.match(source,/GetConsoleWindow\(\)==window/);
  assert.match(source,/File\.ReadAllText\(file\)==expected/);
  assert.match(source,/child\.Path -ine \$request\.exe/);
  assert.doesNotMatch(source,/SendKeys|TerminateProcess|Stop-Process|\.Kill\(|taskkill|Invoke-Expression|O'Brien|quit/i);
});

test('Windows helper parses only a complete, fresh, matching reply and packs status + Enter',windows,async t=>{
  const f=fixture(t);
  const execute=promisify(cp.execFile);
  const calls=t.mock.method(cp,'execFile',(file,args,opts,callback)=>callback(null,'0'));
  assert.equal(await f.probe(),0);
  const [ps,args,options]=calls.mock.calls[0].arguments;
  calls.mock.restore();
  const source=Buffer.from(args.at(-1),'base64').toString('utf16le').split('$request=[Text.Encoding]')[0];
  const reply=['hostname: Test server','version : sample','udp/ip  : 127.0.0.1:37112',
    'map     : dm_lockdown at: 0 x, 0 y, 0 z','players : 2 humans, 1 bots (8 max)'].join('\n');
  const samples=[reply,reply.replace('2 humans','0 humans'),reply.replace('2 humans','1 human'),
    reply.replace('Test server','Test server extra'),reply.replace('127.0.0.1','0.0.0.0'),reply.replace('37112','371120'),
    reply.replace('dm_lockdown','dm_lockdown2'),reply.replace('8 max','10 max'),reply.replace('2 humans','8 humans'),
    reply.replace('1 bots','many bots'),reply+'\n'+reply,reply.slice(0,-3),'chat '+reply,''];
  const probe=source+String.raw`
$flags=[Reflection.BindingFlags]'NonPublic,Static'
$parse=[SrcdsStatus].GetMethod('Parse',$flags)
$read=[SrcdsStatus].GetMethod('Fresh',$flags)
$keys=[SrcdsStatus].GetMethod('StatusKeys',$flags)
[Convert]::ToBase64String($keys.Invoke($null,@($false)))
foreach ($row in ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:FIXTURES))|ConvertFrom-Json)) {
  $parse.Invoke($null,@([string]$row,'Test server','127.0.0.1:37112','dm_lockdown',[int]8))
}
$lobby="hostname: Test server"+[char]10+"udp/ip  : 127.0.0.1:37112 [ public 192.0.2.8:37112 ]"+[char]10+"map     : c1m1_hotel"+[char]10+"players : 0 humans, 0 bots (4 max) (hibernating) (unreserved)"
foreach($row in @($lobby,($lobby+' junk'),$lobby.Replace('0 humans','1 human'),$lobby.Replace('0 bots','1 bot'),$lobby.Replace('4 max','8 max'),$lobby.Replace('unreserved','reserved'),$lobby.Replace('192.0.2.8','999.0.2.8'),$lobby.Replace('127.0.0.1','0.0.0.0'),$lobby.Replace('37112 [','37113 ['),$lobby.Replace('37112 ]','99999 ]'))) {
  $parse.Invoke($null,@([string]$row,'Test server','127.0.0.1:37112','c1m1_hotel',[int]4))
}
$parse.Invoke($null,@($lobby.Replace('c1m1_hotel','dm_lockdown'),'Test server','127.0.0.1:37112','dm_lockdown',[int]4))
$a=[string[]]@('header','old status','')
$b=[string[]]@('header','old status','status','fresh','')
if($read.Invoke($null,@($a,2,$a,2,100)) -ne ''){exit 2}
if($read.Invoke($null,@($a,2,$b,4,100)) -ne ("status"+[char]10+"fresh"+[char]10)){exit 3}
`;
  assert.doesNotMatch(probe,/::Read\(|Get-Process|GSC_SRCDS/);
  const {stdout}=await execute(ps,[...args.slice(0,-1),Buffer.from(probe,'utf16le').toString('base64')],
    {...options,env:{...options.env,GSC_SRCDS:'',TEMP:f.root,TMP:f.root,FIXTURES:Buffer.from(JSON.stringify(samples)).toString('base64')}});
  const [keys,...values]=stdout.trim().split(/\s+/);
  assert.deepEqual(values.map(Number),[2,0,1,...Array(samples.length-3).fill(-1),0,...Array(10).fill(-1)]);
  const bytes=Buffer.from(keys,'base64');
  assert.equal(bytes.length,280);
  for(let i=0;i<14;i++) {
    const offset=i*20,ch='status\r'[Math.floor(i/2)];
    assert.equal(bytes.readUInt16LE(offset),1);
    assert.equal(bytes.readUInt32LE(offset+4),1-i%2);
    assert.equal(bytes.readUInt16LE(offset+10),ch.toUpperCase().charCodeAt(0));
    assert.equal(bytes.readUInt16LE(offset+14),ch.charCodeAt(0));
  }
});

test('Insurgency hibernation requires a separate matching current-map reply',windows,async t=>{
  const f=fixture(t);
  const execute=promisify(cp.execFile);
  const calls=t.mock.method(cp,'execFile',(file,args,opts,callback)=>callback(null,'0'));
  assert.equal(await f.probe({map:'market',slots:16}),0);
  const [ps,args,options]=calls.mock.calls[0].arguments;
  calls.mock.restore();
  assert.ok(args.at(-1).length<32000);
  const source=Buffer.from(args.at(-1),'base64').toString('utf16le').split('$request=[Text.Encoding]')[0];
  const idle='status\nhostname: Test server\nudp/ip  : 127.0.0.1:37112\nplayers : 0 humans, 0 bots (16/0 max) (hibernating)\n';
  const rows=[idle,idle.replace('0 bots','1 bot'),idle.replace('0 humans','1 human'),idle.replace('16/0','16/1'),
    idle.replace('16/0','32/0'),idle.replace('Test server','Other'),idle.replace('37112','37113'),
    idle.replace('127.0.0.1','0.0.0.0'),idle+idle,idle.replace('status\n',''),idle.replace(' (hibernating)',''),
    idle.replace('players','map : other\nplayers'),idle.replace('players','map : market\nplayers')];
  const fresh='host_map\n"host_map" = "market.bsp" ( def. "" )                                            - Current map name.\n';
  const maps=[fresh,fresh.replace('market','market2'),fresh.replace('market','other'),fresh+fresh,
    'chat '+fresh,fresh+'extra',fresh.replace('host_map\n',''),''];
  const probe=source+String.raw`
$flags=[Reflection.BindingFlags]'NonPublic,Static'
$parse=[SrcdsStatus].GetMethod('Parse',$flags)
$map=[SrcdsStatus].GetMethod('Market',$flags)
$keys=[SrcdsStatus].GetMethod('StatusKeys',$flags)
[Convert]::ToBase64String($keys.Invoke($null,@($true)))
$cases=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:FIXTURES))|ConvertFrom-Json
foreach($row in $cases.rows) {
  $parse.Invoke($null,@([string]$row,'Test server','127.0.0.1:37112','market',[int]16))
}
$parse.Invoke($null,@([string]$cases.rows[0],'Test server','127.0.0.1:37112','market',[int]32))
$parse.Invoke($null,@([string]$cases.rows[0],'Test server','127.0.0.1:37112','dm_lockdown',[int]16))
foreach($reply in $cases.maps) { [int]$map.Invoke($null,@([string]$reply)) }
`;
  assert.doesNotMatch(probe,/::Read\(|Get-Process|GSC_SRCDS/);
  const {stdout}=await execute(ps,[...args.slice(0,-1),Buffer.from(probe,'utf16le').toString('base64')],
    {...options,env:{...options.env,GSC_SRCDS:'',TEMP:f.root,TMP:f.root,FIXTURES:Buffer.from(JSON.stringify({rows,maps})).toString('base64')}});
  const [keys,...values]=stdout.trim().split(/\s+/);
  assert.deepEqual(values.map(Number),[-2,...Array(rows.length+1).fill(-1),1,...Array(maps.length-1).fill(0)]);
  const bytes=Buffer.from(keys,'base64');
  assert.equal(bytes.length,360);
  for(let i=0;i<18;i++) {
    const offset=i*20,ch='host_map\r'[Math.floor(i/2)];
    assert.equal(bytes.readUInt16LE(offset),1);
    assert.equal(bytes.readUInt32LE(offset+4),1-i%2);
    assert.equal(bytes.readUInt16LE(offset+10),ch==='_'?189:ch.toUpperCase().charCodeAt(0));
    assert.equal(bytes.readUInt16LE(offset+14),ch.charCodeAt(0));
    assert.equal(bytes.readUInt32LE(offset+16),ch==='_'?16:0);
  }
});
