'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const cp = require('node:child_process');
const crypto = require('node:crypto');
const {prepareRuntime} = require('../engine/nmrih-runtime');

const hashes = {
  'steamclient.dll':'9f1c2cfb80b8fe9410ec0b6deb80ca1e0f71b1056f540a5c8f747e0f02885a06',
  'tier0_s.dll':'c3330a005e28c62149b3ac8e035b3f0a8ac18a2e7da8bde30f87c9327e512eae',
  'vstdlib_s.dll':'c29e145cab716fb7dc6b726df2aa09539d41434c6aca1e7ea6a3fd7c35cfc4f7',
};
const names = Object.keys(hashes);
const windows = {skip:process.platform!=='win32'};
function image(name) {
  // Non-executable, inert PE-shaped input for architecture validation only.
  const bytes=Buffer.alloc(512);
  bytes.write('MZ');
  bytes.writeUInt32LE(64,60);
  bytes.write('PE',64);
  bytes.writeUInt16LE(0x14c,68);
  bytes.writeUInt16LE(0x2000,86);
  bytes.writeUInt16LE(0x10b,88);
  bytes.write(name,128);
  return bytes;
}

function fixture(t) {
  const parent=fs.realpathSync.native(__dirname);
  const base=fs.mkdtempSync(path.join(parent,'nm-stage-'));
  t.after(()=>{
    assert.equal(path.dirname(base),parent);
    assert.match(path.basename(base),/^nm-stage-[a-z0-9]{6}$/i);
    assert.equal(fs.realpathSync.native(base),base);
    fs.rmSync(base,{recursive:true,maxRetries:2});
  });
  const stage=fs.mkdtempSync(path.join(base,'.lwc-install-'));
  const owner=fs.lstatSync(stage,{bigint:true});
  const game=path.join(stage,'game'),bin=path.join(game,'bin');
  const tool=path.join(base,'tool'),steam=path.join(tool,'steamcmd.exe');
  const buildId='24996675';
  fs.mkdirSync(bin,{recursive:true});
  fs.mkdirSync(tool);
  fs.writeFileSync(steam,'fixture');
  const config=path.join(game,'server.cfg');
  fs.writeFileSync(config,'keep');
  fs.writeFileSync(path.join(game,'Serves-U-Right-Steam.receipt'),JSON.stringify({appId:317670,branch:'',buildId}));
  for(const name of names) {
    fs.writeFileSync(path.join(bin,name),'fixture:'+name);
    fs.writeFileSync(path.join(tool,name),image(name));
  }
  // No game files in the suite. Only exact synthetic sentinels stand for the
  // known broken fingerprints. Candidate and final hashes use real SHA-256.
  const hash=crypto.hash;
  t.mock.method(crypto,'hash',(algorithm,data,encoding)=>{
    const marker=names.find(name=>Buffer.from('fixture:'+name).equals(data));
    return marker?hashes[marker]:hash(algorithm,data,encoding);
  });
  const sign=t.mock.method(cp,'execFile',(exe,args,options,callback)=>{
    assert.equal(path.basename(exe),'powershell.exe');
    assert.equal(options.shell,false);
    assert.equal(options.windowsHide,true);
    assert.equal(options.env.GSC_STEAM_ROOT,tool);
    const script=Buffer.from(args.at(-1),'base64').toString('utf16le');
    assert.match(script,/Get-AuthenticodeSignature -LiteralPath/);
    assert.match(script,/SignerCertificate.Subject/);
    assert.match(script,/Status -ne 'Valid'/);
    assert.match(script,/\$v -ne \$version/);
    for(const name of ['steamcmd.exe',...names])assert.ok(script.includes("'"+name+"'"));
    callback(null,'11.36.18.21\r\n');
  });
  function untouched() {
    assert.equal(fs.readFileSync(config,'utf8'),'keep');
    for (const name of names)assert.equal(fs.readFileSync(path.join(bin,name),'utf8'),'fixture:'+name);
  }
  return {args:{stage,owner,steam,buildId},bin,config,sign,tool,untouched};
}

