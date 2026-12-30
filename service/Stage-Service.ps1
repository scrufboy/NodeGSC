# Build the service payload without touching Windows services or user data.
[CmdletBinding()]
param([Parameter(Mandatory)][string]$NodeExe,[string]$SteamCmd,[string]$ModuleRoot,
      [string]$RuntimeRoot)
$ErrorActionPreference='Stop'
if (!$RuntimeRoot) { $RuntimeRoot = Split-Path -Parent (Get-Command dotnet.exe -CommandType Application -ErrorAction Stop).Source }
$src=Split-Path -Parent $PSScriptRoot
$work=[IO.Path]::GetFullPath((Join-Path $src '..\obj'))
if(!$ModuleRoot){$ModuleRoot=Join-Path $src 'node_modules'}
function Check-Publisher([string]$File,[string]$Name){
    $sig=Get-AuthenticodeSignature -LiteralPath $File
    if($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch $Name){throw 'Unverified dependency publisher'}
}
Check-Publisher $NodeExe '^CN=OpenJS Foundation,'
if((& $NodeExe -p 'process.versions.node.split(".")[0]') -ne '24'){throw 'Use Node 24'}
if($SteamCmd){Check-Publisher $SteamCmd '^CN=Valve (Corp\.|Corporation),'}
$hostDir=Join-Path $work 'service-host\host'
if(!(Test-Path -LiteralPath "$hostDir\NodeGSC.ServiceHost.exe")){throw 'Build the host first.'}
$version=Get-ChildItem -LiteralPath "$RuntimeRoot\shared\Microsoft.NETCore.App" -Directory | Where-Object Name -Match '^10\.0\.\d+$' | Sort-Object {[version]$_.Name} -Descending | Select-Object -First 1 -ExpandProperty Name
Check-Publisher "$RuntimeRoot\host\fxr\$version\hostfxr.dll" 'Microsoft Corporation'
$stage=Join-Path $work ('service-stage-'+[Guid]::NewGuid().ToString('N'))
$payload=Join-Path $stage 'payload'
$program=Join-Path $payload 'program'
foreach($name in 'host','program\engine','program\service','program\node_modules','dotnet\host\fxr','dotnet\shared\Microsoft.NETCore.App'){
    [void][IO.Directory]::CreateDirectory((Join-Path $payload $name))
}
foreach($ext in 'exe','dll','runtimeconfig.json','deps.json'){
    Copy-Item -LiteralPath "$hostDir\NodeGSC.ServiceHost.$ext" -Destination "$payload\host"
}
Copy-Item -LiteralPath "$RuntimeRoot\host\fxr\$version" -Destination "$payload\dotnet\host\fxr" -Recurse
Copy-Item -LiteralPath "$RuntimeRoot\shared\Microsoft.NETCore.App\$version" -Destination "$payload\dotnet\shared\Microsoft.NETCore.App" -Recurse
Copy-Item -LiteralPath $NodeExe -Destination "$program\node.exe"
if($SteamCmd){Copy-Item -LiteralPath $SteamCmd -Destination "$stage\steamcmd.exe"}
foreach($file in 'client.cjs','transport.cjs','runtime.cjs','daemon.cjs'){
    Copy-Item -LiteralPath "$PSScriptRoot\$file" -Destination "$program\service"
}
Copy-Item -LiteralPath "$src\package.json" -Destination $program
Get-ChildItem -LiteralPath "$src\engine" -File | Where-Object Extension -In '.js','.json' | Copy-Item -Destination "$program\engine"
foreach($name in 'node-pty','node-addon-api','cron-parser','luxon','yauzl','yazl','pend','buffer-crc32'){
    $module=Join-Path $ModuleRoot $name
    if((Get-Item -LiteralPath $module).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Linked dependency'}
    if($name -eq 'node-pty'){
        $dest=Join-Path "$program\node_modules" $name
        [void][IO.Directory]::CreateDirectory("$dest\prebuilds")
        Copy-Item -LiteralPath "$module\package.json","$module\lib" -Destination $dest -Recurse
        Copy-Item -LiteralPath "$module\prebuilds\win32-x64" -Destination "$dest\prebuilds" -Recurse
    }else{Copy-Item -LiteralPath $module -Destination "$program\node_modules" -Recurse}
}
if(Get-ChildItem -LiteralPath $stage -Recurse -Force -Attributes ReparsePoint){throw 'Payload contains links'}
[void][IO.Directory]::CreateDirectory("$stage\fixture\private")
[void][IO.Directory]::CreateDirectory("$stage\fixture\fleet")
. "$PSScriptRoot\Initialize-Endpoint.ps1"
Initialize-NodeGscEndpoint "$stage\fixture"
Write-Output $stage
