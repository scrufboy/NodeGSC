'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs');
const {definitions,complete,reservation}=require('../engine/plugin-games');
const {hostProfiles,buildLaunch}=require('../engine/games');
const {plugins}=require('../engine/game-ports.json');
const {createManager,settings}=require('../engine/manager');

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
  fs.writeFileSync(executable,header);
  if (p.runtime) {
    const file=path.resolve(p.code==='cryofall'?path.dirname(executable):cwd,p.runtime);
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,'inert');
  }
  return cwd;
}
const form=g=>({game:g.id,name:'QA Instance',world:'WorldOne',port:g.defaultPort,slots:g.defaultSlots});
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
    assert.equal(result.cwd,p.code==='cryofall'?path.dirname(result.file):cwd);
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
