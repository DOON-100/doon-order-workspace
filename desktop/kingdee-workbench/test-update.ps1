param([Parameter(Mandatory=$true)][string]$LegacyBinary,[string]$Binary,[string]$Python='python',[string]$TestRoot)
$ErrorActionPreference='Stop'
if(-not $Binary){$Binary=Join-Path $PSScriptRoot 'bin\DoonWorkbench.exe'}
$Binary=(Resolve-Path -LiteralPath $Binary).Path
$LegacyBinary=(Resolve-Path -LiteralPath $LegacyBinary).Path
if(-not $TestRoot){$TestRoot=Join-Path $env:TEMP ('doon-update-integration-'+[guid]::NewGuid().ToString('N'))}
$TestRoot=[IO.Path]::GetFullPath($TestRoot)
if(Test-Path -LiteralPath $TestRoot){throw 'Use a new isolated test directory'}
New-Item -ItemType Directory -Path $TestRoot | Out-Null
$versionInfo=[Diagnostics.FileVersionInfo]::GetVersionInfo($Binary)
$version="$($versionInfo.FileMajorPart).$($versionInfo.FileMinorPart).$($versionInfo.FileBuildPart)"
$newHash=(Get-FileHash -LiteralPath $Binary).Hash.ToLowerInvariant()
$oldHash=(Get-FileHash -LiteralPath $LegacyBinary).Hash.ToLowerInvariant()
$release=@{format='doon-kingdee-workbench-update-v1';version=$version;file="DoonWorkbench-$version.exe";bytes=(Get-Item -LiteralPath $Binary).Length;sha256=$newHash}
$tools=Join-Path $TestRoot 'fixture-tools';New-Item -ItemType Directory -Path $tools | Out-Null
Copy-Item -LiteralPath $Binary -Destination (Join-Path $tools 'DoonWorkbench.exe')
$source='using System.IO;using System.Linq;using DoonPanelPreview;class Fixture{static void Main(string[] a){if(a.Length==1){File.WriteAllBytes(a[0],SelfTests.Workbook());return;}using(var db=new PriceStore(a[1])){var file=PriceParser.Parse(a[0]);var draft=OrderFlow.Create(file,file.Rows.Select(r=>r.Sheet).Distinct(),db.CodingRules());db.ArchiveOrder(file);db.SaveDraft(draft);File.WriteAllText(a[2],draft.Id);}}}'
[IO.File]::WriteAllText((Join-Path $tools 'Fixture.cs'),$source)
$compiler=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
& $compiler /nologo ('/r:'+(Join-Path $tools 'DoonWorkbench.exe')) ('/out:'+(Join-Path $tools 'Fixture.exe')) (Join-Path $tools 'Fixture.cs')
if($LASTEXITCODE -ne 0){throw 'Could not build synthetic fixture'}
$fixture=Join-Path $TestRoot 'synthetic-order.xlsx'; & (Join-Path $tools 'Fixture.exe') $fixture
$fingerprint=@'
import hashlib,json,os,sqlite3,sys
from pathlib import Path
root=Path(sys.argv[1]);db=sqlite3.connect('file:'+str(root/'prices.sqlite3')+'?mode=ro',uri=True)
dump='\n'.join(db.iterdump());db.close()
files={str(p.relative_to(root)):hashlib.sha256(p.read_bytes()).hexdigest() for p in root.rglob('*') if p.is_file() and p.name not in ['prices.sqlite3','prices.sqlite3-wal','prices.sqlite3-shm']}
print(hashlib.sha256(json.dumps({'dump':dump,'files':files},sort_keys=True).encode()).hexdigest())
'@
$fingerprintPath=Join-Path $TestRoot 'fingerprint.py';[IO.File]::WriteAllText($fingerprintPath,$fingerprint)
function Run-Program([string]$Exe,[string]$Arguments){$p=Start-Process -FilePath $Exe -ArgumentList $Arguments -Wait -PassThru -WindowStyle Hidden;return $p.ExitCode}
function Quote([string]$Text){return '"'+$Text+'"'}
$results=@()
foreach($scenario in @('success','rollback','tampered','already-current')){
 $root=Join-Path $TestRoot ($scenario+' 测试');New-Item -ItemType Directory -Path $root | Out-Null
 $target=Join-Path $root 'DoonWorkbench.exe';$data=Join-Path $root 'data'
 $original=if($scenario -eq 'already-current'){$Binary}else{$LegacyBinary}
 Copy-Item -LiteralPath $original -Destination $target
 $beforeHash=(Get-FileHash -LiteralPath $target).Hash.ToLowerInvariant()
 $report=Join-Path $root 'import.json'
 $exit=Run-Program $target ('--import-prices '+(Quote $fixture)+' --data '+(Quote $data)+' --report '+(Quote $report))
 if($exit -ne 0){throw "Synthetic initialization failed: $scenario"}
 $draftPath=Join-Path $root 'draft.id'; & (Join-Path $tools 'Fixture.exe') $fixture $data $draftPath;if($LASTEXITCODE -ne 0){throw 'Could not save synthetic draft'}
 $before=(& $Python $fingerprintPath $data).Trim();if($LASTEXITCODE -ne 0){throw 'Fingerprint failed'}
 $staging=Join-Path (Join-Path $root '.updates') ([guid]::NewGuid().ToString('N'));New-Item -ItemType Directory -Path $staging -Force | Out-Null
 $payload=Join-Path $staging 'new.exe';$helper=Join-Path $staging 'updater.exe';Copy-Item -LiteralPath $Binary -Destination $payload;Copy-Item -LiteralPath $Binary -Destination $helper
 $plan=@{Target=$target;Payload=$payload;OldHash=$beforeHash;Data=$data;Draft=(Get-Content -LiteralPath $draftPath -Raw);Account='moni';Parent=2147483647;ParentStarted=0;Release=$release;CheckOnly=$true}
 if($scenario -eq 'rollback'){$bad=Join-Path $root 'not-a-data-directory';[IO.File]::WriteAllText($bad,'preserved marker');$plan.Data=$bad}
 if($scenario -eq 'tampered'){$stream=[IO.File]::OpenWrite($payload);try{$stream.Position=100;$stream.WriteByte(17)}finally{$stream.Dispose()}}
 $planPath=Join-Path $staging 'plan.json';[IO.File]::WriteAllText($planPath,($plan|ConvertTo-Json -Depth 5),[Text.UTF8Encoding]::new($false))
 $exit=Run-Program $helper ('--apply-update '+(Quote $planPath)+' --quiet')
 $after=(& $Python $fingerprintPath $data).Trim();$hash=(Get-FileHash -LiteralPath $target).Hash.ToLowerInvariant();$result=Get-Content -LiteralPath (Join-Path $staging 'result.txt') -Raw
 if($before -ne $after){throw "Business rows or source files changed: $scenario"}
 if($scenario -eq 'success'){if($exit -ne 0 -or $hash -ne $newHash -or $result -notmatch '^updated ' -or (Get-FileHash -LiteralPath (Join-Path $staging 'previous.exe')).Hash.ToLowerInvariant() -ne $oldHash){throw 'Successful atomic update was not verified'}}
 else{if($exit -ne 1 -or $hash -ne $beforeHash -or $result -notmatch '^failed:'){throw "Expected safe failure was not verified: $scenario"}}
 $results+=@{scenario=$scenario;exit=$exit;dataPreserved=$true;programHash=$hash};Write-Output "PASS $scenario : data and originals preserved"
}
$results|ConvertTo-Json -Depth 4|Set-Content -LiteralPath (Join-Path $TestRoot 'result.json') -Encoding UTF8
