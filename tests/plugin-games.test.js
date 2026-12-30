'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs');
const {definitions,complete,reservation}=require('../engine/plugin-games');
const {hostProfiles,buildLaunch}=require('../engine/games');
const {plugins}=require('../engine/game-ports.json');
const {plan,inspect}=require('../engine/game-ports');
const {createManager,settings}=require('../engine/manager');

const modFiles={
  bms:'bms/bin/server.dll',doi:'doi/bin/server.dll',dystopia:'bin/win32/server.dll',
  hldm:'valve/dlls/hl.dll',insmod:'insurgency/bin/server.dll',l4d:'left4dead/bin/server.dll',
  mcv:'vietnam/bin/win64/server.dll',pvkii:'pvkii/bin/server.dll',
  svencoop:'svencoop/dlls/server.dll',tf2_vr:'tfvr/bin/x64/server.dll',
};
const maps={hldm:'crossfire',svencoop:'_server_start',l4d:'l4d_hospital01_apartment',mcv:'mcv_camp',dystopia:'dys_vaccine'};

function directory(t){
  const root=fs.mkdtempSync(path.join(fs.realpathSync.native(__dirname),'qa-plugin-'));
  t.after(()=>{
    assert.equal(path.dirname(root),fs.realpathSync.native(__dirname));
    assert.equal(fs.realpathSync.native(root),root);
    assert.match(path.basename(root),/^qa-plugin-[a-z0-9]{6}$/i);
    fs.rmSync(root,{recursive:true,maxRetries:3});
  });
  return root;
}
function fixture(root,p){
  const cwd=path.join(root,'game');
  const executable=path.join(cwd,p.executable);
  fs.mkdirSync(path.join(root,'data'));
  fs.mkdirSync(path.dirname(executable),{recursive:true});
  // Inert header for launcher validation only. No process is created.
  const header=Buffer.alloc(512);
  header.write('MZ'); header.writeUInt32LE(128,60);
  header.write('PE',128); header.writeUInt16LE(0x8664,132);
  header.writeUInt16LE(2,150);header.writeUInt16LE(0x20b,152);
  if(p.code==='dystopia'){
    header.writeUInt16LE(0x14c,132);header.writeUInt16LE(0x10b,152);
  }
  fs.writeFileSync(executable,header);
  if(modFiles[p.code]){
    const file=path.join(cwd,modFiles[p.code]);
    fs.mkdirSync(path.dirname(file),{recursive:true});
    header.writeUInt16LE(0x2002,150);
    fs.writeFileSync(file,header);
    if(p.code==='dystopia')for(const dll of ['engine.dll','dedicated.dll'])
      fs.writeFileSync(path.join(cwd,'bin','win32',dll),header);
    if(maps[p.code]){
      const map=path.join(cwd,p.sourceDir,'maps',maps[p.code]+'.bsp');
      fs.mkdirSync(path.dirname(map),{recursive:true});
      const bytes=Buffer.alloc(1040);
      if(['hldm','svencoop'].includes(p.code))bytes.writeUInt32LE(30);else bytes.write('VBSP');
      fs.writeFileSync(map,bytes);
    }
  }
  if (p.runtime) {
    const file=path.resolve(p.code==='cryofall'?path.dirname(executable):cwd,p.runtime);
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,'inert');
  }
  return cwd;
}
const form=g=>({game:g.id,name:'QA Instance',world:'WorldOne',port:g.defaultPort,slots:g.defaultSlots});
test('only the ten reviewed attended mod directories get a fixed local plan and matching DLL checks',async t=>{
  assert.deepEqual(plugins.filter(p=>p.sourceDir).map(p=>p.code).sort(),Object.keys(modFiles).sort());
  for(const [code,library] of Object.entries(modFiles)){
    const p=plugins.find(p=>p.code===code);
    const g=definitions.find(g=>g.pluginCode===code);
    assert.equal(p.sourceDir,code==='dystopia'?'dystopia':library.split('/')[0]);
    const root=directory(t),dir=fixture(root,p);
    assert.ok(inspect(dir,code).ready,code);
    const fields={port:27300,name:'QA Instance',maxPlayers:g.defaultSlots};
    const args=plan(code,fields);
    assert.deepEqual(plan(code,{...fields,ip:'0.0.0.0',gslt:'test',map:'elsewhere',param:['+sv_lan','0']}),args);
    if(code==='dystopia')assert.equal(args.includes('-game'),false);
    for(const [flag,value] of [...(code==='dystopia'?[]:[['-game',p.sourceDir]]),['+sv_lan','1'],['+map',p.map],
      [['hldm','svencoop'].includes(code)?'+ip':'-ip','127.0.0.1'],[code==='hldm'?'+port':'-port','27300']]){
      assert.equal(args.filter(a=>a===flag).length,1,code+' '+flag);
      assert.equal(args[args.indexOf(flag)+1],value,code+' '+flag);
    }
    assert.ok(args.includes('-nomaster')&&args.includes('-console'));
    assert.equal(args.some(a=>/^(?:-steam|-secure|-condebug|\+sv_setsteamaccount)$/i.test(a)),false);
    if(process.platform==='win32'){
      const result=await buildLaunch(root,settings({...form(g),port:fields.port}));
      assert.deepEqual(result.args,args,code);
      assert.equal(result.stopSignal,'OPERATOR_EXIT');
    }
    if(maps[code]){
      const file=path.join(dir,p.sourceDir,'maps',maps[code]+'.bsp');
      const valid=fs.readFileSync(file);
      fs.unlinkSync(file);
      assert.equal(inspect(dir,code).ready,false);
      fs.writeFileSync(file,Buffer.alloc(1100));
      assert.equal(complete(dir,g),false);
      fs.writeFileSync(file,valid);
      assert.equal(complete(dir,g),true);
    }
    const lib=path.join(dir,library);
    const bytes=fs.readFileSync(lib);
    fs.renameSync(lib,path.join(dir,'other.dll'));
    assert.equal(inspect(dir,code).ready,false);
    fs.copyFileSync(path.join(dir,p.executable),lib);
    assert.equal(complete(dir,g),false);
    bytes.writeUInt16LE(code==='dystopia'?0x8664:0x14c,132);
    bytes.writeUInt16LE(code==='dystopia'?0x20b:0x10b,152);
    fs.writeFileSync(lib,bytes);
    assert.equal(complete(dir,g),false);
  }
});
test('Half-Life Deathmatch does not accept a sibling HLDS instance or write to the source during verification',t=>{
  const {prepareHalfLife}=require('../engine/plugin-games');
  const game=definitions.find(g=>g.pluginCode==='hldm');
  const p=plugins.find(p=>p.code==='hldm');
  const dir=fixture(directory(t),p);
  const file=path.join(dir,'steam_appid.txt');
  assert.ok(inspect(dir,p.code).ready);
  assert.equal(fs.existsSync(file),false);
  assert.throws(()=>prepareHalfLife(dir,{...game}));
  assert.equal(fs.existsSync(file),false);
  prepareHalfLife(dir,game);
  assert.equal(fs.readFileSync(file,'utf8'),'70');
  for(const bad of ['10','20','30','40','50','60','80','90','70 extra','70\r','']){
    fs.writeFileSync(file,bad);
    assert.equal(inspect(dir,p.code).ready,false);
    assert.throws(()=>prepareHalfLife(dir,game));
    assert.equal(fs.readFileSync(file,'utf8'),bad);
  }
  fs.writeFileSync(file,'70\r\n');
  prepareHalfLife(dir,game);
  assert.equal(fs.readFileSync(file,'utf8'),'70\r\n');
  fs.linkSync(file,path.join(dir,'duplicate.txt'));
  assert.throws(()=>prepareHalfLife(dir,game));
});