test('other Steam builds are untouched without opening any game or tool path',async()=>{
  for(const buildId of [undefined,'17953865','24996676'])assert.equal(await prepareRuntime({buildId}),null);
});
test('stages the entire signed x86 set and checks its installed inventory',windows,async t=>{
  const {args,bin,config,sign,tool}=fixture(t);
  const verify=await prepareRuntime(args);
  assert.equal(sign.mock.callCount(),1);
  assert.equal(fs.readFileSync(config,'utf8'),'keep');
  const entries=names.map(name=>{
    const file=fs.readFileSync(path.join(bin,name));
    assert.deepEqual(file,image(name));
    assert.deepEqual(fs.readFileSync(path.join(tool,name)),file);
    assert.equal(fs.statSync(path.join(bin,name)).nlink,1);
    return {path:'bin/'+name,sha256:crypto.hash('sha256',file,'hex')};
  });
  verify(entries);
  assert.throws(()=>verify(entries.slice(1)),/Valve/);
  entries[0].sha256='wrong';
  assert.throws(()=>verify(entries),/Valve/);
});
test('does not replace an unknown combination of vendor files',windows,async t=>{
  const {args,bin,sign}=fixture(t);
  fs.writeFileSync(path.join(bin,names[2]),'new release');
  assert.equal(await prepareRuntime(args),null);
  assert.equal(sign.mock.callCount(),0);
  assert.equal(fs.readFileSync(path.join(bin,names[2]),'utf8'),'new release');
  assert.deepEqual(fs.readdirSync(args.stage),['game']);
});
test('a changed staging identity, existing installation, process lock or wrong branch fails closed',windows,async t=>{
  const {args,untouched,sign}=fixture(t);
  await assert.rejects(prepareRuntime({...args,owner:{...args.owner,ino:0n}}),/Valve/);
  for(const key of ['.lwc-process.lock','.lwc-switch','game/.lwc-stock.json']) {
    const file=path.join(args.stage,key);
    fs.writeFileSync(file,'existing');
    await assert.rejects(prepareRuntime(args),/Valve/);
    fs.unlinkSync(file);
  }
  fs.writeFileSync(path.join(args.stage,'game','Serves-U-Right-Steam.receipt'),
    JSON.stringify({appId:317670,branch:'previous',buildId:args.buildId}));
  await assert.rejects(prepareRuntime(args),/Valve/);
  assert.equal(sign.mock.callCount(),0);
  untouched();
});
for (const fault of ['unsigned','wrong architecture','not a DLL','mixed release','changed while signed','shared file']) {
  test('rejects '+fault+' before replacing any game file',windows,async t=>{
    const {args,tool,sign,untouched}=fixture(t);
    const file=path.join(tool,names[2]);
    if (fault==='shared file')fs.linkSync(file,path.join(tool,'other'));
    if (fault==='unsigned')sign.mock.mockImplementationOnce((exe,argv,opts,cb)=>cb(Error('private tool path')));
    if (fault==='mixed release')sign.mock.mockImplementationOnce((exe,argv,opts,cb)=>cb(null,'11.36.18.21\n9.71.17.99'));
    if (fault==='changed while signed')sign.mock.mockImplementationOnce((exe,argv,opts,cb)=>{
      fs.writeFileSync(file,image('changed'));
      cb(null,'11.36.18.21');
    });
    if (fault==='wrong architecture' || fault==='not a DLL') {
      const bytes=image(names[2]);
      if(fault==='wrong architecture')bytes.writeUInt16LE(0x8664,68);
      else bytes.writeUInt16LE(0,86);
      fs.writeFileSync(file,bytes);
    }
    await assert.rejects(prepareRuntime(args),e=>/matching Valve Steam/.test(e.message)&&!e.message.includes('private tool'));
    untouched();
  });
}
