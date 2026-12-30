'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {preview,apply,versions,verifyManagedPlugins}=require('../engine/mods');

async function file(at,value){
  await fs.mkdir(path.dirname(at),{recursive:true});
  await fs.writeFile(at,value);
}
async function exists(at){
  try{await fs.lstat(at);return true;}catch(e){if(e.code==='ENOENT')return false;throw e;}
}
async function fixture(t){
  const base=await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()),'lwc-mod-fixture-'));
  t.after(async()=>{await fs.rm(base,{recursive:true,force:true});});
  const root=path.join(base,'instance'), game=path.join(root,'game'), profile=path.join(base,'profile');
  const src=path.join(profile,'BepInEx','plugins'), dst=path.join(game,'BepInEx','plugins');
  await fs.mkdir(game,{recursive:true});
  await fs.mkdir(src,{recursive:true});
  const opts={root,profile};
  const pkg=async(id,version='1.0.0',dependencies=[])=>{
    const name=id.split('-')[1],folder=path.join(src,id);
    await file(path.join(folder,'manifest.json'),JSON.stringify({name, version_number:version,dependencies,description:'private text'}));
    await file(path.join(folder,name+'.dll'),version);
    return folder;
  };
  const scan=()=>preview(opts);
  const install=async(packages,revision)=>apply({...opts,packages,revision:revision||(await scan()).revision,stopped:true});
  return {base,root,game,profile,src,dst,pkg,opts,scan,install};
}

async function capacityFixture(t) {
  const f=await fixture(t);
  const id='Azumatt-MaxPlayerCount';
  const relative=path.join('BepInEx','config','Azumatt.MaxPlayerCount.cfg');
  const config=path.join(f.game,relative), profileConfig=path.join(f.profile,relative);
  const body='\uFEFF[General]\r\n# MaxPlayerCount = 3\r\nMaxPlayerCount \t= 1  \r\nKeep = private text\r\n';
  const capacity={game:'valheim',slots:64,revision:5};
  await f.pkg(id);
  await file(path.join(f.game,'BepInEx','core','BepInEx.dll'),'loader');
  await file(profileConfig,'MaxPlayerCount = 33');
  await file(config,body);
  await f.install([id]);
  const review=(extra={})=>preview({...f.opts,capacity,...extra});
  const repair=(revision,extra={})=>apply({...f.opts,capacity,revision,packages:[],approveCapacity:true,stopped:true,...extra});
  return {...f,id,config,profileConfig,body,capacity,review,repair};
}

test('separate stopped-only limit approval edits one field, preserving BOM, comments, CRLF, profile and plugin receipts',async t=>{
  const f=await capacityFixture(t);
  const receipt=path.join(f.root,'.lwc-addons.json'), initial=await fs.readFile(receipt);
  const view=await f.review(), limit=view.capacity;
  assert.equal(limit.status,'ready');
  assert.equal(limit.current,1);
  assert.equal(limit.slots,64);
  assert.doesNotMatch(JSON.stringify(view),/private text|fixture|\.cfg|\.dll/);
  assert.notEqual(limit.revision,view.revision);
  await assert.rejects(f.repair(view.revision),/Refresh/);
  await assert.rejects(f.repair(limit.revision,{packages:[f.id]}),/separately/);
  await assert.rejects(f.repair(limit.revision,{approveCapacity:false}));
  await assert.rejects(f.repair(limit.revision,{stopped:false}),/Stop/);
  assert.equal(await fs.readFile(f.config,'utf8'),f.body);
  assert.deepEqual(await f.repair(limit.revision),{installed:0,updated:0,files:1,slots:64});
  assert.equal(await fs.readFile(f.config,'utf8'),f.body.replace('= 1  ','= 64  '));
  assert.equal(await fs.readFile(f.profileConfig,'utf8'),'MaxPlayerCount = 33');
  assert.deepEqual(await fs.readFile(receipt),initial);
  assert.equal((await f.review()).capacity.status,'matched');
  await assert.rejects(f.repair(limit.revision),/Refresh/);
  assert.equal(await exists(path.join(f.root,'.lwc-switch')),false);
});

