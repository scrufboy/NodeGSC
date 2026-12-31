'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {setImmediate:turn} = require('node:timers/promises');
const {createControl} = require('../engine/control');

// All sockets, HTTP calls, credentials and manager operations are fixtures.
const bot = ['test'.repeat(6),'testxx','mock'.repeat(10)].join('.');
const interactionToken = 'synthetic-interaction'.repeat(2);
const guild = '111111111111111111', channel = '222222222222222222', user = '333333333333333333';
const application = '444444444444444444', commandId = '555555555555555555';
const choice = (action='status',slot=1) => [
  {name:'action',type:3,value:action},{name:'slot',type:4,value:slot},
];
const commandList = 'https://discord.com/api/v10/applications/' + application + '/guilds/' + guild + '/commands';

function fixture(t) {
  const home = fs.mkdtempSync(path.resolve('bot-fixture-'));
  t.after(() => {
    if (path.dirname(home) === process.cwd() && fs.realpathSync.native(home) === home)
      fs.rmSync(home,{recursive:true,force:true});
  });
  const servers = [
    {id:'a',slot:1,game:'valheim',name:'PRIVATE',revision:3,running:false},
    {id:'b',slot:2,game:'zomboid',name:'PRIVATE',revision:4,running:true},
    {id:'c',slot:3,game:'practice',running:true},
    {id:'d',slot:4,game:'unturned',archived:true,running:false},
  ];
  const safeStorage = {
    isEncryptionAvailable:() => true,
    encryptString:s => Buffer.from(s).reverse(),
    decryptString:b => Buffer.from(b).reverse().toString('utf8'),
  };
  const sockets = [], calls = [], operations = [], jobs = [];
  const mock = {commands:[{name:'wgsm',type:1}],pause:false,ack:204};
  class Socket extends EventTarget {
    constructor(url) {super();this.url=url;this.sent=[];sockets.push(this);}
    send(s) {this.sent.push(JSON.parse(s));}
    close(code) {this.closed=true;this.dispatchEvent(Object.assign(new Event('close'),{code}));}
    packet(packet) {this.dispatchEvent(new MessageEvent('message',{data:JSON.stringify(packet)}));}
  }
  async function fetchImpl(url, opts) {
    const body = opts.body && JSON.parse(opts.body);
    calls.push({url,opts,body});
    if (url.endsWith('/gateway/bot')) return Response.json({
      url:mock.gateway || 'wss://gateway.discord.gg', session_start_limit:{remaining:100},
    });
    if (url === commandList && opts.method === 'GET') return Response.json(mock.commands);
    if (url === commandList && opts.method === 'POST') {
      const created = {...body,id:commandId,application_id:application,guild_id:guild};
      mock.commands.push(created);
      return Response.json(created,{status:201});
    }
    if (url === commandList+'/'+commandId && opts.method === 'PATCH') {
      const existing = mock.commands.find(c=>c.id===commandId);
      return Response.json(Object.assign(existing, body));
    }
    if (url.endsWith('/callback')) return new Response(null,{status:mock.ack});
    if (url.endsWith('/messages/@original')) return Response.json({});
    throw Error('Unexpected request');
  }
  const open = () => {
    const client = createControl({home,safeStorage,servers:()=>servers,
      enqueue:fn => mock.pause ? new Promise(resolve => jobs.push(() => resolve(fn()))) : fn(),
      act:async body => {operations.push(body);if (mock.fail) throw Error('PRIVATE '+bot);},
      WebSocketImpl:Socket,fetchImpl,
    });
    t.after(() => client.close());
    return client;
  };
  const client = open();
  const settings = {revision:0,enabled:true,guild,channel,token:bot,grants:[
    {user,server:'a',actions:['status','start','backup']},
    {user,server:'b',actions:['stop','restart']},
  ]};
  async function ready() {
    await turn();
    const socket = sockets.at(-1);
    socket.packet({op:10,d:{heartbeat_interval:45000}});
    socket.packet({op:0,t:'READY',s:1,d:{
      user:{id:application,bot:true},application:{id:application},
      session_id:'mock-session',resume_gateway_url:'wss://gateway.discord.gg',
    }});
    await turn();
    return socket;
  }
  async function boot() {
    await client.save(settings);
    const socket = await ready();
    assert.equal(client.status().state,'online');
    return socket;
  }
  let seq = 0;
  async function send(patch={}, data={}) {
    const id = (600000000000000000n + BigInt(++seq)).toString();
    sockets.at(-1).packet({op:0,t:'INTERACTION_CREATE',s:seq+1,d:{
      id,type:2,application_id:application,guild_id:guild,channel_id:channel,
      member:{user:{id:user}},token:interactionToken,
      data:{type:1,id:commandId,name:'nodegsc',options:choice(),...data},...patch,
    }});
    await turn();
    return id;
  }
  return {home,servers,safeStorage,client,settings,open,sockets,calls,operations,jobs,mock,boot,ready,send};
}

