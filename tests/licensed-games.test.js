'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs');
const path=require('node:path');
const {definitions,complete,launch}=require('../engine/licensed-games');
for(const d of definitions)test(d.code+' starts only from the matching prepared local profile',t=>{
  const cwd=fs.mkdtempSync(path.join(__dirname,'licensed-fixture-'));
  t.after(()=>{assert.equal(path.dirname(cwd),__dirname);assert.match(path.basename(cwd),/^licensed-fixture-\w{6}$/);fs.rmSync(cwd,{recursive:true,force:true});});
  function put(rel,body='fixture'){
    const file=path.join(cwd,rel);
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,body);
  }
  const server={port:31234,extraArgs:['--acceptEULA']};
  const run=()=>launch({cwd,server},d);
  put(d.executable.win32);
  assert.equal(complete(cwd,d),false);
  d.required.forEach(f=>put(f));
  const scp=d.code==='SCPSL';
  if(scp){
    put('hoster_policy.txt','gamedir_for_configs: true\n');
    assert.equal(complete(cwd,d),false);
    fs.mkdirSync(path.join(cwd,'AppData'));
    assert.throws(run,/LocalAdmin/);
    put('AppData/config/31234/config_gameplay.txt');
    put('AppData/config/31234/config_localadmin.txt');
    assert.equal(run().stopLine,'exit');
    assert.equal(run().args[0],'31234');
  }else{
    const config='ServerProfile/dedicated_server/dedicatedServerConfig.xml';
    put(config,'<!-- <port>31234</port> --><port>11111</port>');
    assert.throws(run,/port/);
    put(config,'<port>31234</port>');
    assert.deepEqual(run().args,['-name','FarmingSimulator20'+d.code.slice(-2),'-profile',path.join(cwd,'ServerProfile'),'-server']);
    assert.equal(run().stopSignal,'CTRL_C_EVENT');
  }
  assert.equal(complete(cwd,d),true);
  for(const other of definitions.filter(x=>x!==d))assert.equal(complete(cwd,other),false);
  assert.equal(run().args.includes('--acceptEULA'),false);
  server.port++;
  assert.throws(run,/port/);
});
