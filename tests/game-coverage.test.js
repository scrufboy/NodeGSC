'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs');
const path=require('node:path');
const net=require('node:net');
const {once}=require('node:events');
const {profiles,checkPorts,buildLaunch}=require('../engine/games');
const {createManager,settings}=require('../engine/manager');
const {backup,restore,markStock,distribute}=require('../engine/storage');
const {collect}=require('../engine/library');
const {auditProfile}=require('../engine/profile-audit');

function makeFolder(t){
  const parent=fs.realpathSync.native(__dirname);
  const dir=fs.mkdtempSync(path.join(parent,'qa-control-'));
  t.after(()=>{
    assert.equal(fs.realpathSync.native(dir),dir);
    assert.equal(path.dirname(dir),parent);
    assert.match(path.basename(dir),/^qa-control-[a-z0-9]{6}$/i);
    fs.rmSync(dir,{recursive:true,maxRetries:3});
  });
  return dir;
}
const form=(game,port=28300)=>({name:'Lab '+game,world:'Pilot',game,port,slots:8});
test('bundled identities select one reviewed adapter, imported lookalikes cannot inherit it',async()=>{
  const data=await collect();
  const mapped=data.local.filter(p=>p.adapter);
  assert.equal(data.local.length,99);
  assert.equal(mapped.length,99);
  assert.equal(new Set(mapped.map(p=>p.adapter)).size,profiles.length);
  for(const game of profiles.filter(p=>p.code)){
    const p=mapped.find(row=>row.code===game.code);
    assert.ok(p,game.id);
    assert.equal(p.adapter,game.id);
    assert.equal(p.appId,game.appId);
    assert.equal(p.defaultPort,game.defaultPort);
    const fleet={games:profiles,servers:[]};
    assert.equal(auditProfile(p,fleet).adapter,game.id);
    for(const patch of [{appId:-42},{source:'plugin',nativeAdapter:true},{source:'community'}]){
      assert.equal(auditProfile({...p,...patch},fleet).adapter,null);
    }
    assert.equal(settings({...form(game.id,game.defaultPort),slots:game.defaultSlots}).game,game.id);
  }
});
test('all 99 bundled rows recover their managed scope or explicitly refuse external saves',async t=>{
  const home=makeFolder(t);
  const {local}=await collect();
  assert.equal(local.length,99);
  const totals={installation:0,data:0,unturned:0,external:0};
  const read=file=>fs.readFileSync(file,'utf8');
  async function checkRow(row,index){
    const game=profiles.find(p=>p.id===row.adapter);
    assert.ok(game,row.code);
    const profile=game.id;
    const root=path.join(home,'row-'+index);
    if(['aska','riftbreaker','dragonhold'].includes(profile)){
      assert.equal(game.externalSaves,true,row.code);
      const input={...form(profile),slots:game.defaultSlots,backupOnStop:true};
      assert.equal(settings(input).backupOnStop,false,row.code);
      if(process.platform==='win32'){
        const m=await createManager({home:root,read:()=>null,write:()=>{},timers:false});
        try{
          const {id}=await m.act({action:'create',...input});
          for(const action of ['backup','restore']){
            await assert.rejects(m.act({action,id}),/saves outside this installation/,row.code);
          }
          assert.deepEqual(fs.readdirSync(path.join(root,'instances',id,'backups')),[],row.code);
        }finally{await m.close();}
      }else assert.equal(game.shutdown,'unsupported',row.code);
      totals.external++;
      return;
    }
    assert.ok(!game.externalSaves,row.code);
    // Keep the expected scope independent of storage's own layout selector.
    const layout=profile==='unturned'?'unturned':
      ['valheim','valheim-crossplay','zomboid'].includes(profile)?'data':'installation';
    const full=layout==='installation';
    const gameDir=path.join(root,'game'), dataDir=path.join(root,'data');
    fs.mkdirSync(gameDir,{recursive:true});
    fs.mkdirSync(dataDir);
    // Inert seed bytes only. Use real stock APIs to obtain a profile-bound
    // installed marker, never an invented manifest or a downloaded binary.
    const stage=fs.mkdtempSync(path.join(home,'.lwc-install-'));
    fs.mkdirSync(path.join(stage,'game'));
    const seed=profile==='unturned'?game.executable[process.platform]:'fixture.bin';
    fs.writeFileSync(path.join(stage,'game',seed),row.code);
    await markStock(stage,{profile});
    await distribute(stage,root,{profile});
    const marker=path.join(gameDir,'.lwc-stock.json');
    const original=read(marker);
    const scope=full?gameDir:layout==='data'?dataDir:path.join(gameDir,'Servers');
    const other=path.join(scope===dataDir?gameDir:dataDir,'unrelated.dat');
    const world=path.join(scope,'Pilot','world.db');
    fs.mkdirSync(path.dirname(world),{recursive:true});
    fs.writeFileSync(world,'saved '+row.code);
    fs.writeFileSync(other,'outside');
    const snap=await backup(root,profile);
    const snapshot=path.join(root,'backups',snap.name);
    const manifest=JSON.parse(read(path.join(snapshot,'manifest.json')));
    assert.equal(manifest.layout,layout,row.code);
    assert.equal(snap.profile,full?profile:undefined,row.code);
    const files=manifest.entries.filter(e=>!e.dir).map(e=>e.path).sort();
    assert.deepEqual(files,full?['.lwc-stock.json','Pilot/world.db',seed].sort():['Pilot/world.db'],row.code);
    if(full)assert.equal(read(path.join(snapshot,'data','.lwc-stock.json')),original,row.code);
    fs.writeFileSync(world,'current '+row.code);
    fs.writeFileSync(other,'keep');
    fs.writeFileSync(path.join(gameDir,seed),'updated');
    const {safety}=await restore(root,snap.name,profile);
    assert.equal(read(world),'saved '+row.code,row.code);
    assert.equal(read(path.join(root,'backups',safety.name,'data','Pilot','world.db')),'current '+row.code,row.code);
    assert.equal(read(marker),original,row.code);
    assert.equal(read(path.join(gameDir,seed)),full?row.code:'updated',row.code);
    assert.equal(read(other),'keep',row.code);
    assert.equal(fs.existsSync(path.join(root,'.lwc-switch')),false,row.code);
    totals[layout]++;
  }
  // Bound concurrent disk work and finish every active row before cleanup.
  for(let start=0;start<local.length;start+=4){
    const batch=local.slice(start,start+4);
    const results=await Promise.allSettled(batch.map((row,i)=>checkRow(row,start+i)));
    for(const [i,result] of results.entries()){
      if(result.status==='rejected')throw Error('Recovery failed for '+batch[i].code,{cause:result.reason});
    }
  }
  // Project Zomboid and Project Zomboid 42 share one adapter, tested separately.
  assert.deepEqual(totals,{installation:91,data:4,unturned:1,external:3});
});
test('reserve every declared port and bind experimental installs to their edition',async t=>{
  const home=makeFolder(t);
  const m=await createManager({home,read:()=>null,write:()=>{},timers:false});
  try{
    const first=await m.act({action:'create',...form('sdtd_experimentalbeta')});
    assert.equal(m.fleet().servers[0].branch,'latest_experimental');
    await assert.rejects(m.act({action:'create',...form('gmod',28304)}),/overlap/);
    await assert.rejects(m.act({action:'create',...form('sdtd',65533)}),/consecutive ports/);
    await assert.rejects(m.act({action:'create',...form('sdtd',28400),branch:'latest_experimental'}),/edition/);
    await assert.rejects(m.act({action:'policy',id:first.id,schedule:'0 1 * * *',backupOnStop:true,updateOnRestart:true}),/fresh installation/);
    await m.act({action:'create',...form('gmod',28305)});
    await assert.rejects(m.act({action:'create',...form('arkse',28298)}),/overlap/);
  }finally{await m.close();}
});
test('a TCP listener blocks Java startup even if UDP is available',async t=>{
  const probe=net.createServer();
  probe.listen(0,'127.0.0.1');
  await once(probe,'listening');
  t.after(()=>probe.close());
  const port=probe.address().port;
  await assert.rejects(checkPorts({game:'mc',port:port===65535?port-1:port}),/TCP port/);
});
test('folder import through manager keeps original files private, snapshots game state and restores without Steam',async t=>{
  const home=makeFolder(t);
  const src=path.join(home,'input');
  fs.mkdirSync(src);
  const input=path.join(src,'TerrariaServer.exe');
  fs.writeFileSync(input,'test data only');
  const save=path.join(src,'test.wld');
  fs.writeFileSync(save,'pristine');
  let prompts=0;
  const m=await createManager({home,read:()=>null,write:()=>{},timers:false,credentials:()=> 'example-credential',
    chooseFolder:async d=>{assert.equal(d.id,'terraria');prompts++;return {folder:src};}});
  try{
    const row=await m.act({action:'create',...form('terraria')});
    const op={action:'importFolder',id:row.id,folder:'ignored',revision:1};
    await assert.rejects(m.act(op,'Discord'),/new local server/);
    assert.equal(prompts,0);
    await m.act(op,'Desktop');
    assert.equal(m.fleet().servers[0].installed,true);
    await assert.rejects(m.act(op,'Desktop'),/new local server/);
    const root=path.join(home,'instances',row.id);
    const installed=path.join(root,'game','test.wld');
    fs.writeFileSync(installed,'saved');
    await m.act({action:'backup',id:row.id});
    const [snap]=(await m.detail(row.id)).backups;
    assert.ok(snap.files>=3);
    fs.writeFileSync(installed,'changed');
    await m.act({action:'restore',id:row.id,name:snap.name});
    assert.equal(fs.readFileSync(installed,'utf8'),'saved');
    assert.equal(fs.readFileSync(save,'utf8'),'pristine');
    assert.equal(prompts,1);
    assert.equal(fs.existsSync(path.join(src,'.lwc-stock.json')),false);
    if(process.platform==='win32'&&require('../engine/terminal').enabled()){
      const spec=await buildLaunch(root,m.fleet().servers[0],'example-credential');
      assert.equal(spec.file,path.join(root,'game','TerrariaServer.exe'));
      assert.equal(spec.stopSignal,'CONPTY_EXIT');
      assert.equal(spec.stopLine,'exit');
      assert.ok(spec.redact.includes('example-credential'));
    }
  }finally{await m.close();}
});

