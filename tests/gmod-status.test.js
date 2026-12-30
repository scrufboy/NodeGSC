'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {monitor,countPlayers}=require('../engine/gmod-status');
const host={name:'Local game',port:33970,map:'gm_construct',slots:4};
const sample='hostname : Local game\r\nudp/ip  : 127.0.0.1:33970\r\nmap     : gm_construct at: 0 0 0\r\nplayers : 2 humans, 1 bots (4 max)\r\n';
test('Source status requires the requested game, address, player line and exact capacity',()=>{
  assert.equal(countPlayers(sample,host),2);
  assert.equal(countPlayers(sample.replace('2 humans','0 humans'),host),0);
  for(const field of ['Local game','gm_construct','127.0.0.1','4 max','2 humans','players :'])
    assert.equal(countPlayers(sample.replace(field,'no match'),host),null,field);
  for(const data of [sample+sample,sample.replace('33970','339700'),sample.replace('2 humans','5 humans'),sample.padEnd(66000)])assert.equal(countPlayers(data,host),null);
});
test('private status accepts only a fixed command and discards the full response',async()=>{
  const writes=[];
  const p=monitor({write:s=>writes.push(s)},host);
  assert.equal(p.swallow('old log'),false);
  const result=p.read();
  assert.equal(await p.read(),null);
  assert.ok(p.swallow(sample.slice(0,18)));
  assert.ok(p.swallow(sample.slice(18)));
  assert.equal(await result,2);
  assert.equal(p.swallow('next log'),false);
  assert.deepEqual(writes,['status\r']);
  const stale=p.read();
  p.swallow(sample);
  p.cancel();
  assert.equal(await stale,null);
  assert.equal(await monitor({write(){throw Error();}},host).read(),null);
});
