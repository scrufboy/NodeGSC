'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const fs=require('node:fs'),path=require('node:path'),{join}=path;
const {gate,read,save,exists,park}=require('./ownership.cjs');
const {fingerprint}=require('./world-sync.cjs');
function generate(dir, rev, content) {
  fs.mkdirSync(dir, { recursive: true });
  for (const ext of ['db2', 'fwl2', 'chunks', 'ok']) fs.writeFileSync(join(dir, '_main.' + rev + '.' + ext), content + ext);
  fs.writeFileSync(join(dir, '00_00__0_' + rev + '.chunk'), Buffer.alloc(615577, content.charCodeAt(0)));
  fs.writeFileSync(join(dir, '1e_10__1_0.chunk'), content + '-chunk');
}

const digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
async function fixture(t){
 const parent=fs.realpathSync.native(require('node:os').tmpdir());
 const base=fs.mkdtempSync(join(parent,'gsc-owner-')),instance=crypto.randomUUID();
 const inode=fs.lstatSync(base,{bigint:true}).ino;
 t.after(()=>{assert.equal(path.dirname(base),parent);assert.equal(fs.realpathSync.native(base),base);
   assert.equal(fs.lstatSync(base,{bigint:true}).ino,inode);fs.rmSync(base,{recursive:true,maxRetries:3});});
 const original=join(base,'windows'),source=join(original,'worlds_local','Example'),root=join(base,'fleet','instances',instance);
 generate(source,5,'old');generate(join(root,'data','worlds_local','Example'),6,'new');
 for(const dir of [join(original,'serverfiles'),join(root,'game')]){
  fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(join(dir,'valheim_server.exe'),'fixture');
 }
 for(const dir of [join(base,'private'),join(original,'configs')])fs.mkdirSync(dir);
 const sourcePid=join(original,'pid'),ownerExe=join(original,'manager');
 fs.writeFileSync(ownerExe,'demo');fs.writeFileSync(sourcePid,'-1');
 fs.writeFileSync(join(base,'verified.json'),'demo');
 fs.writeFileSync(join(original,'configs','WindowsGSM.cfg'),'autostart="1"\r\nautorestart="1"\r\nuntouched=42\r\n');
 save(join(base,'private','instance.json'),{instance,world:'Example',sourcePid});
 save(join(base,'private','coordinator.json'),{revision:1,instance,original,source,initial:await fingerprint(source),ownerExe,
  digest:digest('fixture'),manifest:digest('demo'),release:digest('demo')});
 return gate(base);
}
const ok=async()=>{};
test('exactly one launch path, verified transfer, round trip and original settings',async t=>{
 const g=await fixture(t);const st=await g.initialize(ok);
 assert(!exists(g.exe('windows'))&&exists(g.exe('node')));
 assert.equal(fs.readFileSync(g.cfg,'utf8'),'autostart="0"\r\nautorestart="0"\r\nuntouched=42\r\n');
 await g.mirror(st,ok);assert.equal(g.load().revision,6);
 await g.handoff('windows',ok);assert(exists(g.exe('windows'))&&!exists(g.exe('node')));
 assert.match(fs.readFileSync(g.cfg,'utf8'),/autostart="1"/);
 await g.handoff('node',ok);assert(exists(g.exe('node'))&&!exists(g.exe('windows')));
});
test('a live owner or divergent world blocks transfer',async t=>{
 const g=await fixture(t);await g.initialize(ok);
 await assert.rejects(g.handoff('windows',async()=>{throw Error('busy');}));
 fs.appendFileSync(join(g.worlds.windows,'_main.5.db2'),'fork');
 await assert.rejects(g.handoff('windows',ok),e=>e.code==='CONFLICT');
 assert(!exists(g.exe('windows'))&&exists(g.exe('node')));
});
test('missing or competing game files are never replaced',async t=>{
 const g=await fixture(t);const st=await g.initialize(ok);
 fs.writeFileSync(g.exe('windows'),'external update');
 await assert.rejects(g.mirror(st,ok));
 assert.throws(()=>park(g.exe('windows'),g.setup.digest,true));
 assert.equal(fs.readFileSync(g.exe('windows'),'utf8'),'external update');
});