test('Dystopia uses the Win32 server directory, engine and content depots',async t=>{
  const p=plugins.find(p=>p.code==='dystopia');
  const g=definitions.find(g=>g.pluginCode==='dystopia');
  const root=directory(t),cwd=fixture(root,p);
  const bin=path.join(cwd,'bin','win32');
  assert.equal(g.appId,17585);
  assert.equal(p.executable,'bin/win32/srcds.exe');
  assert.equal(p.map,'dys_vaccine');
  const preview=plan(p.code);
  assert.equal(preview[0],'-console');
  assert.equal(preview.includes('-game'),false);
  if(process.platform==='win32'){
    const launch=await buildLaunch(root,settings(form(g)));
    assert.equal(launch.file,path.join(bin,'srcds.exe'));
    assert.equal(launch.cwd,bin);
    assert.deepEqual(launch.args,preview);
  }
  for(const name of ['engine.dll','dedicated.dll','server.dll','srcds.exe']){
    const file=path.join(bin,name);
    const bytes=fs.readFileSync(file);
    fs.renameSync(file,path.join(cwd,name));
    assert.equal(complete(cwd,g),false);
    const x64=Buffer.from(bytes);
    x64.writeUInt16LE(0x8664,132);x64.writeUInt16LE(0x20b,152);
    fs.writeFileSync(file,x64);
    assert.equal(inspect(cwd,p.code).ready,false);
    fs.writeFileSync(file,bytes);
    assert.equal(complete(cwd,g),true);
  }
});
test('plugin profiles are distinct, attached to the host and have no inherited trial',()=>{
  assert.equal(definitions.length,96);
  assert.equal(hostProfiles.length,194);
  assert.equal(new Set(hostProfiles.map(g=>g.id)).size,hostProfiles.length);
  for (const g of definitions) {
    assert.equal(g.trial,null);assert.equal(g.experimental,true);
    assert.equal(g.externalSaves,true);
    assert.equal(g.shutdown,process.platform==='win32'?'operator':'unsupported');
    assert.equal(g.storage,'installation');
    assert.equal(g.executable.win32.split('/').at(-1).toLowerCase().endsWith('.exe'),true);
    assert.ok(!g.executable.win32.includes('..'));
  }
});
for(const game of definitions)test('Windows plugin launch plan • '+game.pluginCode,async t=>{
  const p=plugins.find(p=>p.code===game.pluginCode);
  const root=directory(t),cwd=fixture(root,p);
  if(['fabricmc','spigot'].includes(p.code)){
    assert.equal(complete(cwd,game),false);
    fs.writeFileSync(path.join(cwd,'eula.txt'),'eula=false\n');
    assert.equal(complete(cwd,game),false);
    fs.writeFileSync(path.join(cwd,'eula.txt'),'eula=true\n');
  }
  assert.equal(complete(cwd,game),true);
  assert.equal(complete(cwd,{...game}),false);
  const server=settings(form(game));
  assert.equal(server.backupOnStop,false);
  assert.ok(reservation(game,server.port).includes(server.port+game.queryOffset));
  if (process.platform==='win32') {
    for(const extra of [{autoStart:true},{schedule:'0 2 * * *'},{backupSchedule:'0 2 * * *'}])
      assert.throws(()=>settings({...form(game),...extra}),/operator/);
    const result=await buildLaunch(root,{...server,args:['-test-injection'],executable:'other.exe'},'NeverForward');
    assert.equal(result.stopSignal,'OPERATOR_EXIT');
    assert.equal(result.file,path.join(cwd,p.executable));
    assert.equal(result.cwd,['cryofall','dystopia'].includes(p.code)?path.dirname(result.file):cwd);
    assert.ok(result.args.every(s=>typeof s==='string' && s && !/[{}\r\n]/.test(s)));
    assert.ok(!result.args.includes('-test-injection'));
    assert.ok(!result.args.includes('NeverForward'));
    assert.equal(result.args.some(s=>/enablecheats|backendapiurloverride/i.test(s)),false);
  }else await assert.rejects(buildLaunch(root,server),/Requires Windows/);
  fs.writeFileSync(path.join(cwd,p.executable),'not a Windows binary');
  assert.equal(complete(cwd,game),false);
});

