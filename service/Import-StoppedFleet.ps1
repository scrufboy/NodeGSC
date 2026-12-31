#requires -Version 7.2
# Optional first-use import. Offline copy, no access to desktop password files.
[CmdletBinding()]
param([switch]$Apply,[switch]$Elevated,[string]$ExpectedFleet,[string]$Owner)
$ErrorActionPreference='Stop'
$account=[Security.Principal.WindowsIdentity]::GetCurrent()
$admin=[Security.Principal.WindowsPrincipal]::new($account).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
$source=Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Serves-U-Right\Preview'
$service=Get-CimInstance Win32_Service -Filter "Name='NodeGSC'"
$binary=Join-Path ([Environment]::GetFolderPath('ProgramFiles')) 'Node GSC Service\host\NodeGSC.ServiceHost.exe'
$data=Join-Path ([Environment]::GetFolderPath('CommonApplicationData')) 'NodeGSC\fleet'
if($service.PathName -cne ('"'+$binary+'"') -or $service.StartName -ine 'NT SERVICE\NodeGSC' -or $service.State -ne 'Running'){throw 'Expected a running Node GSC virtual service'}
function Assert-PlainLocation([string]$File) {
    for($p=Get-Item -LiteralPath $File -Force;$null -ne $p;$p=if($p.PSIsContainer){$p.Parent}else{$p.Directory}){
        if($p.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Redirected source'}
    }
}
function Assert-StoppedFleet {
    if(Get-Process -Name 'Node-GSC','valheim_server' -ErrorAction SilentlyContinue){throw 'Close the standalone manager and stop the game first'}
    if((Get-FileHash -LiteralPath "$source\fleet.json").Hash -cne $ExpectedFleet){throw 'Source settings changed'}
    foreach($item in $rows){
        $dir=Join-Path $source "instances\$($item.id)"
        foreach($marker in '.lwc-process.lock','.lwc-switch'){
            if(Test-Path -LiteralPath "$dir\$marker"){throw 'Instance has an outstanding operation'}
        }
    }
}
Assert-PlainLocation "$source\fleet.json"
if(!$Elevated){
    $ExpectedFleet=(Get-FileHash -LiteralPath "$source\fleet.json").Hash
    $Owner=$account.User.Value
}
if($Owner -cne $account.User.Value -or $ExpectedFleet -cnotmatch '^[0-9A-F]{64}$'){throw 'Unexpected account or selection'}
$original=Get-Content -LiteralPath "$source\fleet.json" -Raw | ConvertFrom-Json
if($original.version -ne 1 -or $original.servers.Count -lt 1 -or $original.servers.Count -gt 200){throw 'Invalid source'}
$rows=@()
$allowed='id','revision','game','name','world','port','slots','schedule','backupOnStop','backupOnStart','autoStart','next','branch','backupSchedule','nextBackup','updateOnRestart','deferIfPlayers','slot','latest','latestZip','latestZipTime','archived'
foreach($s in $original.servers){
    if($s.id -cnotmatch '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' -or
       $s.game -cnotin 'valheim','valheim-crossplay','practice' -or $s.branch -or $s.schedule -or $s.backupSchedule -or
       ($s.game -eq 'practice' -and $s.autoStart) -or $s.slot -ne $rows.Count+1 -or $s.revision -lt 1 -or
       $s.port -lt 1024 -or $s.port -gt 65534 -or $s.world -notmatch '^[a-z0-9][a-z0-9_-]{0,47}$' -or
       $s.slots -lt 1 -or $s.slots -gt 254 -or ($s.game -eq 'valheim-crossplay' -and $s.slots -gt 10)){
        throw 'Import requires supported stopped profiles, no timers, and the public branch'
    }
    $row=[ordered]@{}
    foreach($field in $allowed){
        if($s.PSObject.Properties[$field]){
            $v=$s.$field
            if($v -is [DateTime]){$v=$v.ToUniversalTime().ToString('o')}
            if(($v -is [array]) -or ($v -is [pscustomobject])){throw 'Unexpected setting'}
            $row[$field]=$v
        }
    }
    $rows+=$row
}
if(@($rows.id|Sort-Object -Unique).Count -ne $rows.Count){throw 'Duplicate server'}
Assert-StoppedFleet
$files=0
foreach($row in $rows){
    foreach($leaf in 'data','game','backups'){
        $dir=Join-Path $source "instances\$($row.id)\$leaf"
        Assert-PlainLocation $dir
        $items=Get-ChildItem -LiteralPath $dir -Force -Recurse
        if($items | Where-Object {$_.Attributes -band [IO.FileAttributes]::ReparsePoint -or $_.Name -in 'join.protected','service.credential','.lwc-process.lock','.lwc-switch'}){throw 'Unsafe instance content'}
        $files+=@($items|Where-Object {!$_.PSIsContainer}).Count
    }
}
if(!$Apply){Write-Output "Ready for a stopped copy of $($rows.Count) profiles, $files files. No credentials selected.";return}
if(!$admin){
    if($Elevated){throw 'Registration requires an administrator'}
    $exe=(Get-Process -Id $PID).Path
    $sig=Get-AuthenticodeSignature -LiteralPath $exe
    if($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch 'Microsoft Corporation'){throw 'Signed Microsoft PowerShell required'}
    $arguments='-NoProfile -NonInteractive -File "'+$PSCommandPath+'" -Apply -Elevated -ExpectedFleet '+$ExpectedFleet+' -Owner '+$Owner
    $proc=Start-Process -FilePath $exe -Verb RunAs -ArgumentList $arguments -WindowStyle Hidden -PassThru -Wait
    if($proc.ExitCode){throw "Import refused or interrupted ($($proc.ExitCode)). Check service status."}
    return
}
Assert-PlainLocation "$data\instances"
function Assert-EmptyService {
    if((Test-Path -LiteralPath "$data\fleet.json") -or (Get-ChildItem -LiteralPath "$data\instances" -Force)){throw 'Destination already in use'}
}
Assert-EmptyService
$stage=Join-Path $data ('import-'+[Guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($stage)
$hashes=@{}
foreach($row in $rows){
    foreach($leaf in 'data','game','backups'){
        $key="instances\$($row.id)\$leaf"
        $origin=Join-Path $source $key
        $destination=Join-Path $stage $key
        [void][IO.Directory]::CreateDirectory($destination)
        foreach($entry in Get-ChildItem -LiteralPath $origin -Recurse -Force){
            if($entry.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Source changed'}
            $relative=[IO.Path]::GetRelativePath($origin,$entry.FullName)
            if($relative.StartsWith('..') -or [IO.Path]::IsPathRooted($relative)){throw 'Unsafe relative path'}
            $dest=Join-Path $destination $relative
            if($entry.PSIsContainer){[void][IO.Directory]::CreateDirectory($dest);continue}
            if($entry.Name -in 'join.protected','service.credential','.lwc-switch','.lwc-process.lock' -or $entry.LinkType){throw 'Linked or private file'}
            [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($dest))
            [IO.File]::Copy($entry.FullName,$dest,$false)
            $hashes[$entry.FullName]=(Get-FileHash -LiteralPath $dest).Hash
        }
    }
}
if($hashes.Count -ne $files){throw 'Source changed during import'}
foreach($name in $hashes.Keys){if((Get-FileHash -LiteralPath $name).Hash -cne $hashes[$name]){throw 'Source changed during import'}}
Assert-StoppedFleet
Assert-EmptyService
$doc=@{version=1;servers=$rows;events=@()}
[IO.File]::WriteAllText("$stage\fleet.json",($doc|ConvertTo-Json -Depth 6 -Compress),[Text.UTF8Encoding]::new($false))
# The service owns no games at this point. Stop it only for publication.
Stop-Service -Name NodeGSC -ErrorAction Stop
try{
    Assert-EmptyService
    Assert-StoppedFleet
    foreach($row in $rows){
        [IO.Directory]::Move("$stage\instances\$($row.id)","$data\instances\$($row.id)")
    }
    [IO.File]::Move("$stage\fleet.json","$data\fleet.json")
}finally{
    Start-Service -Name NodeGSC
}
