param([Parameter(Mandatory=$true)][string]$Config,[string]$Binary,[string]$OutputDirectory)
$ErrorActionPreference='Stop'
$configuration=Get-Content -LiteralPath $Config -Raw | ConvertFrom-Json
foreach($key in @('instance','region')){if($configuration.$key -notmatch '^[A-Za-z0-9-]+$'){throw "Invalid deployment $key"}}
$cli=$configuration.workbench
if(-not $cli){$command=Get-Command workbench -ErrorAction SilentlyContinue;if($command){$cli=$command.Source}else{$cli=Join-Path $env:LOCALAPPDATA 'Programs\workbench\workbench.exe'}}
if(-not (Test-Path -LiteralPath $cli)){throw 'Workbench CLI is unavailable'}
if(-not $Binary){$Binary=Join-Path $PSScriptRoot 'bin\DoonWorkbench.exe'}
$Binary=(Resolve-Path -LiteralPath $Binary).Path
if(-not $OutputDirectory){$OutputDirectory=Join-Path $PSScriptRoot 'bin\release'}
New-Item -ItemType Directory -Path $OutputDirectory -Force | Out-Null
$OutputDirectory=(Resolve-Path -LiteralPath $OutputDirectory).Path
$originReport=Join-Path $OutputDirectory 'origin.txt'
$originProcess=Start-Process -FilePath $Binary -ArgumentList ('--show-update-origin --report "'+$originReport+'"') -Wait -PassThru -WindowStyle Hidden
$expectedOrigin=if($configuration.canonicalOrigin){$configuration.canonicalOrigin}else{$configuration.origin}
if($originProcess.ExitCode -ne 0 -or (Get-Content -LiteralPath $originReport -Raw).Trim() -ne $expectedOrigin){throw 'Binary update origin differs from the selected server channel'}
$info=[Diagnostics.FileVersionInfo]::GetVersionInfo($Binary)
if($info.ProductName -ne 'Doon Kingdee Workbench'){throw 'Not the sales-order workbench binary'}
$version="$($info.FileMajorPart).$($info.FileMinorPart).$($info.FileBuildPart)"
$commit=(& git -C $PSScriptRoot rev-parse HEAD).Trim()
if($LASTEXITCODE -ne 0){throw 'Cannot resolve release source commit'}
$dirty=& git -C $PSScriptRoot status --porcelain --untracked-files=no
if($dirty){throw 'Commit the tested source before publishing'}
$python=if($configuration.python){$configuration.python}else{'python'}
& (Join-Path $PSScriptRoot 'pack-portable.ps1') -Binary $Binary -OutputDirectory $OutputDirectory -Python $python
$portable=Get-Content -LiteralPath (Join-Path $OutputDirectory 'portable.json') -Raw | ConvertFrom-Json
$file="DoonWorkbench-$version.exe"
$manifest=[ordered]@{format='doon-kingdee-workbench-update-v1';version=$version;file=$file;bytes=(Get-Item -LiteralPath $Binary).Length;sha256=(Get-FileHash -LiteralPath $Binary -Algorithm SHA256).Hash.ToLowerInvariant();commit=$commit;portable=$portable}
$manifestPath=Join-Path $OutputDirectory 'latest.json'
[IO.File]::WriteAllText($manifestPath,($manifest|ConvertTo-Json),[Text.UTF8Encoding]::new($false))
$remoteConfig=[ordered]@{origin=$configuration.origin;releaseDirectory=$configuration.releaseDirectory;nginxSite=$configuration.nginxSite;legacyManifest=$configuration.legacyManifest;canonicalOrigin=$configuration.canonicalOrigin;promoteLegacy=[bool]$configuration.promoteLegacy}
$payload=[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes(($remoteConfig|ConvertTo-Json -Compress)))
$stage='/tmp/doon-workbench-release-'+[guid]::NewGuid().ToString('N')
function Invoke-Remote([string]$Command){
 $raw=& $cli exec --instance-id $configuration.instance --region $configuration.region --command $Command --output json
 if($LASTEXITCODE -ne 0){throw 'Server connection failed'}
 $result=$raw|ConvertFrom-Json
 if($result.exit_code -ne 0){throw ("Server release failed: "+$result.stderr)}
 return $result.stdout
}
$remoteSource=Get-Content -LiteralPath (Join-Path $PSScriptRoot 'publish-remote.py') -Raw
$encoded=[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($remoteSource))
$bootstrap="python3 -c 'import base64,sys; sys.argv=[`"publish-remote.py`",`"setup`",`"$payload`",`"$stage`" ]; exec(compile(base64.b64decode(`"$encoded`"),`"publish-remote.py`",`"exec`"))'"
Write-Output (Invoke-Remote $bootstrap)
foreach($pair in @(@($Binary,"$stage/new.exe"),@($manifestPath,"$stage/latest.json"),@((Join-Path $PSScriptRoot 'publish-remote.py'),"$stage/publish.py"),@((Join-Path $OutputDirectory $portable.file),"$stage/portable.zip"),@((Join-Path $PSScriptRoot 'portable-data.py'),"$stage/portable-data.py"))){
 & $cli upload $pair[0] $pair[1] --instance-id $configuration.instance --region $configuration.region
 if($LASTEXITCODE -ne 0){throw 'Release upload failed'}
}
$result=Invoke-Remote "python3 '$stage/publish.py' publish '$stage'"
Write-Output $result
$result|Set-Content -LiteralPath (Join-Path $OutputDirectory 'published.json') -Encoding UTF8
