'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const cp = require('node:child_process');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { once } = require('node:events');
const { reserveInsTcp } = require('../engine/ins-port');

const windows = { skip: process.platform !== 'win32' };
const fixturePort = 44084;

test('Insurgency refuses malformed ports before spawning any helper', async t => {
  const spawn = t.mock.method(cp, 'spawn', () => { throw Error('unexpected'); });
  for (const value of [undefined, null, 0, 1023, 65534, 65535, 44084.5, '44084', NaN, '44084;echo']) {
    await assert.rejects(reserveInsTcp(value), /valid Windows Insurgency port/);
  }
  assert.equal(spawn.mock.callCount(), 0);
});

function fixture(t, output) {
  const child = Object.assign(new EventEmitter(), {
    exitCode:null, signalCode:null, stdin:new PassThrough(), stdout:new PassThrough(),
  });
  const exit = () => {
    if (child.exitCode !== null) return;
    child.exitCode = 0;
    child.emit('exit', 0);
    child.emit('close', 0);
  };
  child.stdin.once('finish',exit);
  const spawn = t.mock.method(cp, 'spawn', () => {
    queueMicrotask(() => {
      if(output===null)exit();
      else for(const chunk of output)child.stdout.write(chunk);
    });
    return child;
  });
  return {child,exit,spawn};
}

test('only a fixed handshake confirms both address families and an unexpected exit reports loss', windows, async t => {
  const {exit,spawn}=fixture(t,['HE','LD\r\n']);
  const guard=await reserveInsTcp(fixturePort);
  assert.ok(guard.held());
  const [file,args,opt]=spawn.mock.calls[0].arguments;
  assert.equal(file,require('node:path').join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'));
  assert.equal(opt.shell,false);
  assert.ok(opt.windowsHide);
  assert.equal(opt.env.GSC_INS_TCP,String(fixturePort));
  assert.ok(!('PATH' in opt.env));
  const source=Buffer.from(args.at(-1),'base64').toString('utf16le');
  assert.match(source,/DualMode=\$true/);
  assert.match(source,/ExclusiveAddressUse=\$true/);
  assert.match(source,/::IPv6Any/);
  assert.doesNotMatch(source,/\.Listen\(|\.Connect\(|Firewall|Invoke-Expression|Stop-Process|taskkill|\.Kill\(/i);
  exit();
  await guard.lost;
  assert.equal(guard.held(),false);
  await guard.release();
});

test('a normal release is idempotent and does not raise a lost guard alarm', windows, async t => {
  fixture(t,['HELD\n']);
  const guard=await reserveInsTcp(65533);
  let lost=false;
  guard.lost.then(()=>{lost=true;});
  const closing=guard.release();
  assert.equal(guard.held(),false);
  assert.equal(guard.release(),closing);
  await closing;
  assert.equal(lost,false);
});

for(const [name,output] of [['malformed reply',['UNKNOWN\n']],['premature exit',null],['extra data',['HELD\n','bad']]]) {
  test('refuses '+name+' without leaking helper data', windows, async t=>{
    fixture(t,output);
    await assert.rejects(reserveInsTcp(fixturePort),/TCP port 44084 could not be reserved/);
  });
}

test('Windows reservation blocks competing TCP binds, keeps UDP available and releases on request',
  {...windows,timeout:85000}, async t => {
    const server=net.createServer();
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    const {port}=server.address();
    await new Promise(resolve=>server.close(resolve));
    if(port>65533){t.skip('No room for the two adjacent Insurgency ports');return;}
    const guard=await reserveInsTcp(port);
    t.after(()=>guard.release());
    assert.equal(guard.held(),true);
    const udp=require('node:dgram').createSocket('udp4');
    t.after(()=>udp.close());
    udp.bind(port,'127.0.0.1');
    await once(udp,'listening');
    assert.equal(udp.address().port,port);
    const tryTcp=()=>new Promise(resolve=>{
      const candidate=net.createServer();
      candidate.once('error',error=>resolve(error.code));
      candidate.listen({host:'127.0.0.1',port,exclusive:true},()=>candidate.close(()=>resolve('available')));
    });
    assert.ok(['EADDRINUSE','EACCES'].includes(await tryTcp()));
    assert.equal(guard.held(),true);
    await guard.release();
    assert.equal(guard.held(),false);
    assert.equal(await tryTcp(),'available');
  });
