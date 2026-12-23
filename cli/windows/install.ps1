param(
  [string]$InstallRoot = '', [switch]$SkipPathUpdate, [switch]$UpdateOnly,
  [string]$ExpectedCurrent, [string]$SessionHash, [string]$ConfigHash
)
$ErrorActionPreference = 'Stop'
$env:PSModulePath = [IO.Path]::Combine($PSHOME, 'Modules')
$AutoUpdate = $PSBoundParameters.ContainsKey('ExpectedCurrent') -or $PSBoundParameters.ContainsKey('SessionHash') -or $PSBoundParameters.ContainsKey('ConfigHash')
if ($AutoUpdate -and (-not $UpdateOnly -or $ExpectedCurrent -cnotmatch '\A\d+\.\d+\.\d+-[a-f0-9]{12}\z' -or
    $SessionHash -cnotmatch '\A[a-f0-9]{64}\z' -or $ConfigHash -cnotmatch '\A[a-f0-9]{64}\z')) {
  throw 'Invalid automatic update state.'
}

function Get-Sha256([string]$File) {
  $Stream = [IO.File]::OpenRead($File)
  $Algorithm = [Security.Cryptography.SHA256]::Create()
  try { return [BitConverter]::ToString($Algorithm.ComputeHash($Stream)).Replace('-', '').ToLowerInvariant() }
  finally { $Algorithm.Dispose(); $Stream.Dispose() }
}

