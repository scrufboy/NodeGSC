'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const https=require('node:https');
const {EventEmitter}=require('node:events');
const {PassThrough,Readable}=require('node:stream');
const {randomBytes}=require('node:crypto');
const {setTimeout:wait}=require('node:timers/promises');
const {runtime}=require('./runtime.cjs');
const {connection,client}=require('./client.cjs');
const {bind}=require('./transport.cjs');

const json=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const practice={game:'practice',name:'Local test',world:'LocalWorld',port:27411,slots:4,backupOnStop:true};
function fixture(t){
  const parent=fs.realpathSync.native(os.tmpdir());
  const root=fs.mkdtempSync(path.join(parent,'node-gsc-runtime-'));
  const owned=fs.lstatSync(root,{bigint:true});
  const home=path.join(root,'fleet'),priv=path.join(root,'private');
  const key=path.join(priv,'vault.key'),store=path.join(home,'fleet.json');
  fs.mkdirSync(home,{mode:0o700});
  fs.mkdirSync(priv,{mode:0o700});
  fs.writeFileSync(key,randomBytes(32),{flag:'wx',mode:0o600});
  let service;
  async function open(){
    assert.equal(service,undefined);
    service=await runtime(root,{fixture:true});
    return service;
  }
  async function close(){
    if(service)await service.close();
    service=undefined;
  }
  t.after(async()=>{
    await close();
    const current=fs.lstatSync(root,{bigint:true});
    assert.equal(path.dirname(root),parent);
    assert.match(path.basename(root),/^node-gsc-runtime-[a-zA-Z0-9]{6}$/);
    assert.equal(fs.realpathSync.native(root),root);
    assert.ok(owned.dev===current.dev && owned.ino===current.ino && !current.isSymbolicLink());
    fs.rmSync(root,{recursive:true,maxRetries:3});
  });
  return {root,key,store,priv,open,close,
    instance:id=>path.join(home,'instances',id),
    action:(action,args={})=>service.dispatch('action',{action,...args}),
    fleet:()=>service.dispatch('fleet')};
}

test('serial mutations reject a stale edit and keep processing after failures',async t=>{
  const f=fixture(t);
  const service=await f.open();
  const {id}=await f.action('create',practice);
  const revision=(await f.fleet()).servers[0].revision;
  const [first,stale,next]=await Promise.allSettled([
    f.action('edit',{...practice,id,revision,slots:5}),
    f.action('edit',{...practice,id,revision,slots:6}),
    f.action('edit',{...practice,id,revision:revision+1,slots:7})
  ]);
  assert.equal(first.status,'fulfilled');
  assert.equal(stale.status,'rejected');
  assert.match(stale.reason.message,/Settings changed/);
  assert.equal(next.status,'fulfilled');
  const current=json(f.store).servers[0];
  assert.equal(current.revision,revision+2);
  assert.equal(current.slots,7);
  assert.equal((await f.fleet()).servers[0].task,null);
  await f.close();
  await assert.rejects(service.dispatch('fleet'),/stopping/);
});

test('practice-only dispatch rejects native games, arbitrary methods, private branches and credentials without echo',async t=>{
  const f=fixture(t);
  const service=await f.open();
  const canary=randomBytes(18).toString('hex');
  const {id}=await f.action('create',{...practice,password:canary,token:canary});
  const fleet=await f.fleet();
  assert.equal(fleet.service,true);
  assert.equal(fleet.live,false);
  assert.deepEqual(fleet.games.map(x=>x.id),['practice']);
  assert.ok(fleet.servers[0].serviceManaged);
  for(const action of ['password','install','update','shell','importFolder','distribute','delete']){
    await assert.rejects(f.action(action,{id,password:canary}),e=>!e.message.includes(canary));
  }
  for(const game of ['valheim','valheim-crossplay','zomboid','unknown'])
    await assert.rejects(f.action('create',{...practice,game,name:'Other',port:27415}));
  await assert.rejects(f.action('edit',{...practice,id,branch:'beta'}));
  await assert.rejects(service.dispatch('action',Object.create({action:'start',id})));
  for(const method of ['shell','stopService','join','secrets','setStartup'])
    await assert.rejects(service.dispatch(method,id,canary));
  assert.ok(!JSON.stringify([await f.fleet(),await service.dispatch('detail',id),json(f.store)]).includes(canary));
  assert.equal(fs.existsSync(path.join(f.instance(id),'service.credential')),false);
});

