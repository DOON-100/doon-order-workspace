param([string]$Binary,[Parameter(Mandatory=$true)][string]$OutputDirectory,[string]$Python='python')
$ErrorActionPreference='Stop'
if(-not $Binary){$Binary=Join-Path $PSScriptRoot 'bin\DoonWorkbench.exe'}
$Binary=(Resolve-Path -LiteralPath $Binary).Path
$info=[Diagnostics.FileVersionInfo]::GetVersionInfo($Binary)
if($info.ProductName -ne 'Doon Kingdee Workbench'){throw 'Not a workbench executable'}
$version="$($info.FileMajorPart).$($info.FileMinorPart).$($info.FileBuildPart)"
New-Item -ItemType Directory -Force -Path $OutputDirectory | Out-Null
$OutputDirectory=(Resolve-Path -LiteralPath $OutputDirectory).Path
$stage=Join-Path $OutputDirectory ('portable-stage-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $stage | Out-Null
$program=Join-Path $stage 'DoonWorkbench.exe'
Copy-Item -LiteralPath $Binary -Destination $program
$data=Join-Path $stage 'data'
if(Test-Path -LiteralPath $data){throw 'Portable seed must start in a new empty data directory'}
$report=Join-Path $OutputDirectory ('initialize-'+[guid]::NewGuid().ToString('N')+'.txt')
$process=Start-Process -FilePath $program -WorkingDirectory $stage -ArgumentList ('--data "'+$data+'" --check-views --report "'+$report+'"') -Wait -PassThru -WindowStyle Hidden
if($process.ExitCode -ne 0 -or (Get-Content -LiteralPath $report -Raw).Trim() -ne 'views-ok'){throw 'Portable initialization failed'}
$validator=Join-Path $PSScriptRoot 'portable-data.py'
& $Python $validator seal $stage
if($LASTEXITCODE -ne 0){throw 'Portable data validation failed'}
[IO.File]::WriteAllText((Join-Path $stage '使用说明.txt'),"解压后双击 DoonWorkbench.exe 即可使用，data 已准备好。`r`n已有资料请使用程序内的一键更新，保留原 data 文件夹。`r`n",[Text.UTF8Encoding]::new($true))
Add-Type -AssemblyName System.IO.Compression.FileSystem
$temporary=Join-Path $OutputDirectory ('portable-'+[guid]::NewGuid().ToString('N')+'.zip')
[IO.Compression.ZipFile]::CreateFromDirectory($stage,$temporary)
$exeHash=(Get-FileHash -LiteralPath $Binary).Hash.ToLowerInvariant()
$verification=& $Python $validator verify $temporary $exeHash
if($LASTEXITCODE -ne 0){throw 'Portable archive verification failed'}
$hash=(Get-FileHash -LiteralPath $temporary).Hash.ToLowerInvariant()
$file="doon-workbench-$version-ready-$hash.zip"
$archive=Join-Path $OutputDirectory $file
if(Test-Path -LiteralPath $archive){if((Get-FileHash -LiteralPath $archive).Hash.ToLowerInvariant() -ne $hash){throw 'Immutable portable archive mismatch'}}else{Copy-Item -LiteralPath $temporary -Destination $archive}
$result=[ordered]@{format='doon-ready-portable-v1';file=$file;bytes=(Get-Item -LiteralPath $archive).Length;sha256=$hash;exe_sha256=$exeHash;version=$version}
$result|ConvertTo-Json|Set-Content -LiteralPath (Join-Path $OutputDirectory 'portable.json') -Encoding UTF8
Write-Output $verification
Write-Output ("Ready-to-use portable package: "+$archive)
