param(
    [string]$NodePath = (Join-Path $env:ProgramFiles 'nodejs\node.exe')
)

$ErrorActionPreference = 'Stop'
$projectRoot = (Resolve-Path -LiteralPath (Split-Path $PSScriptRoot -Parent)).Path
$guardianScript = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot 'service-host.mjs')).Path
$nodeExecutable = (Resolve-Path -LiteralPath $NodePath).Path
$dataDirectory = Join-Path $projectRoot 'lan-data'
New-Item -ItemType Directory -Path $dataDirectory -Force | Out-Null

$guardianArgument = '"' + $guardianScript + '"'
$guardianProcess = Start-Process -FilePath $nodeExecutable `
    -ArgumentList @($guardianArgument) `
    -WorkingDirectory $projectRoot `
    -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $dataDirectory 'service-host-output.log') `
    -RedirectStandardError (Join-Path $dataDirectory 'service-host-error.log') `
    -PassThru

$null = $guardianProcess.Handle
$guardianProcess.WaitForExit()
$guardianProcess.Refresh()
exit $guardianProcess.ExitCode