test('slot approval binds the manager revision, game, server config, profile and process lock',async t=>{
  const f=await capacityFixture(t);
  const revision=(await f.review()).capacity.revision;
  for(const changed of [{slots:9},{revision:6},{game:'valheim-crossplay'},{game:'practice'}]){
    await assert.rejects(f.repair(revision,{capacity:{...f.capacity,...changed}}),/Refresh/);
  }
  const lock=path.join(f.root,'.lwc-process.lock');
  await file(lock,'busy');
  assert.equal((await f.review({running:true})).capacity,undefined);
  await assert.rejects(f.repair(revision),/lock/);
  await fs.unlink(lock);
  await f.pkg('Team-Other');
  await assert.rejects(f.repair(revision),/Refresh/);
  const fresh=(await f.review()).capacity.revision;
  const edited=f.body+'Local = changed\r\n';
  await file(f.config,edited);
  await assert.rejects(f.repair(fresh),/Refresh/);
  assert.equal(await fs.readFile(f.config,'utf8'),edited);
  await f.repair((await f.review()).capacity.revision);
  assert.equal(await fs.readFile(f.config,'utf8'),edited.replace('= 1  ','= 64  '));
});

test('capacity respects crossplay and Steam limits, and ignores dormant, unowned and edited mod files',async t=>{
  const f=await capacityFixture(t);
  for(const [game,slots,status] of [['valheim',65,'range'],['valheim',1,'matched'],
    ['valheim-crossplay',11,'range'],['valheim-crossplay',10,'ready']]){
    const capacity={...f.capacity,game,slots};
    const limit=(await f.review({capacity})).capacity;
    assert.equal(limit.status,status);
    if(status==='ready')await f.repair(limit.revision,{capacity});
    else await assert.rejects(f.repair(limit.revision,{capacity}));
  }
  assert.equal((await f.review()).capacity.current,10);
  const dll=path.join(f.dst,f.id,'MaxPlayerCount.dll');
  const before=await fs.readFile(dll);
  await file(dll,'changed');
  assert.equal((await f.review()).capacity,undefined);
  await file(dll,before);
  await fs.unlink(path.join(f.root,'.lwc-addons.json'));
  assert.equal((await f.review()).capacity,undefined);
  await fs.unlink(dll);
  assert.equal((await f.review()).capacity,undefined);
});

test('capacity rejects shared, missing or ambiguous settings without blocking package updates or importing profile config',async t=>{
  const f=await capacityFixture(t);
  for(const value of [f.body+'maxplayercount=7','MaxPlayerCount = 0','MaxPlayerCount = 15;echo',
    Buffer.from([0xff,0xff]),'Unknown = 7']){
    await file(f.config,value);
    assert.equal((await f.review()).capacity.status,'unavailable');
  }
  await file(f.config,f.body);
  await fs.link(f.config,path.join(f.base,'other.cfg'));
  assert.equal((await f.review()).capacity.status,'unavailable');
  await fs.unlink(f.config);
  await f.pkg(f.id,'2.0.0');
  const view=await f.review();
  assert.equal(view.capacity.status,'unavailable');
  const result=await apply({...f.opts,stopped:true,capacity:f.capacity,revision:view.revision,packages:[f.id]});
  assert.equal(result.updated,1);
  assert.equal(await exists(f.config),false);
});

test('a competing configuration edit at the switch boundary survives instead of being overwritten',async t=>{
  const f=await capacityFixture(t);
  const rename=fs.rename;
  const competing=f.body.replace('Keep = private text','Keep = concurrent change');
  t.mock.method(fs,'rename',async(from,to)=>{
    if(from===f.config && path.basename(path.dirname(to))==='prior')await file(f.config,competing);
    return rename(from,to);
  });
  await assert.rejects(f.repair((await f.review()).capacity.revision),/changed/);
  assert.equal(await fs.readFile(f.config,'utf8'),competing);
  assert.equal(await exists(path.join(f.root,'.lwc-switch')),false);
});

test('failed limit switch rolls back the server config and allows fresh approval with unchanged manager slots',async t=>{
  const f=await capacityFixture(t);
  const rename=fs.rename;
  let failed=false;
  t.mock.method(fs,'rename',async(from,to)=>{
    if(!failed && to===f.config && path.basename(path.dirname(from))==='new'){
      failed=true;
      throw new Error('private path');
    }
    return rename(from,to);
  });
  await assert.rejects(f.repair((await f.review()).capacity.revision),e=>!e.message.includes('private'));
  assert.equal(failed,true);
  assert.equal(await fs.readFile(f.config,'utf8'),f.body);
  assert.equal(await exists(path.join(f.root,'.lwc-switch')),false);
  await f.repair((await f.review()).capacity.revision);
  assert.equal((await f.review()).capacity.status,'matched');
});

