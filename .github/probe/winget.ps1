# WinGet install of the Copilot CLI and where it lands.
# If winget is missing, repair it with the official Microsoft.WinGet.Client module.
. "$PSScriptRoot\common.ps1"

$data = [ordered]@{}

function Find-Winget {
  $c = Get-Command winget -ErrorAction SilentlyContinue
  if ($c) { return $c.Source }
  $alias = Join-Path $env:LOCALAPPDATA 'Microsoft\WindowsApps\winget.exe'
  if (Test-Path $alias) { return $alias }
  return $null
}

$winget = Find-Winget
$data.wingetInitiallyAvailable = [bool]$winget
$data.repair = $null
if (-not $winget) {
  $repair = [ordered]@{ attempted = $true }
  try {
    Install-PackageProvider -Name NuGet -MinimumVersion 2.8.5.201 -Force -Scope CurrentUser -ErrorAction Stop | Out-Null
    Install-Module Microsoft.WinGet.Client -Repository PSGallery -Force -Scope CurrentUser -AllowClobber -ErrorAction Stop
    $repair.moduleVersion = (Get-Module Microsoft.WinGet.Client -ListAvailable | Select-Object -First 1).Version.ToString()
    Import-Module Microsoft.WinGet.Client -ErrorAction Stop
    $repair.output = (Repair-WinGetPackageManager -Latest -Force -ErrorAction Stop *>&1 | Out-String)
    $repair.ok = $true
  } catch {
    $repair.ok = $false
    $repair.error = $_.Exception.Message
  }
  $winget = Find-Winget
  $repair.wingetAfterRepair = $winget
  $data.repair = $repair
}
$data.wingetPath = $winget

if (-not $winget) {
  $data.installed = $false
  $data.note = 'winget missing and repair failed; WinGet probe skipped.'
  Save-Section 'winget' $data
  Add-SummaryTable 'WinGet' @([pscustomobject]@{ Fact = 'winget'; Value = 'missing; repair failed' }, [pscustomobject]@{ Fact = 'repair error'; Value = $data.repair.error }) @('Fact', 'Value')
  exit 0
}

$wingetVersion = Invoke-Captured $winget @('--version') 60
$data.wingetVersion = Get-FirstLine $wingetVersion.stdout

$common = @('--accept-source-agreements', '--disable-interactivity')
$psBefore = Invoke-Captured $winget (@('list', '--id', 'Microsoft.PowerShell', '-e') + $common) 120
$pwshBefore = @(Get-ChildItem "$env:ProgramFiles\PowerShell" -Directory -ErrorAction SilentlyContinue | ForEach-Object Name)

$install = Invoke-Captured $winget @('install', '--id', 'GitHub.Copilot', '-e', '--accept-source-agreements', '--accept-package-agreements', '--disable-interactivity') 900
Save-Log 'winget-install' ("exit $($install.exitCode)`n--- stdout ---`n$($install.stdout)`n--- stderr ---`n$($install.stderr)")
$data.install = [ordered]@{ exitCode = $install.exitCode; exitCodeHex = if ($null -ne $install.exitCode) { '0x{0:X8}' -f $install.exitCode } else { $null }; ms = $install.ms; error = $install.error; timedOut = $install.timedOut }
$data.installed = ($install.exitCode -eq 0)
$data.installOutputDependencyLines = @(($install.stdout -split "`r?`n") | Where-Object { $_ -match 'depend|PowerShell' } | ForEach-Object { $_.Trim() })

$psAfter = Invoke-Captured $winget (@('list', '--id', 'Microsoft.PowerShell', '-e') + $common) 120
$pwshAfter = @(Get-ChildItem "$env:ProgramFiles\PowerShell" -Directory -ErrorAction SilentlyContinue | ForEach-Object Name)
$show = Invoke-Captured $winget @('show', '--id', 'GitHub.Copilot', '-e', '--accept-source-agreements', '--disable-interactivity') 120
Save-Log 'winget-show' $show.stdout
$copilotList = Invoke-Captured $winget (@('list', '--id', 'GitHub.Copilot', '-e') + $common) 120
$data.wingetListCopilot = $copilotList.stdout
$data.powershell7 = [ordered]@{
  wingetListBefore = $psBefore.stdout
  wingetListAfter = $psAfter.stdout
  programFilesPowerShellBefore = $pwshBefore
  programFilesPowerShellAfter = $pwshAfter
  manifestDependencyLines = @(($show.stdout -split "`r?`n") | Where-Object { $_ -match 'depend|PowerShell' } | ForEach-Object { $_.Trim() })
}