test('controls are opt-in, encrypted, masked and reject incomplete or excessive grants', async t => {
  const {home,safeStorage,client,settings,calls,sockets} = fixture(t);
  client.start();
  assert.equal(client.status().enabled,false);
  for (const patch of [
    {guild:'bad'}, {channel:123}, {token:'bad'}, {grants:[]}, {revision:1},
    {grants:[settings.grants[0],settings.grants[0]]},
    ...['c','d','missing'].map(server => ({grants:[{user,server,actions:['status']}]})),
    ...['command','restore','install','__proto__'].map(op => ({grants:[{user,server:'a',actions:[op]}]})),
  ]) await assert.rejects(client.save({...settings,...patch}),err => err.expose && !err.message.includes(bot));
  safeStorage.getSelectedStorageBackend = () => 'basic_text';
  await assert.rejects(client.save(settings), /storage/);
  delete safeStorage.getSelectedStorageBackend;
  const saved = await client.save({...settings,enabled:false});
  assert.equal(saved.configured,true);
  assert.equal(JSON.stringify(saved).includes(bot),false);
  assert.ok(!fs.readFileSync(path.join(home,'discord-control.dat')).includes(bot));
  assert.equal(calls.length,0);
  assert.equal(sockets.length,0);
});

test('one guild-scoped command is registered without touching existing commands, then safely reused', async t => {
  const {open,client,boot,ready,mock,calls} = fixture(t);
  const socket = await boot();
  assert.equal(socket.url,'wss://gateway.discord.gg/?v=10&encoding=json');
  assert.equal(socket.sent[0].op,2);
  assert.equal(socket.sent[0].d.intents,0);
  assert.equal(mock.commands.length,2);
  assert.equal(mock.commands[0].name,'wgsm');
  const posts = () => calls.filter(c => c.opts.method !== 'GET');
  assert.equal(posts().length,1);
  assert.equal(posts()[0].url,commandList);
  assert.equal(posts()[0].opts.method,'POST');
  assert.equal(posts()[0].body.name,'nodegsc');
  assert.equal(posts()[0].body.description,'Manage an allowed Node GSC server slot');
  assert.equal(posts()[0].body.default_member_permissions,'0');
  assert.ok(!JSON.stringify(posts()[0].body).includes('PRIVATE'));
  socket.packet({op:1});
  assert.equal(socket.sent.at(-1).op,1);
  socket.packet({op:11});
  client.close();
  assert.ok(socket.closed);
  const second = open();
  second.start();
  await ready();
  assert.equal(second.status().state,'online');
  assert.equal(posts().length,1);
  second.close();
  mock.commands.at(-1).description='Manage an allowed Serves-U-Right server slot';
  const legacy = open();
  legacy.start();
  await ready();
  assert.equal(legacy.status().state,'online');
  assert.equal(posts().length,1);
  legacy.close();
  mock.commands.pop();
  const third = open();
  third.start();
  await ready();
  assert.equal(third.status().state,'conflict');
  assert.equal(posts().length,1);
});

test('existing unrelated /nodegsc command and unsafe gateway destination fail closed', async t => {
  const {client,settings,mock,ready,calls,sockets} = fixture(t);
  mock.commands.push({name:'nodegsc',type:1,description:'Different use'});
  await client.save(settings);
  await ready();
  assert.equal(client.status().state,'conflict');
  assert.ok(calls.every(c => c.opts.method === 'GET'));
  assert.ok(sockets[0].closed);
  mock.gateway = 'wss://gateway.discord.gg.example.invalid';
  await client.save(client.status());
  await turn();
  assert.equal(client.status().state,'offline');
  assert.equal(sockets.length,1);
});

test('Discord context, channel, guild, user, command ID, slot and grants must all match', async t => {
  const {boot,send,calls,operations} = fixture(t);
  await boot();
  const count = calls.length;
  for (const patch of [
    {guild_id:channel},{channel_id:guild},{user:{id:user}},{context:1},{member:null},{type:4},
    {member:{user:{id:user,bot:true}}},{application_id:user},{token:'bad/path'},
  ]) await send(patch,{options:choice('start')});
  await send({},{name:'wgsm',options:choice('start')});
  await send({},{id:user,options:choice('start')});
  assert.equal(calls.length,count);
  await send({member:{user:{id:guild}}},{options:choice('start')});
  for (const options of [
    choice('command'),choice('stop'),choice('start',2),choice('restart',1),
    choice('status',3),choice('status',4),choice('start','1'),
    [...choice('start'),{name:'text',value:'PRIVATE'}],
  ]) await send({},{options});
  assert.equal(operations.length,0);
  for (const call of calls.slice(count)) {
    assert.equal(call.body.type,4);
    assert.equal(call.body.data.flags,64);
    assert.equal(call.body.data.content,'Command unavailable.');
    assert.equal(call.opts.headers.Authorization,undefined);
  }
});

