$ErrorActionPreference = 'Stop'
$framework = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
$output = Join-Path $PSScriptRoot 'bin'
New-Item -ItemType Directory -Force -Path $output | Out-Null
$refs = @('System.dll','System.Core.dll','System.Xml.dll','System.Xml.Linq.dll','System.Web.Extensions.dll','System.IO.Compression.dll','System.IO.Compression.FileSystem.dll','System.Xaml.dll','WPF\WindowsBase.dll','WPF\PresentationCore.dll','WPF\PresentationFramework.dll') | ForEach-Object { '/r:' + (Join-Path $framework $_) }
$sources = Get-ChildItem -LiteralPath $PSScriptRoot -Filter '*.cs' | ForEach-Object { $_.FullName }
$builtinRules = Join-Path $PSScriptRoot 'assets\builtin-coding-rules.xlsx'
if (!(Test-Path -LiteralPath $builtinRules)) { throw 'Missing bundled coding rules' }
$builtinSales = Join-Path $PSScriptRoot 'assets\builtin-sales-template.xlsx'
if (!(Test-Path -LiteralPath $builtinSales)) { throw 'Missing bundled sales template' }
$builtinMaterial = Join-Path $PSScriptRoot 'assets\builtin-material-template.xlsx'
if (!(Test-Path -LiteralPath $builtinMaterial)) { throw 'Missing bundled product template' }
$moniSales = Join-Path $PSScriptRoot 'assets\builtin-moni-sales-template.xlsx'
$moniMaterial = Join-Path $PSScriptRoot 'assets\builtin-moni-material-template.xlsx'
if (!(Test-Path -LiteralPath $moniSales) -or !(Test-Path -LiteralPath $moniMaterial)) { throw 'Missing bundled Moni templates' }
$customerOrderTemplate = Join-Path $PSScriptRoot 'assets\builtin-customer-order-template.xlsx'
if (!(Test-Path -LiteralPath $customerOrderTemplate)) { throw 'Missing bundled customer order template' }
$updateOrigin = Join-Path $PSScriptRoot 'assets\desktop-update-origin.json'
if (!(Test-Path -LiteralPath $updateOrigin)) { throw 'Missing private desktop update origin' }
$builtinNames = Join-Path $PSScriptRoot 'assets\builtin-product-names.json'
$builtinLoss = Join-Path $PSScriptRoot 'assets\builtin-loss-standard.xlsx'
if (!(Test-Path -LiteralPath $builtinLoss)) { throw 'Missing bundled loss standard' }
$refs += '/resource:' + $builtinLoss + ',DoonWorkbench.BuiltinLossStandard.xlsx'
$builtinLenses = Join-Path $PSScriptRoot 'assets\builtin-lens-names.json'
if (!(Test-Path -LiteralPath $builtinNames) -or !(Test-Path -LiteralPath $builtinLenses)) { throw 'Missing original naming configuration' }
& (Join-Path $framework 'csc.exe') /nologo /target:winexe /platform:x64 /optimize+ ('/out:' + (Join-Path $output 'DoonWorkbench.exe')) ('/resource:' + $builtinRules + ',DoonWorkbench.BuiltinCodingRules.xlsx') ('/resource:' + $builtinSales + ',DoonWorkbench.BuiltinSalesTemplate.xlsx') ('/resource:' + $builtinMaterial + ',DoonWorkbench.BuiltinMaterialTemplate.xlsx') ('/resource:' + $moniSales + ',DoonWorkbench.BuiltinMoniSalesTemplate.xlsx') ('/resource:' + $moniMaterial + ',DoonWorkbench.BuiltinMoniMaterialTemplate.xlsx') ('/resource:' + $builtinNames + ',DoonWorkbench.BuiltinProductNames.json') ('/resource:' + $builtinLenses + ',DoonWorkbench.BuiltinLensNames.json') ('/resource:' + $customerOrderTemplate + ',DoonWorkbench.CustomerOrderTemplate.xlsx') ('/resource:' + $updateOrigin + ',DoonWorkbench.DesktopUpdateOrigin.json') $refs $sources
if ($LASTEXITCODE -ne 0) { throw 'Desktop compilation failed' }
Write-Output (Join-Path $output 'DoonWorkbench.exe')
