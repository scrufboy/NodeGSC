'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {inspect}=require('./external-valheim.cjs');
const {bridge}=require('./dashboard.cjs');

test('the external source is read-only, restricted to local fields and independent of the managed list',async t=>{
  const tmp=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'gsc-card-')));
  t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
  const profile=path.join(tmp,'source.json');
  const spec={serverRoot:path.join(tmp,'slots'),saveRoot:path.join(tmp,'separate saves'),slot:2};
  const source=path.join(spec.serverRoot,'2');
  function put(file,data='fixture'){
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,data);
  }
  assert.equal(await inspect(profile),null);
  put(profile,JSON.stringify(spec));
  assert.deepEqual(await inspect(profile),{available:false});
  const cfg=path.join(source,'configs','WindowsGSM.cfg');
  const settings=['servername="Private test"','serverparam="-crossplay -savedir "'+spec.saveRoot+'" -password DO_NOT_PASS"',
    'servermap="Stage"','serverport="2460"','autostart="1"'].join('\r\n');
  put(cfg,settings);
  put(path.join(source,'serverfiles','valheim_server.exe'));
  for(const f of ['plugins/A/mod.dll','plugins/off.dll.disabled','patchers/lib.dll'])
    put(path.join(source,'serverfiles','BepInEx',f));
  for(const ext of ['db2','fwl2','chunk','chunks','ok'])put(path.join(spec.saveRoot,'worlds_local','Stage','_main.12.'+ext));
  put(path.join(source,'cache','pid'),'1234');
  put(path.join(source,'cache','processName'),'valheim_server');
  const expected={name:'Private test',available:true,managedBy:'WindowsGSM',world:'Stage',slot:2,
    plugins:1,patchers:1,worldFiles:5,running:true,port:2460,crossplay:true,autoStart:true};
  const sourceRead=()=>inspect(profile,async pid=>pid===1234);
  assert.deepEqual(await sourceRead(),expected);
  const ui=bridge(async()=>({service:true,servers:[],games:[]}),()=>{},sourceRead);
  const f=await ui('fleet');
  assert.deepEqual(f.value.externalValheim,expected);
  assert.deepEqual(f.value.servers,[]);
  assert.ok(!JSON.stringify(f).includes('DO_NOT_PASS'));
  assert.equal((await inspect(profile,async()=>false)).running,null);
  assert.equal(fs.readFileSync(cfg,'utf8'),settings);
  for(const bad of [settings+'\nservermap="Other"',settings.replace('Stage','..'),settings.replace(spec.saveRoot,tmp)]){
    put(cfg,bad);
    assert.deepEqual(await sourceRead(),{available:false});
  }
});
