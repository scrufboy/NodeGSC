#requires -Version 7.2
# Installs only the isolated Node GSC service, never another manager or an existing service.
[CmdletBinding()]
param([Parameter(Mandatory)][string]$Stage,[switch]$Register,
      [string]$ManifestHash,[string]$OperatorSid,[switch]$CheckOnly)
$ErrorActionPreference='Stop'
$Stage=[IO.Path]::GetFullPath($Stage)
$expected=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..\obj'))
if((Split-Path -Parent $Stage) -cne $expected -or (Split-Path -Leaf $Stage) -cnotmatch '^service-stage-[0-9a-f]{32}$'){throw 'Unexpected staging path'}
$payload=Join-Path $Stage 'payload'
$target=Join-Path ([Environment]::GetFolderPath('ProgramFiles')) 'Node GSC Service'
$data=Join-Path ([Environment]::GetFolderPath('CommonApplicationData')) 'NodeGSC'
$manifest=Join-Path $Stage 'stage-manifest.json'
$helper=Join-Path $PSScriptRoot 'Initialize-Endpoint.ps1'
$sc=Join-Path ([Environment]::SystemDirectory) 'sc.exe'
$identity=[Security.Principal.WindowsIdentity]::GetCurrent()
$admin=[Security.Principal.WindowsPrincipal]::new($identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
function Assert-NodeGscPath([string]$File) {
    for($p=Get-Item -LiteralPath $File -Force;$null -ne $p;$p=if($p.PSIsContainer){$p.Parent}else{$p.Directory}){
        if($p.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Unexpected filesystem redirect'}
    }
}
function Read-NodeGscManifest {
    Assert-NodeGscPath $payload
    $entries=Get-ChildItem -LiteralPath $payload -Recurse -Force
    if($entries|Where-Object {$_.Attributes -band [IO.FileAttributes]::ReparsePoint}){throw 'Links in service payload'}
    $table=[ordered]@{}
    foreach($e in ($entries |Where-Object {!$_.PSIsContainer}|Sort-Object FullName)){
        $key=$e.FullName.Substring($payload.Length+1)
        if($key -notmatch '^(host|dotnet|program)\\' -or $key -match '(^|\\)\.\.?\\|:'){throw 'Invalid service file'}
        $table[$key]=(Get-FileHash -LiteralPath $e.FullName).Hash
    }
    foreach($required in 'host\NodeGSC.ServiceHost.exe','program\node.exe','program\service\daemon.cjs'){
        if(!$table.Contains($required)){throw 'Incomplete service payload'}
    }
    $table['@setup']=(Get-FileHash -LiteralPath $helper).Hash
    if(Test-Path -LiteralPath "$Stage\steamcmd.exe"){
        Assert-NodeGscPath "$Stage\steamcmd.exe"
        $table['@steam']=(Get-FileHash -LiteralPath "$Stage\steamcmd.exe").Hash
    }
    return $table
}
function Set-NodeGscAccess([string]$Folder,[string]$Rights,[switch]$Operator){
    $acl=[Security.AccessControl.DirectorySecurity]::new()
    $acl.SetAccessRuleProtection($true,$false)
    foreach($entry in @(@('S-1-5-18','FullControl'),@('S-1-5-32-544','FullControl'),@($serviceSid,$Rights))){
        $sid=[Security.Principal.SecurityIdentifier]::new($entry[0])
        $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($sid,$entry[1],'ContainerInherit,ObjectInherit','None','Allow'))
    }
    if($Operator){
        $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($identity.User,'ReadAndExecute','None','None','Allow'))
    }
    Set-Acl -LiteralPath $Folder -AclObject $acl
}
function Invoke-NodeGscSc([string[]]$Arguments){
    & $sc @Arguments | Out-Null
    if($LASTEXITCODE){throw "SCM error $LASTEXITCODE"}
}
if(!$CheckOnly -and ((Get-Service -Name NodeGSC -ErrorAction SilentlyContinue) -or (Test-Path -LiteralPath $data) -or (Test-Path -LiteralPath $target))){throw 'Existing service or storage detected. First installation only.'}
if(!$Register){
    $list=Read-NodeGscManifest
    [IO.File]::WriteAllText($manifest,($list|ConvertTo-Json -Compress),[Text.UTF8Encoding]::new($false))
    $ManifestHash=(Get-FileHash -LiteralPath $manifest).Hash
    $OperatorSid=$identity.User.Value
    if($CheckOnly){Write-Output "Reviewed $($list.Count) entries. No registration attempted.";return}
    if(!$admin){
        $ps=(Get-Process -Id $PID).Path
        $sig=Get-AuthenticodeSignature -LiteralPath $ps
        if($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch 'Microsoft Corporation'){throw 'Signed Microsoft PowerShell required'}
        $arguments='-NoProfile -NonInteractive -File "'+$PSCommandPath+'" -Stage "'+$Stage+'" -Register -ManifestHash '+$ManifestHash+' -OperatorSid '+$OperatorSid
        $process=Start-Process -FilePath $ps -Verb RunAs -ArgumentList $arguments -WindowStyle Hidden -PassThru -Wait
        if($process.ExitCode -ne 0){throw "Registration did not finish. Installer code $($process.ExitCode)"}
        return
    }
}
if(!$admin -or $OperatorSid -cne $identity.User.Value -or $ManifestHash -cnotmatch '^[A-F0-9]{64}$'){throw 'Elevate under the same Windows account'}
Assert-NodeGscPath $manifest
if((Get-FileHash -LiteralPath $manifest).Hash -cne $ManifestHash){throw 'Manifest changed'}
$table=Read-NodeGscManifest
if(($table|ConvertTo-Json -Compress) -cne [IO.File]::ReadAllText($manifest)){throw 'Payload changed'}
if((Get-FileHash -LiteralPath $helper).Hash -ne $table['@setup']){throw 'Setup helper changed'}
. $helper
$serviceSid=([regex]::Match(((& $sc showsid NodeGSC) -join ' '),'S-1-5-80-(?:\d+-){4}\d+')).Value
if(!$serviceSid){throw 'Cannot identify service virtual account'}
foreach($folder in @($target,$data)){
    Assert-NodeGscPath (Split-Path -Parent $folder)
    New-Item -ItemType Directory -Path $folder -ErrorAction Stop|Out-Null
    Set-NodeGscAccess $folder 'ReadAndExecute' -Operator:($folder -eq $data)
}
foreach($key in $table.Keys){
    if($key.StartsWith('@')){continue}
    $to=Join-Path $target $key
    [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($to))
    [IO.File]::Copy((Join-Path $payload $key),$to,$false)
    if((Get-FileHash -LiteralPath $to).Hash -ne $table[$key]){throw 'Service file verification failed'}
}
foreach($sub in 'private','fleet','tools'){
    $dir=Join-Path $data $sub
    [void][IO.Directory]::CreateDirectory($dir)
    if($sub -ne 'private'){Set-NodeGscAccess $dir 'Modify'}
}
$profiles=Join-Path $data 'profiles'
[void][IO.Directory]::CreateDirectory($profiles)
Set-NodeGscAccess $profiles 'ReadAndExecute'
$profileAcl=Get-Acl -LiteralPath $profiles
$profileAcl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($identity.User,'Modify','ContainerInherit,ObjectInherit','None','Allow'))
Set-Acl -LiteralPath $profiles -AclObject $profileAcl
if($table.Contains('@steam')){
    $dest=Join-Path $data 'tools\steamcmd.exe'
    [IO.File]::Copy("$Stage\steamcmd.exe",$dest,$false)
    $sig=Get-AuthenticodeSignature -LiteralPath $dest
    if((Get-FileHash -LiteralPath $dest).Hash -ne $table['@steam'] -or $sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch '^CN=Valve (Corp\.|Corporation),'){throw 'SteamCMD verification failed'}
}
Initialize-NodeGscEndpoint $data
$config=Join-Path $data 'connection.json'
$acl=Get-Acl -LiteralPath $config
$acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($identity.User,'Read','Allow'))
Set-Acl -LiteralPath $config -AclObject $acl
$binary=Join-Path $target 'host\NodeGSC.ServiceHost.exe'
# Start disabled so the process cannot launch before the virtual account is assigned.
New-Service -Name NodeGSC -DisplayName 'Node GSC Service' -BinaryPathName ('"'+$binary+'"') -StartupType Disabled -Description 'Node GSC headless game server supervision' |Out-Null
Invoke-NodeGscSc @('config','NodeGSC','obj=','NT SERVICE\NodeGSC')
Invoke-NodeGscSc @('sidtype','NodeGSC','unrestricted')
$serviceKey='HKLM:\SYSTEM\CurrentControlSet\Services\NodeGSC'
New-ItemProperty -LiteralPath $serviceKey -Name Environment -PropertyType MultiString -Value @("DOTNET_ROOT_X64=$target\dotnet","DOTNET_ROOT=$target\dotnet",'DOTNET_CLI_TELEMETRY_OPTOUT=1')|Out-Null
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class NodeGscPreshutdown {
 [DllImport("advapi32.dll",CharSet=CharSet.Unicode,SetLastError=true)]
 public static extern bool ChangeServiceConfig2(IntPtr service, int level, ref int milliseconds);
}
'@
$svc=Get-Service -Name NodeGSC
try{
    [int]$ms=300000
    if(![NodeGscPreshutdown]::ChangeServiceConfig2($svc.ServiceHandle.DangerousGetHandle(),7,[ref]$ms)){throw 'Cannot configure preshutdown'}
}finally{$svc.Dispose()}
$check=Get-CimInstance Win32_Service -Filter "Name='NodeGSC'"
if($check.StartName -ine 'NT SERVICE\NodeGSC' -or $check.PathName -cne ('"'+$binary+'"')){throw 'Service registration mismatch'}
Set-Service -Name NodeGSC -StartupType Manual
Start-Service -Name NodeGSC -ErrorAction Stop
(Get-Service -Name NodeGSC).WaitForStatus('Running',[TimeSpan]::FromSeconds(125))
& "$target\program\node.exe" -e "require(process.argv[1]).call('fleet').then(v=>{if(!v.service)process.exitCode=2},()=>{process.exitCode=1})" "$target\program\service\client.cjs"
if($LASTEXITCODE){throw 'Dashboard did not confirm service readiness'}
Set-Service -Name NodeGSC -StartupType Automatic