test('r2modman package preview honors disabled packages and pins, excludes configs and metadata',async t=>{
  const f=await fixture(t);
  const ids=['Team-Sky','Team-Idle','LocalOnly-Utility','Team-LocalOnly_Map','Team-Risky','Team-Legacy'];
  for(const id of ids)await f.pkg(id);
  await file(path.join(f.profile,'mods.yml'),ids.map(id=>[
    '- manifestVersion: 1','  name: '+id,'  authorName: Team','  enabled: '+(id!=='Team-Idle'),'  icon: private string',
  ].join('\n')).join('\n'));
  await file(path.join(f.src,'Team-Sky','nested','asset.bundle'),'asset');
  await file(path.join(f.src,'Team-Sky','config','other.dll'),'excluded');
  for(const name of ['install.ps1','config.cfg','profile.json','icon.png','cmd.exe']){
    await file(path.join(f.src,'Team-Sky',name),'private text');
  }
  await file(path.join(f.src,'Team-Risky','LocalOnly.plugin.dll'),'pinned');
  await file(path.join(f.src,'Team-Legacy','Legacy.dll.old'),'disabled');
  const settings=path.join(f.game,'BepInEx','config','settings.cfg');
  await file(settings,'server value');
  const p=await f.scan();
  assert.equal(p.manager,'r2modman');
  assert.equal(p.loader,false);
  const map=Object.fromEntries(p.items.map(i=>[i.id,i.status]));
  assert.deepEqual(map,{'LocalOnly-Utility':'pinned','Team-Idle':'disabled','Team-LocalOnly_Map':'pinned',
    'Team-Legacy':'disabled','Team-Risky':'pinned','Team-Sky':'install'});
  assert.doesNotMatch(JSON.stringify(p),/private|fixture|\.cfg|\.dll|\.ps1|\.exe/);
  for(const id of ids.slice(1))await assert.rejects(f.install([id],p.revision));
  assert.deepEqual(await f.install(['Team-Sky'],p.revision),{installed:1,updated:0,files:2});
  assert.deepEqual((await fs.readdir(path.join(f.dst,'Team-Sky'))).sort(),['Sky.dll','nested']);
  assert.equal(await fs.readFile(settings,'utf8'),'server value');
  assert.equal(await fs.readFile(path.join(f.src,'Team-Sky','install.ps1'),'utf8'),'private text');
});

test('Gale hard-linked source is copied privately and disabled files are never installed',async t=>{
  const f=await fixture(t);
  await file(path.join(f.profile,'profile.json'),JSON.stringify({mods:[{name:'Team-Sleep',enabled:false}]}));
  await file(path.join(f.game,'BepInEx','core','BepInEx.dll'),'fixture');
  await f.pkg('Team-Sleep');
  const folder=await f.pkg('Team-Active','1.0.0',['denikson-BepInExPack_Valheim-5.4.0']);
  const cached=path.join(f.base,'cache.dll');
  await fs.link(path.join(folder,'Active.dll'),cached);
  const p=await f.scan();
  assert.equal(p.manager,'Gale');
  assert.equal(p.loader,true);
  assert.equal(p.items.find(i=>i.id==='Team-Sleep').status,'disabled');
  await f.install(['Team-Active'],p.revision);
  const installed=path.join(f.dst,'Team-Active','Active.dll');
  assert.equal((await fs.stat(installed)).nlink,1);
  await fs.writeFile(cached,'cache changed');
  assert.equal(await fs.readFile(installed,'utf8'),'1.0.0');
});

