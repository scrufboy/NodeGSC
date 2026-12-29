'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {promisify} = require('node:util');
const execFile = promisify(require('node:child_process').execFile);

// Always pass paths as data, never interpolate a path into a PowerShell command.
async function signedSteamTool(file) {
  if (process.platform!=='win32' || typeof file!=='string' || !/^[a-z]:\\/i.test(file) ||
      !/^steamcmd\.exe$/i.test(path.basename(file)) || /[\x00-\x1f";+]/.test(file)) return false;
  try {
    const st = await fs.promises.lstat(file);
    if (!st.isFile() || st.nlink!==1 || (await fs.promises.realpath(file))!==file || !st.size) return false;
    const ps = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const command = [
      "$ErrorActionPreference='Stop'",
      '$s=Get-AuthenticodeSignature -LiteralPath $env:SW_STEAM_TOOL',
      "if($s.Status -ne 'Valid' -or $s.SignerCertificate.Subject -notmatch '^CN=Valve (?:Corp\\.|Corporation),'){exit 1}",
      "Write-Output 'Valve'"
    ].join(';');
    const {stdout} = await execFile(ps,['-NoLogo','-NonInteractive','-NoProfile','-Command',command],{
      env:{SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR,USERPROFILE:process.env.USERPROFILE,APPDATA:process.env.APPDATA,LOCALAPPDATA:process.env.LOCALAPPDATA,TEMP:process.env.TEMP,TMP:process.env.TMP,PSModulePath:path.join(path.dirname(ps),'Modules'),SW_STEAM_TOOL:file},windowsHide:true,timeout:22000,maxBuffer:4096
    });
    return stdout.trim()==='Valve';
  } catch {return false;}
}
module.exports={signedSteamTool};
