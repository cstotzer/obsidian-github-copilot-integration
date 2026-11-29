# npm global install of the pinned Copilot CLI and where it lands.
param([string]$Version = '1.0.117')
. "$PSScriptRoot\common.ps1"

$data = [ordered]@{ package = "@github/copilot@$Version" }

$install = Invoke-Captured 'npm.cmd' @('install', '-g', "@github/copilot@$Version", '--no-fund', '--no-audit') 900
Save-Log 'npm-install-global' ("exit $($install.exitCode)`n--- stdout ---`n$($install.stdout)`n--- stderr ---`n$($install.stderr)")
$data.install = [ordered]@{ exitCode = $install.exitCode; ms = $install.ms; error = $install.error }

$prefix = Get-FirstLine (Invoke-Captured 'npm.cmd' @('prefix', '-g') 60).stdout
$data.prefix = $prefix
$data.appdataNpm = [ordered]@{ path = "$env:APPDATA\npm"; exists = Test-Path "$env:APPDATA\npm" }
$data.prefixEntries = @(Get-ChildItem -LiteralPath $prefix -Force -Filter 'copilot*' -ErrorAction SilentlyContinue | ForEach-Object { Get-FileKind $_.FullName })

$nested = Join-Path $prefix 'node_modules\@github\copilot\node_modules\@github\copilot-win32-x64\copilot.exe'
$hoisted = Join-Path $prefix 'node_modules\@github\copilot-win32-x64\copilot.exe'
$data.nativeExe = [ordered]@{
  nestedPath = $nested; nestedExists = Test-Path $nested
  hoistedPath = $hoisted; hoistedExists = Test-Path $hoisted
  allFound = @(Get-ChildItem -LiteralPath (Join-Path $prefix 'node_modules') -Recurse -Depth 5 -Filter 'copilot*.exe' -ErrorAction SilentlyContinue | ForEach-Object { [ordered]@{ path = $_.FullName; size = $_.Length } })
}
$exe = if (Test-Path $nested) { $nested } elseif (Test-Path $hoisted) { $hoisted } else { ($data.nativeExe.allFound | Select-Object -First 1).path }
$data.nativeExe.used = $exe
$data.nativeExe.layout = if (Test-Path $nested) { 'nested' } elseif (Test-Path $hoisted) { 'hoisted' } elseif ($exe) { 'elsewhere' } else { 'missing' }
$data.nativeExe.size = if ($exe) { (Get-Item $exe).Length } else { $null }
$data.packageJsonBin = (Get-Content (Join-Path $prefix 'node_modules\@github\copilot\package.json') -Raw -ErrorAction SilentlyContinue | ConvertFrom-Json).bin

$cmdShim = Join-Path $prefix 'copilot.cmd'
$data.versionViaCmdShim = Get-CopilotVersion $cmdShim
$data.versionViaPs1Shim = $null
if (Test-Path (Join-Path $prefix 'copilot.ps1')) {
  $r = Invoke-Captured 'pwsh' @('-NoProfile', '-NonInteractive', '-File', (Join-Path $prefix 'copilot.ps1'), '--version') 120
  $data.versionViaPs1Shim = [ordered]@{ exitCode = $r.exitCode; firstLine = Get-FirstLine $r.stdout; stderr = $r.stderr }
}
$data.versionViaNativeExe = if ($exe) { Get-CopilotVersion $exe } else { $null }

$fresh = Get-CopilotInFreshShell
$data.getCommandFreshShell = $fresh.all

if ($env:GITHUB_ENV) {
  Add-Content $env:GITHUB_ENV "NPM_PREFIX=$prefix"
  if ($exe) { Add-Content $env:GITHUB_ENV "NPM_COPILOT_EXE=$exe" }
}
Save-Section 'npm' $data

$rows = @(
  [pscustomobject]@{ Fact = 'install exit'; Value = "$($install.exitCode), $($install.ms) ms" },
  [pscustomobject]@{ Fact = 'npm prefix -g'; Value = $prefix },
  [pscustomobject]@{ Fact = '%APPDATA%\npm exists'; Value = "$($data.appdataNpm.exists) ($($data.appdataNpm.path))" },
  [pscustomobject]@{ Fact = 'native copilot.exe'; Value = "$($data.nativeExe.layout): $exe ($($data.nativeExe.size) bytes)" },
  [pscustomobject]@{ Fact = '--version via copilot.cmd'; Value = "exit $($data.versionViaCmdShim.exitCode): $($data.versionViaCmdShim.firstLine) $($data.versionViaCmdShim.error) ($($data.versionViaCmdShim.ms) ms)" },
  [pscustomobject]@{ Fact = '--version via copilot.ps1'; Value = if ($data.versionViaPs1Shim) { "exit $($data.versionViaPs1Shim.exitCode): $($data.versionViaPs1Shim.firstLine)" } else { 'no copilot.ps1' } },
  [pscustomobject]@{ Fact = '--version via native exe'; Value = if ($data.versionViaNativeExe) { "exit $($data.versionViaNativeExe.exitCode): $($data.versionViaNativeExe.firstLine) $($data.versionViaNativeExe.error) ($($data.versionViaNativeExe.ms) ms)" } else { 'no exe' } },
  [pscustomobject]@{ Fact = 'Get-Command copilot (fresh pwsh, registry PATH)'; Value = (($fresh.all | ForEach-Object { "$($_.source) [$($_.commandType)]" }) -join "`n") }
)
Add-SummaryTable 'npm install -g' $rows @('Fact', 'Value')
Add-SummaryTable 'npm prefix entries (copilot*)' @($data.prefixEntries | ForEach-Object { [pscustomobject]@{ name = $_.name; kind = $_.contentKind; size = $_.size; 'first lines' = $_.firstLines } }) @('name', 'kind', 'size', 'first lines')