function Get-UpdateSourceHash {
  $State = if ($env:DOON_CLI_HOME) { $env:DOON_CLI_HOME } else { Join-Path $env:LOCALAPPDATA 'Doon\CLI' }
  if (-not [IO.Path]::IsPathRooted($State) -or ((Get-Item -LiteralPath $State -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Unsafe CLI state directory.' }
  $Config = Join-Path $State 'config.json'
  $Session = Join-Path $State 'session.dpapi'
  foreach ($File in @($Config, $Session)) {
    $Item = Get-Item -LiteralPath $File -Force
    if ($Item.PSIsContainer -or $Item.LinkType -or ($Item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $Item.Length -lt 1 -or $Item.Length -gt 65536) { throw 'Invalid CLI state file.' }
  }
  if ($AutoUpdate -and (Get-Sha256 $Session) -cne $SessionHash) { throw 'CLI session changed.' }
  return Get-Sha256 $Config
}

function Get-ShimContent([string]$Release) {
  return '@echo off' + "`r`n" + '@call "%~dp0..\programs\' + $Release + '\doon.cmd" %*' + "`r`n"
}

function Test-Package([string]$Root) {
  $Root = [IO.Path]::GetFullPath($Root)
  if ((Get-Item -LiteralPath $Root -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Package root cannot be a link.' }
  $Manifest = Get-Content -LiteralPath (Join-Path $Root 'release.json') -Raw | ConvertFrom-Json
  if ($Manifest.format -ne 'doon-cli-windows-v1' -or $Manifest.platform -ne 'win32-x64') { throw 'Invalid CLI package format.' }
  $Items = @(Get-ChildItem -LiteralPath $Root -Force -Recurse)
  if (@($Items | Where-Object { $_.Attributes -band [IO.FileAttributes]::ReparsePoint }).Count) { throw 'Package links are not allowed.' }
  $Files = @($Items | Where-Object { -not $_.PSIsContainer -and $_.FullName -ne (Join-Path $Root 'release.json') })
  $Expected = @($Manifest.files.PSObject.Properties)
  if ($Files.Count -ne $Expected.Count) { throw 'Unexpected package files.' }
  foreach ($Entry in $Expected) {
    if ($Entry.Name -notmatch '^[a-zA-Z0-9._/-]+$' -or ($Entry.Name -split '/') -contains '..') { throw 'Invalid package path.' }
    $Target = [IO.Path]::GetFullPath((Join-Path $Root $Entry.Name))
    if (-not $Target.StartsWith($Root + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) { throw 'Unsafe package path.' }
    if (-not (Test-Path -LiteralPath $Target -PathType Leaf)) { throw 'Package file missing.' }
    if ((Get-Item -LiteralPath $Target).Length -ne $Entry.Value.bytes -or (Get-Sha256 $Target) -ne $Entry.Value.sha256) { throw 'Package integrity mismatch.' }
  }
  return $Manifest
}

$Manifest = Test-Package $PSScriptRoot
if (-not $InstallRoot) { $InstallRoot = Join-Path $env:LOCALAPPDATA 'Doon\CLI' }
if (-not [IO.Path]::IsPathRooted($InstallRoot)) { throw 'InstallRoot must be absolute.' }
$InstallRoot = [IO.Path]::GetFullPath($InstallRoot)
if ($InstallRoot -eq [IO.Path]::GetPathRoot($InstallRoot)) { throw 'Cannot install at a drive root.' }
if (Test-Path -LiteralPath $InstallRoot) {
  if ((Get-Item -LiteralPath $InstallRoot -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'InstallRoot cannot be a link.' }
}
$Version = [string]$Manifest.version
$Commit = [string]$Manifest.commit
if ($Version -notmatch '^\d+\.\d+\.\d+$' -or $Commit -notmatch '^[a-f0-9]{40}$') { throw 'Invalid release version.' }
$ReleaseId = $Version + '-' + $Commit.Substring(0, 12) + $(if ($Manifest.sourceDirty) { '-dev' } else { '' })
$Programs = Join-Path $InstallRoot 'programs'
$Bin = Join-Path $InstallRoot 'bin'
New-Item -ItemType Directory -Path $InstallRoot -Force | Out-Null
$LockPath = Join-Path $InstallRoot '.install.lock'
if ((Test-Path -LiteralPath $LockPath) -and ((Get-Item -LiteralPath $LockPath -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Install lock cannot be a link.' }
$InstallLock = $null
$Deadline = [DateTime]::UtcNow.AddMinutes(2)
while ($null -eq $InstallLock) {
  try { $InstallLock = [IO.File]::Open($LockPath, [IO.FileMode]::OpenOrCreate, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None) }
  catch [IO.IOException] {
    if ([DateTime]::UtcNow -ge $Deadline) { throw 'Another CLI installation is still running. Retry after it finishes.' }
    [Threading.Thread]::Sleep(200)
  }
}
try {
foreach ($Folder in @($Programs, $Bin)) {
  New-Item -ItemType Directory -Path $Folder -Force | Out-Null
  if ((Get-Item -LiteralPath $Folder -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Program directories cannot be links.' }
}
$ShimPath = Join-Path $Bin 'doon.cmd'
if ($AutoUpdate -and (-not (Test-Path -LiteralPath $ShimPath -PathType Leaf) -or
    ((Get-Item -LiteralPath $ShimPath -Force).Attributes -band [IO.FileAttributes]::ReparsePoint))) {
  throw 'Active CLI entry missing or unsafe.'
}
if ($UpdateOnly -and (Test-Path -LiteralPath $ShimPath)) {
  $CurrentShim = [IO.File]::ReadAllText($ShimPath)
  $Match = [regex]::Match($CurrentShim, 'programs\\(\d+\.\d+\.\d+-[a-f0-9]{12}(?:-dev)?)\\doon\.cmd')
  if (-not $Match.Success) { throw 'Installed CLI command entry is invalid.' }
  $Current = Test-Package (Join-Path $Programs $Match.Groups[1].Value)
  if ($AutoUpdate -and ($CurrentShim -cne (Get-ShimContent $ExpectedCurrent) -or
      $Current.sourceDirty -isnot [bool] -or $Current.sourceDirty -or $Manifest.sourceDirty -isnot [bool] -or $Manifest.sourceDirty -or
      $Current.commit -cnotmatch '\A[a-f0-9]{40}\z' -or ($Current.version + '-' + $Current.commit.Substring(0, 12)) -cne $ExpectedCurrent -or
      [version]$Current.version -ge [version]$Version)) { throw 'Active CLI changed or release is not newer.' }
  if ([version]$Current.version -gt [version]$Version) { throw 'A newer CLI was installed by another process. Restart the CLI before updating again.' }
}
$Target = Join-Path $Programs $ReleaseId
if (Test-Path -LiteralPath $Target) {
  $Existing = Test-Package $Target
  if (@($Existing.files.PSObject.Properties).Count -ne @($Manifest.files.PSObject.Properties).Count) { throw 'A different package already uses this release path.' }
  foreach ($Entry in $Manifest.files.PSObject.Properties) {
    $Old = $Existing.files.PSObject.Properties[$Entry.Name]
    if ($null -eq $Old -or $Old.Value.sha256 -ne $Entry.Value.sha256 -or $Old.Value.bytes -ne $Entry.Value.bytes) { throw 'A different package already uses this release path.' }
  }
} else {
  $Stage = Join-Path $Programs ('.install-' + [Guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Path $Stage | Out-Null
  try {
  foreach ($Item in Get-ChildItem -LiteralPath $PSScriptRoot -Force) { Copy-Item -LiteralPath $Item.FullName -Destination $Stage -Recurse }
  $Verified = Test-Package $Stage
  foreach ($MovePath in @($Stage, $Target)) {
    if (-not ([IO.Path]::GetFullPath($MovePath)).StartsWith($Programs + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) { throw 'Unsafe program installation path.' }
  }
  [IO.Directory]::Move($Stage, $Target)
  } finally {
    if (Test-Path -LiteralPath $Stage) {
      if ((Split-Path -Parent ([IO.Path]::GetFullPath($Stage))) -ne $Programs -or (Split-Path -Leaf $Stage) -notmatch '^\.install-[a-f0-9]{32}$' -or ((Get-Item -LiteralPath $Stage -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Unsafe installation cleanup path.' }
      Remove-Item -LiteralPath $Stage -Recurse -Force
    }
  }
}
$Shim = Get-ShimContent $ReleaseId
$NextShim = Join-Path $Bin ('.doon-' + [Guid]::NewGuid().ToString('N') + '.cmd')
try {
  [IO.File]::WriteAllText($NextShim, $Shim, [Text.Encoding]::ASCII)
  if ($AutoUpdate) {
    if ([IO.File]::ReadAllText($ShimPath) -cne $CurrentShim -or (Get-UpdateSourceHash) -cne $ConfigHash) { throw 'Update source or active CLI changed.' }
    [IO.File]::Replace($NextShim, $ShimPath, [NullString]::Value)
  } elseif (Test-Path -LiteralPath $ShimPath) { [IO.File]::Replace($NextShim, $ShimPath, [NullString]::Value) }
  else { [IO.File]::Move($NextShim, $ShimPath) }
} finally {
  if (Test-Path -LiteralPath $NextShim) { Remove-Item -LiteralPath $NextShim -Force }
}
if (-not $SkipPathUpdate) {
  $UserPath = [Environment]::GetEnvironmentVariable('Path', 'User')
  $Parts = @($UserPath -split ';' | Where-Object { $_ })
  if (-not @($Parts | Where-Object { $_.TrimEnd('\') -ieq $Bin.TrimEnd('\') }).Count) {
    [Environment]::SetEnvironmentVariable('Path', (($Parts + $Bin) -join ';'), 'User')
  }
}
if ($UpdateOnly -and -not $AutoUpdate) {
  # Explicit updates from earlier clients can establish the trusted source for future checks.
  try {
    $Hash = Get-UpdateSourceHash
    $Source = Join-Path $InstallRoot '.update-source'
    $Next = Join-Path $InstallRoot ('.update-source-' + [Guid]::NewGuid().ToString('N') + '.tmp')
    try {
      [IO.File]::WriteAllText($Next, $Hash, [Text.Encoding]::ASCII)
      if (Test-Path -LiteralPath $Source) {
        if ((Get-Item -LiteralPath $Source -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Invalid update source file.' }
        [IO.File]::Replace($Next, $Source, [NullString]::Value)
      } else { [IO.File]::Move($Next, $Source) }
    } finally {
      if (Test-Path -LiteralPath $Next) { Remove-Item -LiteralPath $Next -Force }
    }
  } catch { } # Source binding is optional after the entry has already been switched.
}
Write-Output ('Installed Doon CLI ' + $Version + '. Reopen your terminal, then run doon setup --server <company HTTPS origin>.')
} finally { $InstallLock.Dispose() }