# Links folder: names, extensions, symlink or not, target.
$links = Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Links'
$data.linksFolder = $links
$data.links = @(Get-ChildItem -LiteralPath $links -Force -ErrorAction SilentlyContinue | ForEach-Object { Get-FileKind $_.FullName })

# Resolved in a fresh pwsh with the registry PATH (what a newly started app would find).
$fresh = Get-CopilotInFreshShell

# Package folder(s): where the link points, what the WinGet Packages folder holds,
# and the folder Get-Command resolves to (the installer may not use Links at all).
$packageDirs = @()
if ($fresh.first) { $packageDirs += (Split-Path -Parent $fresh.first) }
foreach ($l in $data.links) { if ($l.target) { $packageDirs += (Split-Path -Parent $l.target) } }
$packageDirs += @(Get-ChildItem (Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Packages') -Directory -Filter 'GitHub.Copilot*' -ErrorAction SilentlyContinue | ForEach-Object FullName)
$packageDirs += @(Get-ChildItem (Join-Path $env:ProgramFiles 'WinGet\Packages') -Directory -Filter 'GitHub.Copilot*' -ErrorAction SilentlyContinue | ForEach-Object FullName)
$data.packageFolders = @($packageDirs | Select-Object -Unique | ForEach-Object {
  $dir = $_
  [ordered]@{
    path = $dir
    copilotExe = Test-Path (Join-Path $dir 'copilot.exe')
    copilotCmd = Test-Path (Join-Path $dir 'copilot.cmd')
    copilotNoExt = Test-Path (Join-Path $dir 'copilot')
    entries = @(Get-ChildItem -LiteralPath $dir -Force -ErrorAction SilentlyContinue | ForEach-Object { Get-FileKind $_.FullName } | Select-Object name, extension, kind, linkType, size, contentKind)
  }
})

$data.getCommandFreshShell = $fresh.all
$data.getCommandFreshShellFirst = $fresh.first
$data.getCommandFreshShellRaw = $fresh.raw

# The entry point later steps (tcp matrix) use: the Links entry, or what Get-Command found.
$entry = ($data.links | Where-Object { $_.name -like 'copilot*' } | Select-Object -First 1).path
if (-not $entry) { $entry = $fresh.first }
$data.entryPoint = $entry
if ($entry) {
  $data.entryPointKind = Get-FileKind $entry
  $data.entryPointVersion = Get-CopilotVersion $entry
  if ($env:GITHUB_ENV) { Add-Content $env:GITHUB_ENV "WINGET_COPILOT=$entry" }
}
Save-Section 'winget' $data

$rows = @(
  [pscustomobject]@{ Fact = 'winget initially available'; Value = $data.wingetInitiallyAvailable },
  [pscustomobject]@{ Fact = 'repair'; Value = if ($data.repair) { "ok=$($data.repair.ok) $($data.repair.error)" } else { 'not needed' } },
  [pscustomobject]@{ Fact = 'winget version'; Value = $data.wingetVersion },
  [pscustomobject]@{ Fact = 'install exit'; Value = "$($data.install.exitCode) ($($data.install.exitCodeHex)), $($data.install.ms) ms" },
  [pscustomobject]@{ Fact = 'install output, dependency lines'; Value = ($data.installOutputDependencyLines -join "`n") },
  [pscustomobject]@{ Fact = 'Program Files\PowerShell before → after'; Value = "$($pwshBefore -join ',') → $($pwshAfter -join ',')" },
  [pscustomobject]@{ Fact = 'manifest dependency lines'; Value = ($data.powershell7.manifestDependencyLines -join "`n") },
  [pscustomobject]@{ Fact = 'Get-Command copilot (fresh pwsh, registry PATH)'; Value = (($fresh.all | ForEach-Object { "$($_.source) [$($_.commandType)]" }) -join "`n") },
  [pscustomobject]@{ Fact = 'entry point'; Value = $entry },
  [pscustomobject]@{ Fact = 'entry point --version'; Value = "exit $($data.entryPointVersion.exitCode): $($data.entryPointVersion.firstLine) $($data.entryPointVersion.error)" }
)
Add-SummaryTable 'WinGet' $rows @('Fact', 'Value')
Add-SummaryTable 'WinGet Links folder' @($data.links) @('name', 'extension', 'linkType', 'isSymlink', 'target', 'targetExists', 'size', 'contentKind') "Folder: ``$links``"
Add-SummaryTable 'WinGet package folders' @($data.packageFolders | ForEach-Object { [pscustomobject]@{ path = $_.path; 'copilot.exe' = $_.copilotExe; 'copilot.cmd' = $_.copilotCmd; copilot = $_.copilotNoExt; entries = (($_.entries | ForEach-Object name) -join ', ') } }) @('path', 'copilot.exe', 'copilot.cmd', 'copilot', 'entries')