test('status and mutation replies are ephemeral and never return secrets, names or instance data', async t => {
  const {boot,send,calls,operations,mock} = fixture(t);
  await boot();
  const n = calls.length;
  const first = await send();
  await send({id:first});
  assert.equal(calls.length,n+1);
  assert.match(calls.at(-1).body.data.content,/Server 1 · Stopped/);
  const next = await send({},{options:choice('start')});
  await send({id:next},{options:choice('start')});
  assert.equal(calls.at(-2).body.type,5);
  assert.equal(calls.at(-2).body.data.flags,64);
  assert.equal(calls.at(-1).opts.method,'PATCH');
  assert.equal(calls.at(-1).body.content,'Server 1 · Start completed.');
  assert.deepEqual(operations,[{action:'start',id:'a',revision:3}]);
  await send({},{options:choice('start')});
  assert.equal(operations.length,1);
  mock.fail = true;
  await send({},{options:choice('stop',2)});
  assert.equal(operations.length,2);
  assert.match(calls.at(-1).body.content,/Operation failed/);
  for (const call of calls.slice(n)) {
    assert.equal(call.opts.headers.Authorization,undefined);
    assert.equal(call.opts.redirect,'error');
    assert.equal(call.opts.credentials,'omit');
    if (call.body.type === 4 || call.body.type === 5) assert.equal(call.body.data.flags,64);
    else assert.ok(call.url.endsWith('/messages/@original'));
    assert.ok(!JSON.stringify(call.body).includes(bot));
    assert.ok(!JSON.stringify(call.body).includes(interactionToken));
    assert.ok(!JSON.stringify(call.body).includes('PRIVATE'));
  }
});

test('failed ephemeral confirmation prevents dispatch; backups and restarts enforce running state', async t => {
  const {boot,send,mock,operations} = fixture(t);
  await boot();
  mock.ack = 400;
  await send({},{options:choice('start')});
  assert.equal(operations.length,0);
  mock.ack = 204;
  await send({},{options:choice('backup')});
  await send({},{options:choice('restart',2)});
  assert.deepEqual(operations,[
    {id:'a',revision:3,action:'backup'},{id:'b',revision:4,action:'restart'},
  ]);
});

test('queued work revalidates identity, eligibility, state, revision and permissions before dispatch', async t => {
  for (const change of [
    ({servers}) => { servers[0].archived = true; },
    ({servers}) => { servers[0].revision++; },
    ({servers}) => { servers[0].running = true; },
    ({servers}) => { servers[0].blocked = true; },
    ({servers}) => { servers[0].id = 'other'; },
    ({servers}) => { servers[0].slot = 8; },
    ({servers}) => { servers[0].task = 'busy'; },
    ({safeStorage}) => {safeStorage.isEncryptionAvailable = () => false;},
    ({client}) => client.close(),
    ({client}) => client.save({...client.status(),enabled:false}),
  ]) {
    const f = fixture(t);
    await f.boot();
    f.mock.pause = true;
    await f.send({},{options:choice('start')});
    assert.equal(f.jobs.length,1);
    await change(f);
    f.jobs.shift()();
    await turn();
    assert.deepEqual(f.operations,[]);
  }
});

test('gateway disconnect and credential revocation leave no command channel active', async t => {
  const {client,boot,send,operations,home,open} = fixture(t);
  const socket = await boot();
  socket.close(4004);
  assert.equal(client.status().state,'credentials');
  await send({},{options:choice('start')});
  assert.equal(operations.length,0);
  const file = path.join(home,'discord-control.dat');
  fs.writeFileSync(file,'bad');
  const corrupt = open();
  assert.equal(corrupt.status().locked,true);
  assert.equal(corrupt.status().enabled,false);
  await corrupt.save({revision:0,reset:true});
  assert.equal(fs.existsSync(file),false);
});
test('explicit connection upgrades a matching legacy command in place', async t=>{
  const {boot,mock,calls}=fixture(t);
  mock.commands.push({name:'sur',type:1,description:'Manage an allowed Serves-U-Right server slot',
    application_id:application,guild_id:guild,id:commandId,default_member_permissions:'0',
    options:[{name:'action',type:3,required:true,choices:['status','start','stop','restart','backup'].map(value=>({value}))},
      {name:'slot',type:4,required:true,min_value:1,max_value:200}]});
  await boot();
  assert.deepEqual(mock.commands.map(c=>c.name),['wgsm','nodegsc']);
  assert.equal(calls.filter(c=>c.opts.method==='PATCH').length,1);
});

test('player counts require a grant and unknown player counts stay unknown',async t=>{
  const {boot,send,settings,servers,calls}=fixture(t);
  settings.grants[1].actions.push('players');
  await boot();
  await send({},{options:choice('players',1)});
  assert.equal(calls.at(-1).body.data.content,'Command unavailable.');
  await send({},{options:choice('players',2)});
  assert.match(calls.at(-1).body.data.content,/unavailable/);
  Object.assign(servers[1],{players:2,slots:20});
  await send({},{options:choice('players',2)});
  assert.equal(calls.at(-1).body.data.content,'Server 2 · Players 2 / 20');
});

test('updates require an explicit grant and an installed, stopped instance',async t=>{
  const {boot,send,settings,servers,operations}=fixture(t);
  settings.grants[0].actions.push('update');
  await boot();
  await send({},{options:choice('update')});
  assert.equal(operations.length,0);
  servers[0].installed=true;
  await send({},{options:choice('update')});
  assert.deepEqual(operations,[{id:'a',revision:3,action:'update'}]);
});