test('requires selected dependency versions and refuses missing dependencies, cycles and DLL conflicts',async t=>{
  const f=await fixture(t);
  await f.pkg('One-Core','1.0.0');
  await f.pkg('Two-Thing','1.0.0',['One-Core-1.0.0']);
  await f.pkg('Three-Need','1.0.0',['One-Core-2.0.0']);
  await f.pkg('Cycle-A','1.0.0',['Cycle-B-1.0.0']);
  await f.pkg('Cycle-B','1.0.0',['Cycle-A-1.0.0']);
  await f.pkg('Duplicate-Core');
  const p=await f.scan();
  await assert.rejects(f.install(['Two-Thing'],p.revision),/dependenc/);
  await assert.rejects(f.install(['Three-Need','One-Core'],p.revision),/too old/);
  await assert.rejects(f.install(['Cycle-A','Cycle-B'],p.revision),/cycle/);
  await assert.rejects(f.install(['One-Core','Duplicate-Core'],p.revision),/same filename/);
  assert.equal(await exists(f.dst),false);
  await f.install(['Two-Thing','One-Core'],p.revision);
  assert.equal((await f.scan()).items.find(i=>i.id==='Two-Thing').status,'current');
  await f.pkg('Two-Thing','1.1.0',['One-Core-1.0.0']);
  assert.deepEqual(await f.install(['Two-Thing']),{installed:0,updated:1,files:1});
});

test('updates only unchanged managed folders, protecting custom content and downgrades',async t=>{
  const f=await fixture(t);
  await f.pkg('Team-A','2.0.0');await f.pkg('Team-B');await f.pkg('Team-C');await f.pkg('Team-D');
  const unmanaged=path.join(f.dst,'Team-C','C.dll');
  await file(unmanaged,'custom');
  await file(path.join(f.dst,'D.dll'),'loose');
  await f.install(['Team-A','Team-B']);
  await f.pkg('Team-A','1.0.0'); await f.pkg('Team-B','2.0.0');
  const local=path.join(f.dst,'Team-B','user.cfg');
  await file(local,'save me');
  const p=await f.scan();
  assert.ok(p.items.every(i=>i.status==='protected'));
  await assert.rejects(f.install(['Team-B'],p.revision));
  assert.equal(await fs.readFile(unmanaged,'utf8'),'custom');
  assert.equal(await fs.readFile(local,'utf8'),'save me');
});

test('requires stopped state and unchanged selection, rejects links, locks and overlap',async t=>{
  const f=await fixture(t);
  const folder=await f.pkg('Team-Sky');
  const p=await f.scan();
  await assert.rejects(apply({...f.opts,packages:['Team-Sky'],revision:p.revision,stopped:false}),/Stop/);
  await assert.rejects(f.install(['../escape'],p.revision),/Choose/);
  await file(path.join(folder,'Sky.dll'),'edited');
  await assert.rejects(f.install(['Team-Sky'],p.revision),/changed/);
  await assert.rejects(preview({root:f.root,profile:f.game}),/outside/);
  for(const marker of ['.lwc-process.lock','.lwc-switch']){
    const at=path.join(f.root,marker);await file(at,'held');
    await assert.rejects(f.scan(),/locks/);await fs.unlink(at);
  }
  const target=path.join(f.base,'elsewhere');await fs.mkdir(target);
  const junction=path.join(folder,'junction');
  await fs.symlink(target,junction,process.platform==='win32'?'junction':'dir');
  await assert.rejects(f.scan(),/Links/);await fs.unlink(junction);
  await fs.mkdir(path.dirname(f.dst),{recursive:true});
  await fs.symlink(target,f.dst,process.platform==='win32'?'junction':'dir');
  await assert.rejects(f.scan(),/Links/);
  assert.deepEqual(await fs.readdir(target),[]);
});

test('rollback restores the previous DLLs and index after a mid-batch switch failure',async t=>{
  const f=await fixture(t);
  await f.pkg('One-A'); await f.pkg('Two-B');
  await f.install(['One-A','Two-B']);
  const db=path.join(f.root,'.lwc-addons.json'),before=await fs.readFile(db);
  await f.pkg('One-A','2.0.0');await f.pkg('Two-B','2.0.0');
  const rename=fs.rename;
  let failed=false;
  t.mock.method(fs,'rename',async(a,b)=>{
    if(!failed && path.basename(path.dirname(a))==='new' && path.basename(a)==='Two-B'){
      failed=true;throw new Error('simulated private filesystem error');
    }
    return rename(a,b);
  });
  await assert.rejects(f.install(['One-A','Two-B']),e=>!e.message.includes('private'));
  assert.equal(failed,true);
  assert.deepEqual(await fs.readFile(db),before);
  for(const id of ['One-A','Two-B']){
    assert.equal(await fs.readFile(path.join(f.dst,id,id.split('-')[1]+'.dll'),'utf8'),'1.0.0');
  }
  assert.equal(await exists(path.join(f.root,'.lwc-switch')),false);
  assert.ok((await f.scan()).items.every(i=>i.status==='update'));
});

