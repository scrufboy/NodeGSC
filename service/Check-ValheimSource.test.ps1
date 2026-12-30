#requires -Version 7.2
# Disposable data, no installed manager, games, sockets or save paths.
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'Check-ValheimSource.ps1')
$busy=$false
function Get-ValheimConflicts([int]$Port){
    [PSCustomObject]@{Running=$busy;ManagerOpen=$true;OccupiedPorts=@($Port)}
}
function Assert-ValheimTest([bool]$Condition,[string]$Label){
    if(!$Condition){throw "Failed test $Label"}
    Write-Output "PASS $Label"
}
function Set-ValheimFixture([string]$File,[string]$Text='fixture'){
    [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($File))
    [IO.File]::WriteAllText($File,$Text)
}
function Invoke-ValheimCheck {
    Get-ValheimSourceSummary $source $allowed 2 $save
}
function Assert-ValheimBlocked([string]$Label){
    $blocked=$false
    try{[void](Invoke-ValheimCheck)}
    catch{$blocked=$_.Exception.Message.StartsWith('Valheim source preflight blocked at ') -and $_.Exception.Message -notmatch 'Canary|PrivateWorld|Secret'}
    Assert-ValheimTest $blocked $Label
}
$parent=[IO.Path]::TrimEndingDirectorySeparator([IO.Path]::GetFullPath([IO.Path]::GetTempPath()))
$fixtureName='valheim-check-'+[Guid]::NewGuid().ToString('N')
$root=Join-Path $parent $fixtureName
if(Test-Path -LiteralPath $root){throw 'Unexpected fixture collision'}
[void][IO.Directory]::CreateDirectory($root)
$source=Join-Path $root 'servers\2'
$allowed=Join-Path $root 'Synthetic saves'
$save=Join-Path $allowed '2-Canary'
$game=Join-Path $source 'serverfiles'
$world=Join-Path $save 'worlds_local\PrivateWorld'
$file=Join-Path $source 'configs\WindowsGSM.cfg'
$options='serverparam="-world "PrivateWorld" -savedir "'+$save+'" -password "Secret Canary" -crossplay -public 0"'
$lines=@('servermap="PrivateWorld"','serverport="2461"','autostart="1"','autorestart="0"',$options)
$text=$lines -join [Environment]::NewLine
try{
    Set-ValheimFixture $file $text
    $savedPid="$source\cache\pid"
    $refused=$false
    try{Assert-ValheimStoppedPid $source}catch{$refused=$true}
    Assert-ValheimTest $refused 'missing stopped PID evidence'
    foreach($ending in '',[string][char]10,([string][char]13+[char]10)){
        Set-ValheimFixture $savedPid ('-1'+$ending)
        Assert-ValheimStoppedPid $source
    }
    Assert-ValheimTest $true 'exact stopped PID sentinel with optional LF or CRLF'
    foreach($bad in '',"$PID",'4294967295','0','-2','-01',' -1','-1 ',('-1'+[char]10+'-1')){
        Set-ValheimFixture $savedPid $bad
        $refused=$false
        try{Assert-ValheimStoppedPid $source}catch{$refused=$true}
        if(!$refused){throw 'Unsafe saved PID accepted'}
    }
    Assert-ValheimTest $true 'live, stale, malformed and other PID values blocked'
    Set-ValheimFixture $savedPid '-1'
    foreach($entry in 'valheim_server.exe','winhttp.dll','doorstop_config.ini','BepInEx\core\BepInEx.dll',
        'BepInEx\core\BepInEx.Preloader.dll','BepInEx\plugins\Fixture\A.dll','BepInEx\plugins\B.dll.disabled',
        'BepInEx\patchers\C.dll','BepInEx\config\Fixture.cfg'){
        Set-ValheimFixture "$game\$entry" 'Secret Canary'
    }
    foreach($entry in '_main.123.db2','_main.123.fwl2','_main.123.ok','_main.123.chunks','a.chunk','b.chunk'){
        Set-ValheimFixture "$world\$entry"
    }
    foreach($ext in 'db','fwl'){Set-ValheimFixture "$game\save-data\worlds_local\PrivateWorld.$ext" 'stale'}
    $report=Invoke-ValheimCheck
    Assert-ValheimTest ($report.ExternalSave -and $report.WorldSource -eq 'world flag' -and $report.World.Files -eq 6 -and $report.Chunks -eq 2) 'explicit external world over stale local copy'
    Assert-ValheimTest ($report.PluginDlls -eq 1 -and $report.DisabledDlls -eq 1 -and $report.PatcherDlls -eq 1 -and $report.Loader.Files -eq 4) 'exact plugin counts'
    Assert-ValheimTest ($report.OccupiedPorts -contains 2461 -and $report.ManagerOpen -and $report.AutoStart -and !$report.HandoffApproved) 'ownership and port blockers'
    Assert-ValheimTest (($report|ConvertTo-Json -Depth 5) -notmatch 'Secret|Canary|PrivateWorld|serverparam|password|Synthetic saves') 'redaction'
    $repeat=Invoke-ValheimCheck
    Assert-ValheimTest (($report|ConvertTo-Json -Compress -Depth 4) -ceq ($repeat|ConvertTo-Json -Compress -Depth 4)) 'deterministic inventory'
    Assert-ValheimTest ($report.PatcherStatus -eq 'unsupported' -and ($report.Blockers -match 'Unrecognized').Count -eq 1) 'unknown patcher stays blocked'
    [IO.File]::Delete("$game\BepInEx\patchers\C.dll")
    Assert-ValheimTest ((Invoke-ValheimCheck).PatcherStatus -eq 'none') 'empty patcher inventory'
    $pluginPath="$game\BepInEx\plugins\gale\ArgusMagnus-ServersideQoL\ServersideQoL.dll"
    $patcherPath="$game\BepInEx\patchers\gale\ArgusMagnus-ServersideQoL\ServersideQoL.Patchers.dll"
    Set-ValheimFixture $pluginPath 'wrong plugin'
    Set-ValheimFixture $patcherPath 'wrong patcher'
    Assert-ValheimTest ((Invoke-ValheimCheck).PatcherStatus -eq 'unsupported') 'names alone do not establish trust'
    & {
        # Synthetic digest provider, scoped to this fixture only.
        function Get-FileHash([string]$LiteralPath,[string]$Algorithm){
            if($Algorithm -cne 'SHA256'){throw 'Unexpected hash selection'}
            if($LiteralPath -ceq $pluginPath){return @{Hash='DA1C62DD401FC333F1A7A32B55D97B3A984E514EC108AE38A9AC55E5E2087EC2'}}
            if($LiteralPath -ceq $patcherPath){return @{Hash='5BCD52C436AD4FA8AF7F01D4FA8D896792ADA0FB7E686A8985A02A2400124964'}}
            throw 'Unexpected source'
        }
        $paired=Invoke-ValheimCheck
        Assert-ValheimTest ($paired.PatcherStatus -eq 'pinned-pair' -and !$paired.HandoffApproved -and
            ($paired.Blockers -match 'separate approval').Count -eq 1) 'matching pair requires explicit authorization'
        Assert-ValheimTest ((Get-ValheimPatcherStatus "$game\BepInEx" 1 @(Get-ValheimList "$game\BepInEx\plugins") @(Get-ValheimList "$game\BepInEx\patchers")) -eq 'unsupported') 'different source slot'
        Set-ValheimFixture "$game\BepInEx\plugins\gale\ArgusMagnus-ServersideQoL\Other.dll"
        Assert-ValheimTest ((Invoke-ValheimCheck).PatcherStatus -eq 'unsupported') 'extra DLL in companion folder'
        [IO.File]::Delete("$game\BepInEx\plugins\gale\ArgusMagnus-ServersideQoL\Other.dll")
        Set-ValheimFixture "$game\BepInEx\patchers\Extra.dll"
        Assert-ValheimTest ((Invoke-ValheimCheck).PatcherStatus -eq 'unsupported') 'additional patcher veto'
        [IO.File]::Delete("$game\BepInEx\patchers\Extra.dll")
    }
    [IO.File]::Delete($pluginPath)
    [IO.File]::Delete($patcherPath)
    Set-ValheimFixture "$game\BepInEx\patchers\C.dll" 'Secret Canary'
    Set-ValheimFixture "$world\a.chunk" 'modified'
    $modified=Invoke-ValheimCheck
    Assert-ValheimTest ($report.World.Sha256 -ne $modified.World.Sha256 -and $report.Plugins.Sha256 -eq $modified.Plugins.Sha256) 'chunk changes affect only the world digest'
    $busy=$true
    $blocked=Invoke-ValheimCheck
    Assert-ValheimTest ($blocked.GameRunning -and !$blocked.World -and !$blocked.HandoffApproved) 'no hashing an active game'
    $busy=$false
    Set-ValheimFixture $file ($text.Replace('-world "PrivateWorld"','-world "Other"'))
    Assert-ValheimBlocked 'conflicting world selectors'
    Set-ValheimFixture $file ($text.Replace('-savedir','-savedir "\\remote\share" -savedir'))
    Assert-ValheimBlocked 'duplicate save selector'
    Set-ValheimFixture $file ($text.Replace($save,'\\remote\share'))
    Assert-ValheimBlocked 'network save path'
    Set-ValheimFixture $file ($text.Replace('-world "PrivateWorld" ',''))
    Assert-ValheimTest ((Invoke-ValheimCheck).WorldSource -eq 'servermap') 'owner servermap fallback'
    $link="$game\BepInEx\plugins\fixture-link"
    [void](New-Item -ItemType Junction -Path $link -Target $world)
    try{Assert-ValheimBlocked 'junction rejected'}finally{[IO.Directory]::Delete($link)}
    [IO.File]::Move("$world\_main.123.fwl2","$world\_main.456.fwl2")
    Assert-ValheimBlocked 'different save generations'
    [IO.Directory]::Move($world,"$world-old")
    Set-ValheimFixture "$world.db"
    Set-ValheimFixture "$world.fwl"
    Assert-ValheimTest ((Invoke-ValheimCheck).Format -eq 'flat') 'flat world pair'
    [IO.File]::Delete("$world.fwl")
    Assert-ValheimBlocked 'missing legacy companion'
} finally {
    $actual=[IO.Path]::GetFullPath($root)
    if([IO.Path]::GetDirectoryName($actual) -cne $parent -or [IO.Path]::GetFileName($actual) -cne $fixtureName -or
       $fixtureName -cnotmatch '^valheim-check-[a-f0-9]{32}$' -or
       ((Get-Item -LiteralPath $actual -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Unsafe fixture location'}
    Remove-Item -LiteralPath $actual -Recurse -Force
}
