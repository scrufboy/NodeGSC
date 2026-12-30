'use strict';

// The public Windows 24996675 depot pairs a 9.71 Steam client with
// 10.26 support libraries. Its required imports do not all resolve.
// Only a new installation with this exact media may take the x86 trio
// together from the same signed, locally selected SteamCMD release.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const cp = require('node:child_process');

const original = new Map([
  ['steamclient.dll','9f1c2cfb80b8fe9410ec0b6deb80ca1e0f71b1056f540a5c8f747e0f02885a06'],
  ['tier0_s.dll','c3330a005e28c62149b3ac8e035b3f0a8ac18a2e7da8bde30f87c9327e512eae'],
  ['vstdlib_s.dll','c29e145cab716fb7dc6b726df2aa09539d41434c6aca1e7ea6a3fd7c35cfc4f7'],
]);
const failure = 'Could not verify a matching Valve Steam runtime for No More Room in Hell. Update the dedicated SteamCMD installation and retry.';
function check(ok) { if (!ok) throw Error(failure); }
function stat(file) {
  check(path.isAbsolute(file) && path.resolve(file) === file && !file.startsWith('\\\\'));
  const s = fs.lstatSync(file, {bigint:true});
  check((s.isDirectory() || (s.isFile() && s.nlink===1n)) && fs.realpathSync.native(file)===file);
  return s;
}
function sameDir(folder, owner) {
  const s = stat(folder);
  check(s.isDirectory() && s.dev===owner.dev && s.ino===owner.ino);
}
function regular(file) {
  const s = stat(file);
  check(s.isFile() && s.size>0n && s.size<=64n*1024n*1024n);
  return s;
}
function hash(file) {
  regular(file);
  return crypto.hash('sha256', fs.readFileSync(file), 'hex');
}
function x86(file) {
  regular(file);
  const bytes=fs.readFileSync(file);
  const offset=bytes.readUInt32LE(60);
  check(bytes.length>=512 && bytes.readUInt16LE(0)===0x5a4d && offset>=64 && offset<=bytes.length-26 &&
    bytes.readUInt32LE(offset)===0x4550 && bytes.readUInt16LE(offset+4)===0x14c &&
    (bytes.readUInt16LE(offset+22)&0x2000) && bytes.readUInt16LE(offset+24)===0x10b);
  return crypto.hash('sha256',bytes,'hex');
}

const script=String.raw`
$ErrorActionPreference='Stop'
$version=$null
foreach($name in 'steamcmd.exe','steamclient.dll','tier0_s.dll','vstdlib_s.dll'){
  $item=Get-Item -LiteralPath (Join-Path $env:GSC_STEAM_ROOT $name)
  $sig=Get-AuthenticodeSignature -LiteralPath $item.FullName
  if($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch '^CN=Valve (?:Corp\.|Corporation),'){exit 1}
  $v=$item.VersionInfo.FileVersion
  if($v -notmatch '^\d+\.\d+\.\d+\.\d+$' -or ($version -and $v -ne $version)){exit 1}
  $version=$v
}
Write-Output $version
`;
async function signedSet(folder) {
  const root=process.env.SystemRoot;
  const ps=path.join(root,'System32','WindowsPowerShell','v1.0','powershell.exe');
  // Windows can hard-link its system executable into the component store.
  check(path.isAbsolute(ps) && fs.lstatSync(ps).isFile() && !path.relative(ps,fs.realpathSync.native(ps)));
  const version=await new Promise((resolve,reject)=>{
    cp.execFile(ps,['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],
      {shell:false,windowsHide:true,timeout:45000,maxBuffer:8192,cwd:path.dirname(ps),
        env:{SystemRoot:root,WINDIR:root,TEMP:process.env.TEMP,TMP:process.env.TMP,USERPROFILE:process.env.USERPROFILE,
          LOCALAPPDATA:process.env.LOCALAPPDATA,APPDATA:process.env.APPDATA,PSModulePath:path.join(path.dirname(ps),'Modules'),
          GSC_STEAM_ROOT:folder}},
      (err,value)=>err?reject(err):resolve(value.trim()));
  });
  check(/^\d+\.\d+\.\d+\.\d+$/.test(version));
}

async function prepareRuntime({stage,owner,buildId,steam}) {
  if (process.platform!=='win32' || buildId!=='24996675') return null;
  try {
    check(/^\.lwc-install-[a-z0-9]{6}$/i.test(path.basename(stage)));
    sameDir(stage,owner);
    const game=path.join(stage,'game'), bin=path.join(game,'bin');
    const gameId=stat(game), binId=stat(bin);
    function fresh() {
      sameDir(stage,owner);
      sameDir(game,gameId);
      sameDir(bin,binId);
      for (const key of ['.lwc-process.lock','.lwc-switch','game/.lwc-stock.json']) {
        check(!fs.lstatSync(path.join(stage,key),{throwIfNoEntry:false}));
      }
      const file=path.join(game,'Serves-U-Right-Steam.receipt');
      check(regular(file).size<=512n && fs.readFileSync(file,'utf8')===
        JSON.stringify({appId:317670,branch:'',buildId}));
    }
    fresh();
    for(const [name,sha] of original) {
      if (hash(path.join(bin,name))!==sha) return null;
    }
    const folder=path.dirname(steam);
    check(/^steamcmd\.exe$/i.test(path.basename(steam)) && stat(folder).isDirectory() &&
      !folder.toLowerCase().startsWith(stage.toLowerCase()+path.sep) && folder!==stage);
    const tool=hash(steam);
    const candidates=new Map();
    for(const name of original.keys()) {
      const from=path.join(folder,name);
      const sha=x86(from);
      check(sha!==original.get(name));
      candidates.set(name,sha);
      // Stage new files separately. Never write through a vendor file.
      const copy=path.join(stage,name);
      fs.copyFileSync(from,copy,fs.constants.COPYFILE_EXCL);
      check(hash(copy)===sha);
    }
    await signedSet(folder);
    fresh();
    check(hash(steam)===tool);
    for (const [name,sha] of candidates) {
      check(hash(path.join(folder,name))===sha && hash(path.join(stage,name))===sha &&
        hash(path.join(bin,name))===original.get(name));
    }
    for(const name of candidates.keys()) {
      fresh();
      fs.renameSync(path.join(stage,name),path.join(bin,name));
    }
    // The installer hashes the entire stage before adoption. Include the
    // verified runtime in that check so no later file substitution is accepted.
    return entries=>{
      const media=new Map(entries.map(e=>[e.path,e.sha256]));
      for (const [name,sha] of candidates) check(media.get('bin/'+name)===sha);
    };
  } catch { throw Error(failure); }
}
module.exports={prepareRuntime};
