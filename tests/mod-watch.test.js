'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {gzipSync}=require('node:zlib');
const {createWatcher}=require('../engine/mod-watch');

function fixture(){
  const chunk='https://ccdn.thunderstore.io/live/blob-storage/sha256/'+'a'.repeat(64)+'.sh_demo.blob';
  const index='https://thunderstore.io/c/valheim/api/v1/package-listing-index/';
  const f={now:0,urls:[],alerts:[],local:[{id:'Test-Sky',installed:'1.2.0',staged:'1.2.0'}]};
  const data=[{full_name:'Test-Sky',versions:[
    {version_number:'1.3.0'},{version_number:'1.10.0'},
    {version_number:'8.0.0',is_active:false},{version_number:'9.0.0-rc'},
  ]}];
  const options={
    readVersions:async()=>f.local,
    clock:()=>f.now,
    onAlert:async event=>f.alerts.push(event),
    fetch:async (url,options)=>{
      assert.equal(options.method,'GET');
      assert.equal(options.credentials,'omit');
      assert.equal(options.redirect,'manual');
      f.urls.push(url);
      if(f.error)throw new Error('private network value');
      assert.ok(url===index||url===chunk);
      return new Response(gzipSync(JSON.stringify(url===index?[chunk]:data)));
    },
  };
  f.params={id:'instance',root:'private host',profile:'private profile',enabled:true};
  f.options=options;
  f.watcher=createWatcher(options);
  f.check=extras=>f.watcher.check({...f.params,...extras});
  return f;
}

test('explicit opt-in, metadata-only fetch, version comparison, throttling and one notification',async()=>{
  const f=fixture();
  assert.equal(await f.check({enabled:false}),null);
  assert.equal(f.urls.length,0);
  const [a,b]=await Promise.all([f.check(),f.check()]);
  assert.equal(a,b);
  assert.equal(a.items[0].available,'1.10.0');
  assert.equal(a.count,1);
  assert.equal(f.alerts.length,1);
  assert.equal(f.urls.length,2);
  assert.doesNotMatch(JSON.stringify([a,f.alerts,f.urls]),/private/);
  await f.check({force:true});
  assert.equal(f.urls.length,2);
  f.now+=31*60000;
  await f.check();
  assert.equal(f.urls.length,3);
  assert.equal(f.alerts.length,1);
  const other=createWatcher(f.options);
  await other.check({...f.params,signatures:a.signatures});
  assert.equal(f.alerts.length,1);
  f.watcher.forget('instance');
  assert.equal(f.watcher.status('instance'),null);
});

test('detects staged changes with no registry, backs off during failure, skips duplicate alerts',async()=>{
  const f=fixture();
  f.error=true;
  const a=await f.check();
  assert.match(a.error,/unavailable/);
  assert.doesNotMatch(a.error,/private/);
  assert.equal(a.count,0);
  f.local=[{id:'Test-Sky',installed:'1.0.0',staged:'2.0.0'}];
  f.now+=60001;
  const b=await f.check();
  assert.equal(b.items[0].status,'staged');
  assert.equal(f.alerts.length,1);
  await f.check({force:true});
  assert.equal(f.urls.length,1);
  assert.equal(f.alerts.length,1);
  f.error=false;f.now+=11*60000;
  assert.equal((await f.check()).error,'');
  assert.equal(f.alerts.length,1);
});

test('only trusts the official CDN and avoids disclosing private data on errors',async()=>{
  const f=fixture();
  for(const response of [
    ()=>new Response(JSON.stringify(['https://example.invalid/private'])),
    ()=>new Response('',{status:302,headers:{location:'https://example.invalid/private'}}),
  ]){
    let calls=0;
    const other=createWatcher({...f.options,fetch:async()=>{calls++;return response();}});
    const result=await other.check(f.params);
    assert.equal(calls,1);
    assert.equal(result.count,0);
    assert.match(result.error,/unavailable/);
    assert.equal(f.alerts.length,0);
  }
});

test('cancelling the watch suppresses pending checks and never sends an alert',async()=>{
  const f=fixture();
  let resolve;
  const other=createWatcher({...f.options,readVersions:()=>new Promise(r=>{resolve=r;})});
  const pending=other.check(f.params);
  other.forget('instance');
  resolve(f.local);
  assert.equal(await pending,null);
  assert.equal(f.urls.length,0);
  assert.equal(f.alerts.length,0);
});

test('a failed admin notification can be retried and a different instance shares the index',async()=>{
  const f=fixture();let retries=0;
  const other=createWatcher({...f.options,onAlert:async()=>{if(retries++===0)throw Error('private');}});
  const first=await other.check(f.params);
  assert.match(first.error,/retried/);
  assert.deepEqual(first.signatures,[]);
  f.now+=60001;
  assert.equal((await other.check(f.params)).signatures.length,1);
  await other.check({...f.params,id:'second'});
  assert.equal(retries,3);
  assert.equal(f.urls.length,2);
});
