# Requires the .NET 10 x64 SDK and Node.js 24 for -Test.
[CmdletBinding()]
param([switch] $Test, [string] $SdkRoot)
$ErrorActionPreference = 'Stop'
if (!$SdkRoot) { $SdkRoot = Split-Path -Parent (Get-Command dotnet.exe -CommandType Application -ErrorAction Stop).Source }
$sdk = (Resolve-Path -LiteralPath $SdkRoot).Path
$dotnet = Join-Path $sdk 'dotnet.exe'
$out = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..\..\obj\service-host'))
if (-not (Test-Path -LiteralPath $dotnet -PathType Leaf)) { throw 'Offline .NET 10 SDK required.' }
foreach ($dir in @($out, (Join-Path $out 'host'), (Join-Path $out 'bin'), (Join-Path $out 'int'))) {
    for ($p = [IO.DirectoryInfo]::new($dir); $null -ne $p; $p = $p.Parent) {
        if ($p.Exists -and ($p.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw 'Build directory must not contain links.'
        }
    }
}
$options = @{
    DOTNET_ROOT_X64 = $sdk
    DOTNET_CLI_HOME = (Join-Path $out 'cli')
    DOTNET_CLI_TELEMETRY_OPTOUT = '1'
    DOTNET_CLI_WORKLOAD_UPDATE_NOTIFY_DISABLE = '1'
    DOTNET_ADD_GLOBAL_TOOLS_TO_PATH = '0'
    DOTNET_NOLOGO = '1'
    NUGET_PACKAGES = (Join-Path $out 'packages')
}
$prior = @{}
Push-Location -LiteralPath $PSScriptRoot
try {
    foreach ($name in $options.Keys) {
        $prior[$name] = [Environment]::GetEnvironmentVariable($name)
        [Environment]::SetEnvironmentVariable($name, $options[$name])
    }
    if ((& $dotnet --version) -notmatch '^10\.') { throw 'The active SDK must be .NET 10.' }
    $publish = @(
        'publish', 'NodeGSC.ServiceHost.csproj', '--configuration', 'Release', '--disable-build-servers',
        '--output', (Join-Path $out 'host'), '--configfile', (Join-Path $PSScriptRoot 'NuGet.Config'),
        "-p:BaseIntermediateOutputPath=$out\int/", "-p:BaseOutputPath=$out\bin/",
        '-p:UseSharedCompilation=false'
    )
    & $dotnet @publish
    if ($LASTEXITCODE -ne 0) { throw 'Offline service host build failed.' }
    if ($Test) {
        & node --test 'host.test.cjs'
        if ($LASTEXITCODE -ne 0) { throw 'Service host fixtures failed.' }
    }
} finally {
    foreach ($name in $prior.Keys) { [Environment]::SetEnvironmentVariable($name, $prior[$name]) }
    Pop-Location
}