test('every Windows catalogue path handles a missing installation and an occupied game port', async t=>{
  const {hostProfiles}=require('../engine/games');
  const {bundled,ports}=await collect();
  const root=makeFolder(t);
  const windows=ports.filter(row=>row.adapter);
  assert.deepEqual(ports.filter(row=>!row.adapter).map(row=>row.code),['pavlov']);
  assert.equal(windows.length,190);
  assert.equal(bundled.length,99);
  // Only loopback sockets. Keep the guard alive through each failing check.
  const {reservation}=require('../engine/plugin-games');
  const guards={TCP:[],UDP:[]};
  async function guard(game,kind){
    const valid=port=>port>=1024 && port<=65534 && reservation(game,port).every(n=>n>=1024 && n<=65535);
    const held=guards[kind].find(valid);
    if(held)return held;
    // Query offsets can be large or negative. A random ephemeral port can
    // put a dependent socket out of range before the bind check runs.
    for(let i=0;i<64;i++){
      const port=game.defaultPort+(game.defaultPort>32767?-i:i);
      if(!valid(port))continue;
      const tcp=kind==='TCP';
      const socket=tcp?net.createServer(client=>client.destroy()):require('node:dgram').createSocket('udp4');
      try{
        if(tcp)socket.listen({host:'127.0.0.1',port,exclusive:true});
        else socket.bind({address:'127.0.0.1',port,exclusive:true});
        await once(socket,'listening');
      }catch(e){
        try{socket.close();}catch{}
        if(['EADDRINUSE','EACCES'].includes(e.code))continue;
        throw e;
      }
      t.after(()=>new Promise(resolve=>socket.close(resolve)));
      guards[kind].push(port);
      return port;
    }
    assert.fail('No available loopback guard for '+game.id);
  }
  const rows=[...bundled,...windows];
  for(const [index,row] of rows.entries()){
    const game=hostProfiles.find(p=>p.id===row.adapter);
    const tag=row.source+' '+row.code;
    assert.ok(game,tag);
    const m=await createManager({home:path.join(root,String(index)),live:true,
      read:()=>null,write:()=>{},credentials:()=>null,timers:false});
    try{
      // Use a permitted test instance to reach the missing-install check.
      // With permission off the network guard must reject even earlier.
      const consent=game.id==='risingworld'?{allowRisingWorldNetwork:true}:{};
      const {id}=await m.act({action:'create',...form(game.id,game.defaultPort),slots:game.defaultSlots,...consent},'Desktop');
      const matches=game.manual?/Import a trusted Windows dedicated server folder/:/Install the game files first/;
      await assert.rejects(m.act({action:'start',id},'Desktop'),matches,tag);
      const [server]=m.fleet().servers;
      assert.equal(server.game,game.id,tag);
      assert.equal(server.running,false,tag);
      assert.equal(server.installed,false,tag);
      assert.equal(server.task,null,tag);
      assert.match(server.reason,matches,tag);
      await assert.rejects(m.act({action:'create',...form('practice',game.defaultPort)},'Desktop'),/overlap/,tag);
      const kind=game.transport==='tcp'||game.transport==='both'?'TCP':'UDP';
      const port=await guard(game,kind);
      await assert.rejects(checkPorts({game:game.id,port}),new RegExp(kind+' port '+port+' is unavailable'),tag);
    }finally{await m.close();}
  }
});
