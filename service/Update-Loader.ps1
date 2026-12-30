#requires -Version 7.2
# Update exactly one reviewed Node GSC module on the existing, idle service.
# This never opens a game, installs a mod or changes startup policy.
[CmdletBinding()]
param([switch]$Apply)
$ErrorActionPreference='Stop'
$source=Join-Path $PSScriptRoot '..\engine\loader.js'
$base=Join-Path ([Environment]::GetFolderPath('ProgramFiles')) 'Node GSC Service'
$target=Join-Path $base 'program\engine\loader.js'
$hash='C5AAD292419A41B9AAB148D8787940BD09D5B79E52B81A694DCDEAF6786F8711'
$prior=@('5207C48E98F117E165547735CEE5884E312F0F5CED8C396962ABD56445C96829','27DB9FF9AFCFB0A0225C13327160687A8D95DBF045D779FDBB264FEA8565372B')
function Test-PlainOwnerFile([string]$File) {
    $entry=Get-Item -LiteralPath $File -Force
    if($entry.PSIsContainer -or $entry.LinkType){throw 'Invalid file'}
    for($it=$entry;$null -ne $it;$it=if($it.PSIsContainer){$it.Parent}else{$it.Directory}){
        if($it.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Redirected input'}
    }
}
function Get-NodeServiceState {
    $s=Get-CimInstance Win32_Service -Filter "Name='NodeGSC'"
    if($s.StartName -ine 'NT SERVICE\NodeGSC' -or $s.PathName -ine ('"'+$base+'\host\NodeGSC.ServiceHost.exe"') -or
       $s.StartMode -ne 'Auto' -or $s.State -ne 'Running'){throw 'Unexpected service state'}
    return $s
}
Test-PlainOwnerFile $source
if((Get-FileHash -LiteralPath $source).Hash -cne $hash){throw 'New loader digest mismatch'}
$before=Get-NodeServiceState
$node=Join-Path $base 'program\node.exe'
$client=Join-Path $base 'program\service\client.cjs'
function Assert-IdleNodeFleet {
    & $node -e "require(process.argv[1]).call('fleet').then(f=>{if(!f.service||!Array.isArray(f.servers)||f.servers.some(s=>s.running||s.pid||s.busy||s.autoStart&&!s.reason))process.exitCode=2},()=>{process.exitCode=1})" $client
    if($LASTEXITCODE){ throw 'Service must be reachable, idle and free of pending starts' }
}
if(-not [Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){
    if(!$Apply){throw 'Use an elevated PowerShell for inspection'}
    $shell=(Get-Process -Id $PID).Path
    $signature=Get-AuthenticodeSignature -LiteralPath $shell
    if($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch 'Microsoft Corporation'){throw 'Microsoft PowerShell required'}
    $process=Start-Process -FilePath $shell -ArgumentList ('-NoProfile -NonInteractive -File "'+$PSCommandPath+'" -Apply') -Verb RunAs -WindowStyle Hidden -PassThru -Wait
    if($process.ExitCode -ne 0){throw "Service patch did not complete, exit $($process.ExitCode)"}
    'Node GSC service patch and verification succeeded.'
    return
}
Test-PlainOwnerFile $target
$old=(Get-FileHash -LiteralPath $target).Hash
if($old -ceq $hash){'Already installed.';return}
if($old -cnotin $prior){exit 21}
Test-PlainOwnerFile $client
Test-PlainOwnerFile $node
$sig=Get-AuthenticodeSignature -LiteralPath $node
if($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch 'OpenJS Foundation'){exit 22}
try{Assert-IdleNodeFleet}catch{exit 23}
if(!$Apply){'Verified idle service and loader inputs.';return}
$oldBytes=[IO.File]::ReadAllBytes($target)
$stage=Join-Path (Split-Path -Parent $target) ('loader-'+[guid]::NewGuid().ToString('N')+'.js')
[IO.File]::Copy($source,$stage,$false)
if((Get-FileHash -LiteralPath $stage).Hash -cne $hash){throw 'Staging failed'}
& $node -e "const l=require(process.argv[1]); if(typeof l.reviewServersideQoL!=='function'||typeof l.verifyStart!=='function') process.exitCode=1" $stage
if($LASTEXITCODE){exit 24}
Assert-IdleNodeFleet
if((Get-NodeServiceState).ProcessId -ne $before.ProcessId){throw 'Worker changed'}
$installed=$false
try {
    Stop-Service -Name NodeGSC -ErrorAction Stop
    if((Get-Service NodeGSC).Status -ne 'Stopped' -or (Get-FileHash -LiteralPath $target).Hash -cne $old){throw 'Service changed'}
    [IO.File]::Move($stage,$target,$true)
    $installed=$true
    if((Get-FileHash -LiteralPath $target).Hash -cne $hash){throw 'Staged bytes changed'}
    Start-Service -Name NodeGSC
    $null=Get-NodeServiceState
    Assert-IdleNodeFleet
    'Updated loader and verified original fleet is idle.'
} catch {
    if($installed -and (Get-FileHash -LiteralPath $target).Hash -ceq $hash){
        if((Get-Service NodeGSC).Status -eq 'Running'){Stop-Service -Name NodeGSC}
        [IO.File]::WriteAllBytes($stage,$oldBytes)
        if((Get-FileHash -LiteralPath $stage).Hash -ceq $old){[IO.File]::Move($stage,$target,$true)}
    }
    if((Get-Service NodeGSC).Status -eq 'Stopped' -and (Get-FileHash -LiteralPath $target).Hash -ceq $old){Start-Service -Name NodeGSC}
    throw
}