test('cold startup selects only persisted practice rows and clean shutdown verifies a backup and ZIP', {timeout:45000}, async t=>{
  const f=fixture(t);
  await f.open();
  const manual=await f.action('create',practice);
  const {id}=await f.action('create',{...practice,name:'Automatic',world:'Automatic',port:27415,autoStart:true});
  await f.close();
  const service=await f.open();
  const plan=await service.startup();
  assert.deepEqual(plan.map(x=>[x.id,x.status]),[[id,'started']]);
  const dir=f.instance(id), world=path.join(dir,'data','practice-world.json');
  const deadline=Date.now()+15000;
  while(!fs.existsSync(world)&&Date.now()<deadline)await wait(25);
  assert.equal(json(world).saves,1);
  const {servers}=await f.fleet();
  assert.equal(servers.find(s=>s.id===id).running,true);
  assert.equal(servers.find(s=>s.id===manual.id).running,false);
  assert.deepEqual(fs.readdirSync(path.join(f.instance(manual.id),'data')),[]);
  await assert.rejects(f.action('edit',{...practice,id,slots:8}),/Stop the server/);
  await assert.rejects(f.action('archive',{id}));
  await assert.rejects(f.action('backup',{id}));
  const canary=randomBytes(18).toString('hex');
  await assert.rejects(f.action('command',{id,line:'status\n'+canary}),e=>!e.message.includes(canary));
  await f.action('command',{id,line:'status'});
  await f.close();
  assert.equal(fs.existsSync(path.join(dir,'.lwc-process.lock')),false);
  assert.equal(json(world).saves,2);
  const reopened=await f.open();
  const row=(await f.fleet()).servers.find(s=>s.id===id);
  assert.ok(!row.running&&!row.blocked&&row.autoStart);
  const detail=await reopened.dispatch('detail',id);
  assert.equal(detail.backups.length,1);
  assert.equal(detail.zips.length,1);
  assert.equal(detail.backups[0].createdAt,row.latest);
  assert.equal(detail.zips[0].name,row.latestZip);
  assert.ok(detail.zips[0].size>0);
  assert.deepEqual(json(path.join(dir,'backups',detail.backups[0].name,'data','practice-world.json')),json(world));
  assert.ok(!JSON.stringify([json(f.store),detail]).includes(canary));
});

test('unresolved process and storage markers block startup and modification without erasing evidence',async t=>{
  const f=fixture(t);
  const service=await f.open();
  const {id}=await f.action('create',{...practice,autoStart:true});
  for(const marker of ['.lwc-process.lock','.lwc-switch']){
    const file=path.join(f.instance(id),marker);
    fs.writeFileSync(file,'{invalid',{flag:'wx'});
    assert.ok((await f.fleet()).servers[0].blocked);
    assert.equal((await service.startup())[0].status,'skipped');
    await assert.rejects(f.action('start',{id}));
    await assert.rejects(f.action('edit',{...practice,id}));
    assert.equal(fs.readFileSync(file,'utf8'),'{invalid');
    fs.unlinkSync(file);
  }
  assert.deepEqual(fs.readdirSync(path.join(f.instance(id),'data')),[]);
});

test('malformed service store, duplicate IDs, native fixture profiles and invalid key files fail closed',async t=>{
  const f=fixture(t);
  await f.open();
  await f.action('create',practice);
  await f.close();
  const state=json(f.store), row=state.servers[0];
  for(const bad of [null,[],[row,row],[{...row,game:'valheim',autoStart:true}],[{...row,branch:'beta'}],[{...row,id:'../wrong'}]]){
    const data=bad===null?'{':JSON.stringify({...state,servers:bad.length?bad:undefined});
    fs.writeFileSync(f.store,data);
    await assert.rejects(f.open());
    assert.equal(fs.readFileSync(f.store,'utf8'),data);
  }
  fs.writeFileSync(f.store,JSON.stringify(state));
  fs.writeFileSync(f.key,randomBytes(31));
  await assert.rejects(f.open());
  fs.writeFileSync(f.key,randomBytes(32));
  fs.linkSync(f.key,path.join(f.priv,'fixture-link'));
  await assert.rejects(f.open());
});

test('client rejects malformed endpoint metadata, shared markers and oversized requests before networking',async t=>{
  const f=fixture(t);
  const marker=path.join(f.root,'connection.json');
  const config={port:31021,token:randomBytes(32).toString('hex'),ca:'-----BEGIN CERTIFICATE-----'};
  t.mock.method(https,'request',()=>assert.fail('Unexpected socket request.'));
  for(const bad of [{port:0},{port:65536},{port:'31021'},{token:'invalid'},{ca:'invalid'}]){
    fs.writeFileSync(marker,JSON.stringify({...config,...bad}));
    assert.throws(()=>connection(f.root),/credentials/);
  }
  fs.writeFileSync(marker,JSON.stringify(config));
  await assert.rejects(client(f.root)('action','x'.repeat(65536)),/too large/);
  fs.linkSync(marker,path.join(f.root,'fixture-link'));
  assert.throws(()=>connection(f.root),/installation/);
});

