'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs');
const path=require('node:path');
const net=require('node:net');
const {once}=require('node:events');
const {profiles,checkPorts,buildLaunch}=require('../engine/games');
const {createManager,settings}=require('../engine/manager');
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
  assert.ok(mapped.length>=42);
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
