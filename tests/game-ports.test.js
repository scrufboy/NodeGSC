'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs');
const {renderArgs}=require('../engine/plugin-manifest');
const {collect}=require('../engine/library');
const {plugins,license}=require('../engine/game-ports.json');
const {plan,inspect,branchEntry,forProfile}=require('../engine/game-ports');

test('argument templates preserve token boundaries and omit absent groups',()=>{
  const run=args=>({run:{args}});
  assert.deepEqual(renderArgs(run([['-token','{gslt}'],'-host={name}','{param}','Map[?Slots={maxPlayers}][?Host={ip}]','{port+10}']),
    {name:'QA {name} [A]',param:['-option','A B'],port:5000,maxPlayers:3}),
    ['-host=QA {name} [A]','-option','A B','Map?Slots=3','5010']);
  assert.deepEqual(renderArgs(run([['+map','{map}']]),{map:['market','skirmish']}),['+map','market','skirmish']);
  for(const args of [['{unknown}'],['{prototype}'],['{port+1}'],['x\n'],['['],['{param}'],[[]],[{}],[['-one',[]]]])
    assert.throws(()=>renderArgs(run(args),{param:'-bad',port:65535}));
  assert.throws(()=>plan('__proto__'));
});

test('191 unique ports stay separate from the 99 server editions and preserve attribution',async()=>{
  const {ports,bundled}=await collect();
  assert.equal(ports.length,191);
  assert.deepEqual(ports.filter(p=>p.launchEvidence).map(p=>p.code).sort(),["armareforger","automobilista2","avorion","bt","corekeeper","cs","cscz","dmc","dod","gmod","hivepzbeta","hl2dm","hlof","ins","l4d2","mcbe","nmrih","nucleardawn","onset","projectzomboid","rcc","risingworld","terraria","tf2","tf2_64bit","tfc","vts","zps"]);
  assert.equal(new Set(ports.map(p=>p.code)).size,191);
  assert.equal(bundled.length,99);
  assert.equal(ports.filter(p=>p.adapter&&!p.adapter.startsWith('port-')).length,94);
  assert.equal(ports.filter(p=>p.steamLookup).length,160);
  assert.match(license,/MIT License/);
  assert.match(license,/Copyright .*Ohmcodes/);
  assert.equal(plugins.filter(p=>p.needsWork).length,114);
  const covered=new Set();
  for(const p of plugins){
    const row=ports.find(x=>x.code===p.code);
    assert.equal(row.source,'port');
    assert.match(p.origin,/^[a-f0-9]{64}$/);
    assert.ok(!('trial' in row));
    assert.deepEqual(row.preview,plan(p.code));
    if (p.target) {
      assert.equal(forProfile(p.target),p.code);
      for(const title of [p.target,...p.variants]){
        const base=bundled.find(b=>b.code===title);
        assert.equal(base.appId,row.appId);
        if(title===p.target) assert.equal(row.adapter,base.adapter);
        covered.add(title);
      }
    } else assert.equal(row.adapter,p.code==='pavlov'?null:'port-'+p.code);
  }
  assert.deepEqual(bundled.filter(p=>!covered.has(p.code)).map(p=>p.code).sort(),['SCUM','SDK2013','UT2004']);
});

for(const p of plugins) test('Plugin recipe • '+p.code,()=>{
  assert.match(p.code,/^[a-z0-9_-]+$/);
  assert.ok(p.port>0 && p.port<65536);
  for(const file of [p.executable,...p.configs].filter(Boolean)){
    assert.ok(file.split('/').every(c=>/^[a-z0-9_][a-z0-9_ .-]*$/i.test(c)&&!/[ .]$/.test(c)),file);
  }
  for(const params of [{},{name:'QA Host',map:'GameOne',port:27200,queryPort:27201,maxPlayers:8,param:['-test','A B']}]){
    const argv=plan(p.code,params);
    assert.ok(argv.every(s=>typeof s==='string' && s && !/[{}\r\n\x00]/.test(s)));
    assert.ok(!argv.includes('+sv_setsteamaccount'));
  }
  assert.equal(branchEntry(p.code,123456789),null);
  assert.equal(branchEntry(p.code,String(p.steam)),null);
  assert.equal(branchEntry(p.code,p.steam)?.appId??null,p.steam);
  assert.equal(inspect(__dirname,p.code).ready,false);
});

test('repairs preserve server paths, private settings and edition boundaries',()=>{
  assert.equal(branchEntry('factorio',894490),null);
  assert.equal(branchEntry('factorio',427520).appId,427520);
  const terraria=plan('terraria',{map:'Restored'});
  assert.equal(terraria[terraria.indexOf('-savedirectory')+1],'game/NodeGSCData');
  assert.ok(!terraria.includes('-autocreate'));
  assert.ok(terraria.includes('-noupnp'));
  assert.equal(terraria.filter(arg=>arg==='-nogns').length,1);
  assert.ok(terraria.includes('game/NodeGSCData/Restored.wld'));
  assert.ok(plan('risingworld',{port:4500}).includes('+Server_Port=4501'));
  assert.ok(plan('arkse').some(token=>token.includes('?listen')));
  assert.equal(plan('nmrih')[plan('nmrih').indexOf('-maxplayers')+1],'8');
  assert.ok(!plan('vrising',{gslt:'DummyToken'}).includes('DummyToken'));
});

test('file inspector checks local binaries without launching or reading configs',t=>{
  const dir=fs.mkdtempSync(path.join(fs.realpathSync.native(__dirname),'plugin-check-'));
  t.after(()=>{if(fs.realpathSync.native(dir)===dir)fs.rmSync(dir,{recursive:true});});
  const plug=plugins.find(p=>p.code==='palworld');
  const file=path.join(dir,plug.executable);
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file,'');
  assert.equal(inspect(dir,plug.code).ready,false);
  const header=Buffer.alloc(256);
  header.write('MZ'); header.writeUInt32LE(64,60); header.write('PE',64);
  header.writeUInt16LE(0x8664,68); header.writeUInt16LE(2,86); header.writeUInt16LE(0x20b,88);
  fs.writeFileSync(file,header);
  assert.equal(inspect(dir,plug.code).ready,true);
  fs.linkSync(file,path.join(dir,'other'));
  assert.equal(inspect(dir,plug.code).ready,false);
  assert.equal(inspect(dir,'../../test').ready,false);
  assert.equal(inspect(dir,'outworlder').ready,false);
});