test('reserve a separate query port and reject conflicting instances and invalid offsets', async t=>{
  const home=directory(t);
  const m=await createManager({home,timers:false,read:()=>null,write:()=>{}});
  try {
    const plugin=definitions.find(g=>g.pluginCode==='abioticfactor');
    const input=form(plugin);
    assert.deepEqual(reservation(plugin,input.port),[7777,7778,27015]);
    assert.throws(()=>settings({...input,port:64000}),/ports/);
    const {id}=await m.act({action:'create',...input});
    await assert.rejects(m.act({action:'create',...input,name:'Different',game:'practice',port:27015}),/overlap/);
    if(process.platform==='win32'){
      await assert.rejects(m.act({action:'start',id},'Discord'),/desktop/);
      await assert.rejects(m.act({action:'backup',id}),/outside/);
    }
  }finally{await m.close();}
});

test('all Windows plugin imports and simulated Steam installs use isolated stages and stamped identities',
  {skip:process.platform!=='win32'},async t=>{
  const root=directory(t);
  const cp=require('node:child_process'),{EventEmitter}=require('node:events'),{PassThrough}=require('node:stream');
  const {install,ready}=require('../engine/installer');
  const {importFolder}=require('../engine/folder-import');
  const steam=path.join(root,'steamcmd.exe');
  fs.writeFileSync(steam,'non-executable fixture');
  const original=cp.spawn;
  t.after(()=>{cp.spawn=original;});
  let downloads=0,imports=0;
  for(const g of definitions) {
    const p=plugins.find(x=>x.code===g.pluginCode);
    const dir=path.join(root,g.id);
    const input=path.join(dir,'source'),target=path.join(dir,'instance');
    fs.mkdirSync(input,{recursive:true});
    const folder=fixture(input,p);
    if(['fabricmc','spigot'].includes(p.code))fs.writeFileSync(path.join(folder,'eula.txt'),'eula=true\n');
    fs.mkdirSync(path.join(target,'game'),{recursive:true});
    fs.mkdirSync(path.join(target,'data'));
    if(g.manual){
      await importFolder({root:target,folder,profile:g,validate:complete});
      imports++;
    }else{
      cp.spawn=(file,args,options)=>{
        assert.equal(file,steam);
        assert.equal(options.shell,false);
        assert.equal(args[args.indexOf('+app_update')+1],String(p.steam));
        const destination=args[args.indexOf('+force_install_dir')+1];
        assert.equal(path.dirname(path.dirname(destination)),dir);
        fs.cpSync(folder,destination,{recursive:true});
        const proc=Object.assign(new EventEmitter(),{stdout:new PassThrough(),stderr:new PassThrough()});
        process.nextTick(()=>{
          proc.stdout.end("Success! App '"+g.appId+"' fully installed.\n");
          proc.stderr.end();
          proc.emit('close',0,null);
        });
        downloads++;
        return proc;
      };
      await install({root:target,profile:g,steam,verifySteam:async s=>s===steam});
    }
    assert.ok(ready(target),p.code);
    const marker=JSON.parse(fs.readFileSync(path.join(target,'game','.lwc-stock.json'),'utf8'));
    assert.equal(marker.profile,g.id);
    assert.equal(marker.state,'installed');
    const plan=await buildLaunch(target,settings(form(g)));
    assert.equal(plan.stopSignal,'OPERATOR_EXIT');
    assert.equal(plan.file,path.join(target,'game',p.executable));
  }
  assert.deepEqual([imports,downloads],[20,76]);
});

test('Linux Pavlov checks both files and port 400 above the base without running the server',t=>{
  const root=directory(t),{check}=require('../engine/pavlov');
  const dir=path.join(root,'Pavlov','Binaries','Linux');
  fs.mkdirSync(dir,{recursive:true});
  const image=Buffer.alloc(20);
  image.writeUInt32BE(0x7f454c46);image[4]=2;image[5]=1;image.writeUInt16LE(62,18);
  fs.writeFileSync(path.join(dir,'PavlovServer'),image);
  assert.throws(()=>check(root));
  fs.writeFileSync(path.join(root,'PavlovServer.sh'),'inert');
  assert.deepEqual(check(root).ports,[7777,8177]);
  assert.deepEqual(check(root,8800).args,['-port=8800','-log']);
  assert.throws(()=>check(root,65136));
  assert.equal(require('../engine/game-ports').inspect(root,'pavlov').ready,true);
});
