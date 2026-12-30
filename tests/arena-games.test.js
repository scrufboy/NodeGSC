'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs');
const path=require('node:path');
const {definitions,complete,launch}=require('../engine/arena-games');
const raceConfig=[
  '// hostPort : 1', 'hostPort : 35201', 'queryPort : 35202', 'steamPort : 35203',
  'bindIP : "127.0.0.1"', 'enableHttpApi : false', 'httpApiInterface : "127.0.0.1"',
  'sportsPlay : true', 'allowEmptyJoin : false', 'enableLuaApi : false',
].join('\n');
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
    Automobilista2:['server.cfg',raceConfig]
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

test('Automobilista 2 checks game bind, HTTP and all three ports without rewriting the private cfg',t=>{
  const cwd=fs.mkdtempSync(path.join(__dirname,'arena-fixture-'));
  t.after(()=>{
    assert.equal(path.dirname(cwd),__dirname);
    assert.match(path.basename(cwd),/^arena-fixture-\w{6}$/);
    assert.equal(fs.realpathSync.native(cwd),cwd);
    fs.rmSync(cwd,{recursive:true,maxRetries:3});
  });
  const file=path.join(cwd,'server.cfg');
  const d=definitions.find(row=>row.code==='Automobilista2');
  const run=()=>launch({cwd,server:{port:35201}},d);
  const extra='\nname : "Synthetic // test"\nhttpApiExtraHeaders : {\n  "*" : "Example: test"\n}\n';
  for(const raw of [
    raceConfig.replace('bindIP','// bindIP'),
    raceConfig.replace('enableHttpApi','// enableHttpApi'),
    ...['""','"0.0.0.0"','"::"','"192.0.2.1"','"localhost"','127.0.0.1','"127.0.0.1 "']
      .map(ip=>raceConfig.replace('"127.0.0.1"',ip)),
    ...['true','"false"','0','true // enableHttpApi : false'].map(value=>raceConfig.replace('false',value)),
    ...['35201','35202','35203'].map(port=>raceConfig.replace(port,'8766')),
    raceConfig.replace('enableHttpApi : false','extra : {\n enableHttpApi : false\n}'),
    raceConfig+'\nBindIP : ""', raceConfig+'\n"enableHttpApi" : true',
    raceConfig+'\nenableHttpApi\n: true', raceConfig+'\n// comment\rbindIP : ""',
    raceConfig+'\n"enable\\u0048ttpApi" : true',raceConfig+'\nextra : 1, enableHttpApi : true',
    raceConfig.replace('bindIP :','bindIP ='),raceConfig+'\n/*',
  ]){
    fs.writeFileSync(file,raw+extra);
    assert.throws(run,error=>/server INI/.test(error.message)&&!error.message.includes('Synthetic'));
    assert.equal(fs.readFileSync(file,'utf8'),raw+extra);
  }
  for(const raw of [raceConfig+extra,'\ufeff'+raceConfig.replaceAll('\n','\r\n')+'\r\n// enableHttpApi : true',
    raceConfig.replace('enableHttpApi : false','"enableHttpApi" : false, // disabled')]){
    fs.writeFileSync(file,raw);
    assert.deepEqual(run(),{args:[],stopSignal:'CTRL_C_EVENT',timeoutMs:150000});
    assert.equal(fs.readFileSync(file,'utf8'),raw);
  }
});
