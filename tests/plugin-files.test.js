'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {inspect}=require('../engine/game-ports');
const {plugins}=require('../engine/game-ports.json');

// Small inert file headers only. The inspector must never load a binary.
function win64(){
  const bytes=Buffer.alloc(128);
  bytes.write('MZ');
  bytes.writeUInt32LE(64,60);
  bytes.write('PE',64);
  bytes.writeUInt16LE(0x8664,68);
  bytes.writeUInt16LE(0x22,86);
  bytes.writeUInt16LE(0x20b,88);
  return bytes;
}
const jvm=['jre64/bin/server/jvm.dll','java/projectzomboid.jar','natives/ZNetJNI64.dll',
  'media/scripts/generated/items.txt'];
const expected={
  valheim:['UnityPlayer.dll','valheim_server_Data/Managed/Assembly-CSharp.dll',
    'valheim_server_Data/Plugins/x86_64/steam_api64.dll'],
  unt:['UnityPlayer.dll','Unturned_Data/Managed/Assembly-CSharp.dll','Bundles/core.masterbundle','Maps/PEI/Level.dat'],
  projectzomboid:jvm,
  hivepzbeta:jvm,
};
for(const [code,files] of Object.entries(expected)){
  test(code+' rejects an executable alone, missing, empty or linked runtime files and incompatible images',t=>{
    const base=fs.realpathSync.native(__dirname);
    const folder=fs.mkdtempSync(path.join(base,'plugin-files-'));
    t.after(()=>{
      if(path.dirname(folder)===base && fs.realpathSync.native(folder)===folder)
        fs.rmSync(folder,{recursive:true,force:true});
    });
    const put=(name,content='inert')=>{
      const file=path.join(folder,name);
      fs.mkdirSync(path.dirname(file),{recursive:true});
      fs.writeFileSync(file,content);
      return file;
    };
    const check=()=>inspect(folder,code).ready;
    const exe=plugins.find(p=>p.code===code).executable;
    put(exe,win64());
    assert.equal(check(),false);
    for(const file of files)put(file);
    assert.equal(check(),true);
    for(const file of files){
      const abs=path.join(folder,file);
      fs.unlinkSync(abs);
      assert.equal(check(),false,file);
      put(file,'');
      assert.equal(check(),false,file);
      put(file);
      const other=path.join(folder,'other');
      fs.linkSync(abs,other);
      assert.equal(check(),false,file);
      fs.unlinkSync(other);
      assert.equal(check(),true,file);
    }
    put(exe,'empty placeholder');
    assert.equal(check(),false);
    for(const [pos,value] of [[68,0x14c],[86,0x2002],[88,0x10b]]){
      const bad=win64();
      bad.writeUInt16LE(value,pos);
      put(exe,bad);
      assert.equal(check(),false);
    }
    put(exe,win64());
    assert.equal(check(),true);
    // A junction cannot satisfy the game directory check, even when it
    // points at otherwise valid files within the same disposable fixture.
    const child=path.join(folder,files.at(-1).split('/')[0]);
    const renamed=path.join(folder,'held');
    fs.renameSync(child,renamed);
    fs.symlinkSync(renamed,child,process.platform==='win32'?'junction':'dir');
    try{assert.equal(check(),false);}finally{fs.unlinkSync(child);}
  });
}