test('offline HTTPS adapter restricts loopback dispatch, authenticates each request and redacts internal errors',async t=>{
  const f=fixture(t);
  const marker=path.join(f.root,'connection.json');
  const config={port:31021,token:randomBytes(32).toString('hex'),ca:'-----BEGIN CERTIFICATE-----'};
  fs.writeFileSync(marker,JSON.stringify(config));
  fs.writeFileSync(path.join(f.priv,'transport.pfx'),'fixture');
  let handler,bound,closed=false,override={};
  // Only the HTTPS boundary is simulated. No socket, certificate or port is used.
  t.mock.method(https,'createServer',(options,route)=>{
    assert.equal(options.minVersion,'TLSv1.2');
    handler=route;
    return Object.assign(new EventEmitter(),{
      listen(settings,ready){bound=settings;ready();},
      close(done){closed=true;done();},closeAllConnections(){}
    });
  });
  t.mock.method(https,'request',(options,receive)=>{
    assert.equal(options.host,'127.0.0.1');
    assert.equal(options.port,config.port);
    assert.equal(options.rejectUnauthorized,true);
    assert.equal(options.ca,config.ca);
    const req=new EventEmitter();
    req.setTimeout=()=>{};
    req.end=payload=>{
      const request=Object.assign(Readable.from([payload]),{
        method:options.method,url:options.path,socket:{remoteAddress:'127.0.0.1'},
        headers:{host:options.host+':'+options.port,authorization:options.headers.Authorization,
          'content-length':options.headers['Content-Length'],'content-type':options.headers['Content-Type']},
        ...override
      });
      const reply=new PassThrough();
      reply.writeHead=(code,headers)=>{
        assert.equal(headers['Cache-Control'],'no-store');
        reply.statusCode=code;
        receive(reply);
      };
      handler(request,reply).catch(err=>req.emit('error',err));
    };
    return req;
  });
  const socket=await bind(f.root);
  t.after(()=>socket.close());
  assert.deepEqual(bound,{host:'127.0.0.1',port:config.port,exclusive:true});
  const call=client(f.root);
  await assert.rejects(call('fleet'),/unavailable/);
  let dispatches=0;
  const canary=randomBytes(18).toString('hex');
  socket.activate(async(method,...args)=>{
    dispatches++;
    if(method==='failure')throw Error(canary);
    if(method==='denied')throw Object.assign(Error('Action unavailable.'),{expose:true});
    return {method,args};
  });
  assert.deepEqual(await call('detail','id'),{method:'detail',args:['id']});
  await assert.rejects(call('failure'),e=>e.expose===true&&!e.message.includes(canary)&&/request failed/i.test(e.message));
  await assert.rejects(call('denied'),/Action unavailable/);
  for(const changed of [{method:'GET'},{socket:{remoteAddress:'192.0.2.1'}},{url:'/elsewhere'}]){
    override=changed;
    await assert.rejects(call('fleet'),/unavailable/);
  }
  override={};
  fs.writeFileSync(marker,JSON.stringify({...config,token:randomBytes(32).toString('hex')}));
  await assert.rejects(call('fleet'),/unavailable/);
  assert.equal(dispatches,3);
  assert.equal(closed,false);
});

test('headless profile review and encrypted bot settings survive worker restart',async t=>{
  const {integrations}=require('./runtime.cjs');
  const f=fixture(t), key=fs.readFileSync(f.key), home=path.dirname(f.store);
  const id=require('node:crypto').randomUUID();
  const row={id,slot:1,game:'valheim-crossplay',installed:true,running:false};
  const profile=path.join(f.root,'profiles','1');
  const plugin=path.join(profile,'BepInEx','plugins','Example-Utility');
  fs.mkdirSync(plugin,{recursive:true});
  fs.mkdirSync(path.join(f.instance(id),'game'),{recursive:true});
  fs.writeFileSync(path.join(plugin,'manifest.json'),JSON.stringify({name:'Utility',version_number:'1.0.0',dependencies:[]}));
  fs.writeFileSync(path.join(plugin,'Utility.dll'),'fixture');
  const mods=require('../engine/mods');
  const manager={fleet:()=>({servers:[row]}),modAlert:()=>{},modAction:(id,folder,op,params)=>{
    assert.equal(folder,profile);
    const input={root:f.instance(id),profile:folder};
    return op==='apply'?mods.apply({...input,...params,stopped:true}):mods.preview(input);
  }};
  const open=()=>integrations(f.root,home,key,manager,fn=>fn());
  const first=open();
  t.after(()=>first.close());
  const review=await first.mods(id,'choose');
  assert.equal(review.items[0].status,'install');
  await first.mods(id,'apply',{revision:review.revision,packages:['Example-Utility']});
  first.watch(id,'settings',true);
  const password='FixtureSecretOnly';
  const saved=await first.control.save({enabled:false,revision:0,grants:[],guild:'',channel:'',endpoints:[{server:id,port:27015,password}]});
  assert.doesNotMatch(JSON.stringify(saved),/FixtureSecretOnly/);
  assert.equal(fs.readFileSync(path.join(home,'discord-control.dat')).includes(password),false);
  first.close();
  const next=open();t.after(()=>next.close());
  assert.equal(next.watch(id,'status').linked,true);
  assert.equal((await next.mods(id,'refresh')).items[0].status,'current');
  assert.equal(next.control.status().endpoints[0].configured,true);
  assert.throws(()=>next.watch('unconfigured','status'));
  next.watch(id,'settings',false);
});