test('watch and read-only preview allow a running instance, apply still refuses the lock',async t=>{
  const f=await fixture(t);
  await f.pkg('Team-Test');
  await f.install(['Team-Test']);
  await f.pkg('Team-Test','2.0.0');
  await file(path.join(f.root,'.lwc-process.lock'),'held');
  const p=await preview({...f.opts,running:true});
  assert.equal(p.items[0].status,'update');
  await assert.rejects(f.install(['Team-Test'],p.revision),/locks/);
  const open=fs.open;
  t.mock.method(fs,'open',async (name,...args)=>{
    assert.match(name,/manifest\.json$|\.lwc-addons\.json$/);
    return open(name,...args);
  });
  assert.deepEqual(await versions(f.opts),[{id:'Team-Test',installed:'1.0.0',staged:'2.0.0'}]);
});

test('loader activation accepts only verified plugin trees and empty plugin directories',async t=>{
  const f=await fixture(t);
  assert.equal(await verifyManagedPlugins(f.root),true);
  await fs.mkdir(f.dst,{recursive:true});
  assert.equal(await verifyManagedPlugins(f.root),true);
  await f.pkg('Team-Active');
  await f.install(['Team-Active']);
  assert.equal(await verifyManagedPlugins(f.root),true);
  const loose=path.join(f.dst,'unmanaged.dll');
  await file(loose,'custom');
  assert.equal(await verifyManagedPlugins(f.root),false);
  await fs.unlink(loose);
  await file(path.join(f.dst,'Team-Active','Active.dll'),'modified');
  assert.equal(await verifyManagedPlugins(f.root),false);
  await assert.rejects(f.install(['Team-Active']),error=>error.expose===true);
});

test('reserved namespace families and custom DLLs stay pinned across variant names',async t=>{
  const f=await fixture(t);
  const ids=['LocalOnlyBeta-Map','LocalOnlyDev-Utility','Team-LocalOnlyFixture','Team-Ordinary'];
  for(const id of ids)await f.pkg(id);
  await file(path.join(f.src,'Team-Ordinary','LocalOnly.Map.dll'),'private fixture');
  const p=await f.scan();
  assert.equal(p.items.length,4);
  assert.ok(p.items.every(i=>i.status==='pinned'));
  await assert.rejects(f.install(ids,p.revision));
  assert.equal(await exists(f.dst),false);
});

test('JSON in mods.yml respects enabled flags, empty lists, duplicates and unlisted folders',async t=>{
  const f=await fixture(t);
  const names=['Team-Allowed','Team-Disabled','Team-Unlisted','Team-Duplicate','Team-Unclear'];
  for(const id of names)await f.pkg(id);
  const target=path.join(f.profile,'mods.yml');
  await file(target,JSON.stringify([{name:names[0],enabled:true},{name:names[1],enabled:false},
    {name:names[3],enabled:true},{name:names[3],enabled:true},{name:names[4],enabled:'true'}]));
  const p=await f.scan();
  assert.deepEqual(p.items.filter(x=>x.status==='install').map(x=>x.id),[names[0]]);
  assert.deepEqual((await versions(f.opts)).map(x=>x.id),[names[0]]);
  await file(target,'[]');assert.equal((await versions(f.opts)).length,0);
  assert.ok((await f.scan()).items.every(x=>x.status==='disabled'));
  await file(target,'[{');await assert.rejects(f.scan(),/could not be verified/);
});
test('large assets stream across the old size limit and changed approvals never write',async t=>{
  const f=await fixture(t),id='Team-Large';
  const folder=await f.pkg(id);
  const dll=path.join(folder,'Large.dll'),size=129*1024*1024+27;
  await fs.truncate(dll,size);
  const initial=await f.scan();
  assert.equal(initial.items[0].status,'install');
  await fs.appendFile(dll,'fixture');
  await assert.rejects(f.install([id],initial.revision),/changed/);
  assert.equal(await exists(path.join(f.dst,id)),false);
  await f.install([id]);assert.equal((await f.scan()).items[0].status,'current');
  assert.equal((await fs.stat(path.join(f.dst,id,'Large.dll'))).size,size+7);
  await fs.truncate(dll,513*1024*1024);await assert.rejects(f.scan(),/size limit/);
});
