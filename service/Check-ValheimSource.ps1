#requires -Version 7.2
# Owner-only read-only inventory. No credentials, commands, names or paths in the result.
[CmdletBinding()]
param(
    [ValidateSet(1,2)][int]$Slot=2,
    [Alias('Path')][string]$ServerPath,
    [string]$SaveDirectory,
    [switch]$AsJson,
    [ValidateRange(1024,65534)][int]$HandoffPort
)

function Assert-ValheimPlain([string]$Location,[switch]$Folder) {
    $entry=Get-Item -LiteralPath $Location -Force -ErrorAction Stop
    if($entry.PSIsContainer -ne $Folder.IsPresent){throw 'Unexpected file type'}
    for($p=$entry;$null -ne $p;$p=if($p.PSIsContainer){$p.Parent}else{$p.Directory}){
        if(($p.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $p.LinkType){throw 'Linked source'}
    }
    return $entry
}

function Get-ValheimSelection([string]$File,[string]$Game,[string]$AllowedSaves,[int]$Number) {
    $fileInfo=Assert-ValheimPlain $File
    if($fileInfo.Length -gt 1MB){throw 'Settings unavailable'}
    $cfg=@{}
    foreach($line in [IO.File]::ReadLines($File)){
        if($line -match '^\s*(serverparam|servermap|serverport|autostart|autorestart)\s*=\s*"(.*)"\s*$'){
            if($cfg.ContainsKey($Matches[1])){throw 'Ambiguous settings'}
            $cfg[$Matches[1]]=$Matches[2]
        }
    }
    $arguments=$cfg.serverparam.Trim()
    $tokens=[regex]::Matches($arguments,'\G\s*(?:"([^"]*)"|([^\s"]+))(?=\s|$)')
    if(!$tokens.Count -or ($tokens[-1].Index+$tokens[-1].Length) -ne $arguments.Length){throw 'Unsupported quoting'}
    $opts=@{}
    for($i=0;$i -lt $tokens.Count;$i++){
        $option=$tokens[$i].Value.Trim()
        if($option -match '^"?(?:-world|-savedir|-port|-public)(?:=|:|")'){throw 'Ambiguous switch syntax'}
        if($option -notin '-savedir','-world','-port','-public','-crossplay'){continue}
        if($opts.ContainsKey($option)){throw 'Duplicate switch'}
        if($option -eq '-crossplay'){$opts[$option]=$true;continue}
        $i++
        if($i -ge $tokens.Count){throw 'Missing switch value'}
        $opts[$option]=$tokens[$i].Value.Trim().Trim('"')
    }
    $world=$opts['-world']??$cfg.servermap
    if($world -cnotmatch '^[a-zA-Z0-9][a-zA-Z0-9_-]{0,47}$' -or
       $world -match '^(con|prn|aux|nul|com[1-9]|lpt[1-9])$' -or
       ($cfg.servermap -and $world -cne $cfg.servermap)){throw 'Ambiguous world'}
    if($cfg.serverport -notmatch '^\d{4,5}$' -or [int]$cfg.serverport -lt 1024 -or [int]$cfg.serverport -gt 65534 -or
       ($opts['-port'] -and $opts['-port'] -ne $cfg.serverport)){throw 'Ambiguous port'}
    $save=$opts['-savedir']
    if(!$save -or $save -match '^[\\/]|(^|[\\/])\.\.([\\/]|$)' -or $save -match '[%*?]'){throw 'Unsafe save root'}
    $save=[IO.Path]::TrimEndingDirectorySeparator([IO.Path]::GetFullPath($save,$Game))
    $parent=[IO.Path]::GetDirectoryName($save)
    $external=$parent -eq $AllowedSaves -and [IO.Path]::GetFileName($save) -like "$Number-*"
    if(!$external -and !$save.StartsWith($Game+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'Unexpected save root'}
    [void](Assert-ValheimPlain $save -Folder)
    return [PSCustomObject]@{
        World=$world; Save=$save; ExplicitWorld=$opts.ContainsKey('-world'); External=$external
        Port=[int]$cfg.serverport; Crossplay=$opts.ContainsKey('-crossplay')
        Public=if($opts['-public'] -in '0','1'){[bool][int]$opts['-public']}else{$null}
        AutoStart=($cfg.autostart -eq '1'); AutoRestart=($cfg.autorestart -eq '1')
    }
}

function Get-ValheimList([string]$Folder,[int]$Depth=0) {
    if($Depth -gt 18){throw 'Too many folders'}
    [void](Assert-ValheimPlain $Folder -Folder)
    foreach($item in Get-ChildItem -LiteralPath $Folder -Force -ErrorAction Stop){
        if(($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $item.LinkType){throw 'Linked source'}
        if($item.PSIsContainer){Get-ValheimList $item.FullName ($Depth+1)}
        else{$item}
    }
}

function Measure-ValheimGroup([string]$Base,[array]$Entries) {
    [string[]]$names=@($Entries|ForEach-Object {$_.FullName})
    [array]::Sort($names,[StringComparer]::Ordinal)
    $sum=[Security.Cryptography.IncrementalHash]::CreateHash([Security.Cryptography.HashAlgorithmName]::SHA256)
    [long]$size=0
    try{
        foreach($name in $names){
            $entry=Get-Item -LiteralPath $name -Force -ErrorAction Stop
            if($entry.PSIsContainer -or $entry.LinkType -or ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Unsafe source'}
            $relative=[IO.Path]::GetRelativePath($Base,$name).Replace('\','/')
            if([IO.Path]::IsPathRooted($relative) -or $relative.StartsWith('..')){throw 'Invalid tree'}
            $stream=[IO.File]::Open($name,'Open','Read','Read')
            try{
                $length=$stream.Length
                $digest=[Security.Cryptography.SHA256]::HashData($stream)
                if($stream.Length -ne $length){throw 'Source changed'}
            } finally {$stream.Dispose()}
            $sum.AppendData([Text.Encoding]::UTF8.GetBytes($relative+[char]0+$length+[char]0))
            $sum.AppendData($digest)
            $size+=$length
        }
        $result=[PSCustomObject]@{Files=$names.Length;Bytes=$size;Sha256=[Convert]::ToHexString($sum.GetHashAndReset())}
        if($names.Length -eq 1){$result|Add-Member -NotePropertyName FileSha256 -NotePropertyValue ([Convert]::ToHexString($digest))}
        return $result
    } finally {$sum.Dispose()}
}

function Test-ValheimInventory([array]$Before,[array]$After) {
    if($Before.Count -ne $After.Count){return $false}
    $byName=@{}
    foreach($f in $Before){$byName.Add($f.FullName,$f)}
    foreach($f in $After){
        $prior=$byName[$f.FullName]
        if(!$prior -or $prior.Length -ne $f.Length -or $prior.LastWriteTimeUtc -ne $f.LastWriteTimeUtc){return $false}
    }
    return $true
}

# A content match allows an operator to review the pair. Inventory never grants startup.
function Get-ValheimPatcherStatus([string]$Bep,[int]$Number,[array]$Plugins,[array]$Patchers) {
    if(!$Patchers.Count){return 'none'}
    if($Number -ne 2 -or $Patchers.Count -ne 1){return 'unsupported'}
    $package='gale\ArgusMagnus-ServersideQoL'
    $folder="$Bep\plugins\$package"
    $plugin=@($Plugins|Where-Object Name -eq 'ServersideQoL.dll')
    $other=@($Plugins|Where-Object {
        ($_.FullName.StartsWith("$folder\",[StringComparison]::OrdinalIgnoreCase) -and
         ($_.DirectoryName -cne $folder -or ($_.Extension -notin '.json','.png','.md' -and
          $_.FullName -cne "$folder\ServersideQoL.dll"))) -or
         $_.Name -eq 'ServersideQoL.Patchers.dll'
    })
    if($plugin.Count -ne 1 -or $other.Count -or $plugin[0].FullName -cne "$folder\ServersideQoL.dll" -or
        $Patchers[0].FullName -cne "$Bep\patchers\$package\ServersideQoL.Patchers.dll"){return 'unsupported'}
    $current="$Bep\patchers"
    foreach($name in 'gale','ArgusMagnus-ServersideQoL','ServersideQoL.Patchers.dll'){
        $entries=@(Get-ChildItem -LiteralPath $current -Force -ErrorAction Stop)
        if($entries.Count -ne 1 -or $entries[0].Name -cne $name){return 'unsupported'}
        $current=$entries[0].FullName
    }
    if((Get-FileHash -LiteralPath $plugin[0].FullName -Algorithm SHA256).Hash -cne 'DA1C62DD401FC333F1A7A32B55D97B3A984E514EC108AE38A9AC55E5E2087EC2' -or
        (Get-FileHash -LiteralPath $Patchers[0].FullName -Algorithm SHA256).Hash -cne '5BCD52C436AD4FA8AF7F01D4FA8D896792ADA0FB7E686A8985A02A2400124964'){return 'unsupported'}
    return 'pinned-pair'
}

function Get-ValheimConflicts([int]$Port) {
    $net=[Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties()
    $ports=@($Port,($Port+1))
    $used=@(($net.GetActiveUdpListeners()+$net.GetActiveTcpListeners()) |
        Where-Object {$_.Port -in $ports} | Select-Object -ExpandProperty Port -Unique)
    $active=@(Get-Process -ErrorAction Stop | Where-Object {$_.ProcessName -in 'WindowsGSM','valheim_server'})
    return [PSCustomObject]@{Running=($active.ProcessName -contains 'valheim_server')
        ManagerOpen=($active.ProcessName -contains 'WindowsGSM'); OccupiedPorts=$used}
}

function Get-ValheimSourceSummary([string]$Source,[string]$AllowedSaves,[int]$Number,[string]$ExpectedSave) {
    $ErrorActionPreference='Stop'
    $phase='slot settings'
    try{
        $game=Join-Path $Source 'serverfiles'
        [void](Assert-ValheimPlain $game -Folder)
        $config=Join-Path $Source 'configs\WindowsGSM.cfg'
        $selection=Get-ValheimSelection $config $game $AllowedSaves $Number
        if($ExpectedSave -and [IO.Path]::TrimEndingDirectorySeparator([IO.Path]::GetFullPath($ExpectedSave)) -ne $selection.Save){throw 'Wrong save target'}
        $phase='process and port ownership'
        $network=Get-ValheimConflicts $selection.Port
        if($network.Running){
            return [PSCustomObject]@{Slot=$Number;ReadOnly=$true;GameRunning=$true;ManagerOpen=$network.ManagerOpen
                Port=$selection.Port;QueryPort=($selection.Port+1);OccupiedPorts=$network.OccupiedPorts
                HandoffApproved=$false;Blockers=@('Valheim process active. Stopped inventory required.')}
        }
        $phase='configured world and generation'
        $worlds=Join-Path $selection.Save 'worlds_local'
        [void](Assert-ValheimPlain $worlds -Folder)
        $stem=Join-Path $worlds $selection.World
        $modern=Test-Path -LiteralPath $stem -PathType Container
        if($modern){
            if((Test-Path -LiteralPath "$stem.db") -or (Test-Path -LiteralPath "$stem.fwl")){throw 'Ambiguous generations'}
            $worldFiles=@(Get-ValheimList $stem)
            $database=@($worldFiles|Where-Object Extension -eq '.db2')
            if($database.Count -ne 1 -or $database[0].DirectoryName -ne $stem -or
               $database[0].BaseName -cnotmatch '^_main\.[0-9]+$'){throw 'Ambiguous generation'}
            $prefix=$database[0].BaseName
            foreach($ext in '.db2','.fwl2','.chunks','.ok'){
                $part=@($worldFiles|Where-Object Extension -eq $ext)
                if($part.Count -ne 1 -or $part[0].FullName -cne "$stem\$prefix$ext" -or !$part[0].Length){throw 'Missing generation'}
            }
            $chunks=@($worldFiles|Where-Object Extension -eq '.chunk')
            if(!$chunks.Count -or @($chunks|Where-Object Length -eq 0).Count){throw 'Missing chunks'}
        }else{
            $worldFiles=@(Assert-ValheimPlain "$stem.db";Assert-ValheimPlain "$stem.fwl")
            if(!$worldFiles[0].Length -or !$worldFiles[1].Length){throw 'Empty save'}
            $chunks=@()
        }
        $world=Measure-ValheimGroup $worlds $worldFiles
        $phase='server binary and loader'
        $exe=Assert-ValheimPlain "$game\valheim_server.exe"
        if(!$exe.Length){throw 'Empty server'}
        $binary=Measure-ValheimGroup $game @($exe)
        $bep=Join-Path $game 'BepInEx'
        $loader=@(Assert-ValheimPlain "$game\winhttp.dll";Assert-ValheimPlain "$game\doorstop_config.ini")
        $loader+=@(Get-ValheimList "$bep\core")
        if(@($loader|Where-Object Length -eq 0).Count){throw 'Incomplete loader'}
        foreach($required in 'BepInEx.dll','BepInEx.Preloader.dll'){
            if(!@($loader|Where-Object {$_.FullName -eq "$bep\core\$required" -and $_.Length}).Count){throw 'Missing loader'}
        }
        $phase='plugins, patchers and configuration'
        $mods=@(Get-ValheimList "$bep\plugins")
        $settings=@(Get-ValheimList "$bep\config")
        $patchers=@(if(Test-Path -LiteralPath "$bep\patchers"){Get-ValheimList "$bep\patchers"})
        $result=[PSCustomObject]@{
            Slot=$Number; ReadOnly=$true; WorldSource=if($selection.ExplicitWorld){'world flag'}else{'servermap'}
            ExternalSave=$selection.External; Format=if($modern){'chunked'}else{'flat'}; World=$world; Chunks=$chunks.Count
            ServerBinary=$binary; Loader=Measure-ValheimGroup $game $loader
            Plugins=Measure-ValheimGroup $game $mods
            PluginDlls=@($mods|Where-Object Extension -eq '.dll').Count
            DisabledDlls=@($mods|Where-Object Name -match '\.dll\.disabled$').Count
            Configs=Measure-ValheimGroup $game $settings
            Patchers=Measure-ValheimGroup $game $patchers
            PatcherDlls=@($patchers|Where-Object Extension -eq '.dll').Count
            PatcherStatus=Get-ValheimPatcherStatus $bep $Number $mods $patchers
            AutoStart=$selection.AutoStart; AutoRestart=$selection.AutoRestart
            Crossplay=$selection.Crossplay; Public=$selection.Public
            Port=$selection.Port; QueryPort=($selection.Port+1); OccupiedPorts=$network.OccupiedPorts
            ManagerOpen=$network.ManagerOpen; GameRunning=$false; HandoffApproved=$false; Blockers=@()
        }
        $phase='final source consistency'
        $latestWorld=if($modern){Get-ValheimList $stem}else{Assert-ValheimPlain "$stem.db";Assert-ValheimPlain "$stem.fwl"}
        $latestLoader=@(Assert-ValheimPlain "$game\winhttp.dll";Assert-ValheimPlain "$game\doorstop_config.ini";Get-ValheimList "$bep\core")
        $latestPatchers=@(if(Test-Path -LiteralPath "$bep\patchers"){Get-ValheimList "$bep\patchers"})
        if(!(Test-ValheimInventory $worldFiles @($latestWorld)) -or
           !(Test-ValheimInventory @($exe) @(Assert-ValheimPlain "$game\valheim_server.exe")) -or
           !(Test-ValheimInventory $loader $latestLoader) -or
           !(Test-ValheimInventory $mods @(Get-ValheimList "$bep\plugins")) -or
           !(Test-ValheimInventory $settings @(Get-ValheimList "$bep\config")) -or
           !(Test-ValheimInventory $patchers $latestPatchers)){throw 'Source changed'}
        $again=Get-ValheimSelection $config $game $AllowedSaves $Number
        $end=Get-ValheimConflicts $selection.Port
        if($end.Running -or ($selection|ConvertTo-Json -Compress) -cne ($again|ConvertTo-Json -Compress)){throw 'Source changed'}
        $result.OccupiedPorts=@(($result.OccupiedPorts+$end.OccupiedPorts)|Sort-Object -Unique)
        $result.ManagerOpen=$network.ManagerOpen -or $end.ManagerOpen
        if($result.ManagerOpen){$result.Blockers+='WindowsGSM is open.'}
        if($result.AutoStart -or $result.AutoRestart){$result.Blockers+='Source startup or restart is enabled.'}
        if($result.OccupiedPorts.Count){$result.Blockers+='Game or query port already in use.'}
        if($result.PatcherStatus -eq 'pinned-pair'){$result.Blockers+='Verified ServersideQoL pair requires separate approval on the stopped destination.'}
        elseif($result.Patchers.Files){$result.Blockers+='Unrecognized patcher files. Managed startup blocked.'}
        $result.Blockers+='Review the loader, plugin ownership, visibility and destination before handoff.'
        return $result
    }catch{throw "Valheim source preflight blocked at $phase. Check for running processes, missing or linked files, conflicting settings or interrupted saves."}
}

function Assert-ValheimStoppedPid([string]$Source) {
    $saved=Join-Path $Source 'cache\pid'
    if(!(Test-Path -LiteralPath $saved -ErrorAction Stop) -or
       (Assert-ValheimPlain $saved).Length -gt 64 -or
       [IO.File]::ReadAllText($saved) -cnotmatch '\A-1(?:\r?\n)?\z'){
        throw 'The saved PID does not confirm a stopped source.'
    }
}

# Also called at the transaction boundary by the local, opt-in adoption tool.
function Assert-ValheimHandoffStopped([string]$Source,[int]$TargetPort) {
    $svc=Get-CimInstance -ClassName Win32_Service -Filter "Name='NodeGSC'" -ErrorAction Stop
    $hostFile=Join-Path ([Environment]::GetFolderPath('ProgramFiles')) 'Node GSC Service\host\NodeGSC.ServiceHost.exe'
    if($svc.State -ne 'Stopped' -or $svc.StartName -ine 'NT SERVICE\NodeGSC' -or $svc.PathName -cne ('"'+$hostFile+'"')){throw 'Stop the expected service first.'}
    $net=Get-ValheimConflicts $TargetPort
    if($net.Running -or $net.ManagerOpen -or $net.OccupiedPorts.Count){throw 'Destination in use.'}
    Assert-ValheimStoppedPid $Source
}

if($MyInvocation.InvocationName -eq '.'){return}
$ErrorActionPreference='Stop'
$profileFile=Join-Path $env:LOCALAPPDATA "Node GSC\external-valheim.json"
$local=Get-Content -LiteralPath $profileFile -Raw | ConvertFrom-Json
if($Slot -ne $local.slot){throw "Slot differs from selected local source"}
$approved=Join-Path $local.serverRoot ([string]$Slot)
if($ServerPath -and $ServerPath -ne $approved){throw "Slot path mismatch"}
if($SaveDirectory -and $SaveDirectory -ne $local.saveRoot){throw "Save path mismatch"}
$exe=Join-Path (Split-Path -Parent $local.serverRoot) "WindowsGSM.exe"
if($PSBoundParameters.ContainsKey('HandoffPort')){
    try{
        if($Slot -ne 2 -or $ServerPath -or $SaveDirectory){throw 'Unsupported source.'}
        [void](Assert-ValheimPlain $exe)
        if((Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash -cne 'F618503D6798C8E85453214222A6794D0644498F474EF173E79B31D7980792B7'){throw 'Installation changed.'}
        Assert-ValheimHandoffStopped $approved $HandoffPort
        $report=Get-ValheimSourceSummary $approved (Split-Path -Parent $local.saveRoot) 2 $local.saveRoot
        if($report.GameRunning -or $report.ManagerOpen -or $report.OccupiedPorts.Count -or
            $report.AutoStart -or $report.AutoRestart -or $report.PatcherStatus -cne 'pinned-pair'){throw 'Check the stopped source.'}
        Assert-ValheimHandoffStopped $approved $HandoffPort
        [Console]::WriteLine('READY')
        return
    }catch{throw 'Stopped handoff refused. Review source identity, patcher inventory, service state, startup, saved PID and ports.'}
}
$report=Get-ValheimSourceSummary $approved (Split-Path -Parent $local.saveRoot) $Slot $local.saveRoot
if($AsJson){$report|ConvertTo-Json -Depth 4}else{$report}
