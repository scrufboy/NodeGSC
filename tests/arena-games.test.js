'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs');
const path=require('node:path');
const {definitions,complete,launch}=require('../engine/arena-games');
for(const d of definitions)test(d.id+' requires its own Windows server tree and bounded stop method',t=>{
  const cwd=fs.mkdtempSync(path.join(__dirname,'arena-fixture-'));
  t.after(()=>{assert.equal(path.dirname(cwd),__dirname);assert.match(path.basename(cwd),/^arena-fixture-\w{6}$/);fs.rmSync(cwd,{recursive:true,force:true});});
  const write=(p,v)=>{
    const target=path.join(cwd,p);
    fs.mkdirSync(p.endsWith('/')?target:path.dirname(target),{recursive:true});
    if(!p.endsWith('/'))fs.writeFileSync(target,v);
  };
  write(d.executable.win32,'fixture');
  assert.equal(complete(cwd,d),false);
  for(const f of d.required)write(f,'fixture');
  assert.ok(complete(cwd,d));
  const server={port:35201,name:'Dev Test',slots:8};
  const run=()=>launch({cwd,server},d);
  const settings={
    TABG:['game_settings.txt','Relay: true'],
    OverTheTopWW2:['ServerInfo.ini','PortID=35201\nSteamQueryPortID=35202'],
    Automobilista2:['server.cfg','// hostPort: 1\nhostPort : 35201\nqueryPort : 35202\nsteamPort : 35203']
  }[d.code];
  if(settings){
    assert.throws(run,/server INI/);
    const [file,value]=settings;
    write(file,value+'\n'+value);
    assert.throws(run,/server INI/);
    write(file,value);
  }
  const spec=run();
  assert.equal(spec.stopSignal,d.window?'WINDOW_CLOSE':'CTRL_C_EVENT');
  if(!settings){
    assert.ok(spec.args.includes('-Port=35201'));
    assert.ok(spec.args.includes('-QueryPort=35202'));
  }
  const other=definitions.find(x=>x.code!==d.code);
  assert.equal(complete(cwd,other),false);
  fs.linkSync(path.join(cwd,d.executable.win32),path.join(cwd,'copy'));
  assert.equal(complete(cwd,d),false);
});
