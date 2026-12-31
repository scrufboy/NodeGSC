'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const net=require('node:net');
const {once}=require('node:events');
const {rcon}=require('../engine/rcon');
const password='FixtureOnly2026';
async function fixture(t,denied=false){
  const commands=[];
  const server=net.createServer(socket=>{
    let pending=Buffer.alloc(0);
    socket.on('data',data=>{
      pending=Buffer.concat([pending,data]);
      while(pending.length>=4&&pending.length>=pending.readInt32LE()+4){
        const size=pending.readInt32LE(),id=pending.readInt32LE(4),type=pending.readInt32LE(8);
        const body=pending.toString('utf8',12,size+2);
        pending=pending.subarray(size+4);
        const reply=(id,type,text)=>{
          const packet=Buffer.alloc(14+Buffer.byteLength(text));
          packet.writeInt32LE(packet.length-4);
          packet.writeInt32LE(id,4);
          packet.writeInt32LE(type,8);
          packet.write(text,12);
          socket.write(packet.subarray(0,7));
          socket.write(packet.subarray(7));
        };
        if(type===3)reply(denied||body!==password?-1:id,2,'');
        if(type===2){commands.push(body);reply(id,0,'Server ');reply(id,0,'ready');}
        if(type===0)reply(id,0,'');
      }
    });
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  return {commands,send:(line,verify=async()=>true)=>rcon({running:true,pid:process.pid},
    {port:server.address().port,password},line,{verify})};
}
test('local RCON authenticates, joins split replies and rejects unowned listeners',async t=>{
  const f=await fixture(t);
  assert.equal(await f.send('status'),'Server ready');
  await assert.rejects(f.send('status',async()=>false));
  await assert.rejects(f.send('status\nquit'));
  assert.deepEqual(f.commands,['status']);
});
test('rejected RCON credentials never dispatch a command',async t=>{
  const f=await fixture(t,true);
  await assert.rejects(f.send('status'));
  assert.deepEqual(f.commands,[]);
});
