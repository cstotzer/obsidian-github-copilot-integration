# Installs the pinned CLI into folders whose paths have spaces and parentheses,
# so they get real npm shims, plus an argv-echo shim next to each one that shows
# which arguments actually arrive. Also installs cross-spawn (probe case (e))
# into a temp folder outside the repo.
param([string]$Version = '1.0.117', [string]$CrossSpawn = '7.0.6')
. "$PSScriptRoot\common.ps1"

$folders = @('C:\probe\dir with spaces', 'C:\probe\Program Files (x86)\copilot')
New-Item -ItemType Directory -Force -Path 'C:\probe\log dir' | Out-Null
$results = foreach ($dir in $folders) {
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  $r = Invoke-Captured 'npm.cmd' @('install', '-g', '--prefix', $dir, "@github/copilot@$Version", '--no-fund', '--no-audit') 900
  Save-Log ("npm-install-prefix-" + ($dir -replace '[^A-Za-z0-9]+', '_')) ("exit $($r.exitCode)`n$($r.stdout)`n$($r.stderr)")
  # argv-echo: an npm-style .cmd shim that runs node on a script printing its argv as JSON.
  Copy-Item "$PSScriptRoot\argv-echo.js" (Join-Path $dir 'argv-echo.js') -Force
  Set-Content -Path (Join-Path $dir 'argv-echo.cmd') -Encoding ascii -Value "@ECHO off`r`nnode `"%~dp0\argv-echo.js`" %*`r`n"
  [pscustomobject]@{
    folder = $dir
    exitCode = $r.exitCode
    ms = $r.ms
    entries = @(Get-ChildItem -LiteralPath $dir -Force -File | ForEach-Object Name)
    shimExists = Test-Path (Join-Path $dir 'copilot.cmd')
  }
}

$deps = Join-Path $env:RUNNER_TEMP 'probe-deps'
New-Item -ItemType Directory -Force -Path $deps | Out-Null
$cs = Invoke-Captured 'npm.cmd' @('install', '--prefix', $deps, "cross-spawn@$CrossSpawn", '--no-fund', '--no-audit', '--no-save') 300
if ($env:GITHUB_ENV) { Add-Content $env:GITHUB_ENV "PROBE_DEPS=$deps" }

Save-Section 'prefixes' ([ordered]@{ folders = @($results); crossSpawn = [ordered]@{ version = $CrossSpawn; folder = $deps; exitCode = $cs.exitCode; stderr = $cs.stderr } })
Add-SummaryTable 'Prefix installs (spaces, parentheses)' @($results | ForEach-Object { [pscustomobject]@{ folder = $_.folder; exit = $_.exitCode; ms = $_.ms; 'copilot.cmd' = $_.shimExists; files = ($_.entries -join ', ') } }) @('folder', 'exit', 'ms', 'copilot.cmd', 'files') "cross-spawn $CrossSpawn into ``$deps``: exit $($cs.exitCode)"
