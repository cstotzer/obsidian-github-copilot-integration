# Shared helpers for the Windows probe (windows-probe.yml). Dot-source it.
# Every probe step writes its section to $env:PROBE_OUT\sections\<name>.json and
# appends its own Markdown table to the job summary, so one failing step does not
# hide the others. report.mjs merges the sections into probe-report.json.

$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'

$script:ProbeOut = if ($env:PROBE_OUT) { $env:PROBE_OUT } else { Join-Path $env:RUNNER_TEMP 'probe-out' }
New-Item -ItemType Directory -Force -Path (Join-Path $ProbeOut 'sections'), (Join-Path $ProbeOut 'logs') | Out-Null

function Save-Section([string]$Name, $Data) {
  $path = Join-Path $ProbeOut "sections\$Name.json"
  $Data | ConvertTo-Json -Depth 12 | Set-Content -Path $path -Encoding utf8
}

function Save-Log([string]$Name, [string]$Text) {
  Set-Content -Path (Join-Path $ProbeOut "logs\$Name.log") -Value $Text -Encoding utf8
}

function ConvertTo-Cell($Value) {
  if ($null -eq $Value) { return '' }
  $s = if ($Value -is [string]) { $Value } else { ($Value | Out-String).Trim() }
  $s = $s -replace '\|', '\|' -replace "`r?`n", '<br>'
  if ($s.Length -gt 400) { $s = $s.Substring(0, 400) + '…' }
  return $s
}

function Add-SummaryTable([string]$Title, [object[]]$Rows, [string[]]$Columns, [string]$Note) {
  $lines = @("### $Title", '')
  if ($Note) { $lines += $Note; $lines += '' }
  if (-not $Rows -or $Rows.Count -eq 0) {
    $lines += '_No rows._'
  } else {
    if (-not $Columns) { $Columns = $Rows[0].PSObject.Properties.Name }
    $lines += '| ' + ($Columns -join ' | ') + ' |'
    $lines += '|' + (($Columns | ForEach-Object { '---' }) -join '|') + '|'
    foreach ($r in $Rows) {
      $lines += '| ' + (($Columns | ForEach-Object { ConvertTo-Cell $r.$_ }) -join ' | ') + ' |'
    }
  }
  $lines += ''
  if ($env:GITHUB_STEP_SUMMARY) { Add-Content -Path $env:GITHUB_STEP_SUMMARY -Value ($lines -join "`n") -Encoding utf8 }
  else { $lines | Write-Output }
}

# Runs a native command, returns exit code and combined output; never throws.
function Invoke-Captured([string]$File, [string[]]$Arguments, [int]$TimeoutSec = 120) {
  # Resolve a bare name to its full path first: started by bare name, an npm
  # .cmd shim's %~dp0 resolves to the current directory, not the shim's folder.
  if ($File -and -not [System.IO.Path]::IsPathRooted($File)) {
    $resolved = Get-Command $File -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($resolved) { $File = $resolved.Source }
  }
  $psi = [System.Diagnostics.ProcessStartInfo]::new($File)
  foreach ($a in $Arguments) { $psi.ArgumentList.Add($a) }
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $psi.UseShellExecute = $false
  $sw = [System.Diagnostics.Stopwatch]::StartNew()
  try {
    $p = [System.Diagnostics.Process]::Start($psi)
    $outTask = $p.StandardOutput.ReadToEndAsync()
    $errTask = $p.StandardError.ReadToEndAsync()
    if (-not $p.WaitForExit($TimeoutSec * 1000)) { $p.Kill($true); $timedOut = $true } else { $timedOut = $false }
    $p.WaitForExit()
    $sw.Stop()
    [pscustomobject]@{
      exitCode = if ($timedOut) { $null } else { $p.ExitCode }
      timedOut = $timedOut
      stdout = $outTask.Result
      stderr = $errTask.Result
      ms = $sw.ElapsedMilliseconds
      error = $null
    }
  } catch {
    $sw.Stop()
    [pscustomobject]@{ exitCode = $null; timedOut = $false; stdout = ''; stderr = ''; ms = $sw.ElapsedMilliseconds; error = $_.Exception.Message }
  }
}

function Get-FirstLine([string]$Text) {
  if (-not $Text) { return '' }
  return ($Text -split "`r?`n" | Where-Object { $_.Trim() } | Select-Object -First 1)
}

# What kind of file a path is: link or file, link target, extension, size,
# PE executable or script (with its first lines).
function Get-FileKind([string]$Path) {
  $item = Get-Item -LiteralPath $Path -Force -ErrorAction SilentlyContinue
  if (-not $item) { return [pscustomobject]@{ path = $Path; exists = $false } }
  $kind = if ($item.PSIsContainer) { 'directory' } else { 'file' }
  $target = $null
  if ($item.LinkType) { $target = ($item.Target | Select-Object -First 1) }
  $resolved = if ($target) { Get-Item -LiteralPath $target -Force -ErrorAction SilentlyContinue } else { $item }
  $contentKind = $null; $firstLines = $null; $size = $null
  if ($resolved -and -not $resolved.PSIsContainer) {
    $size = $resolved.Length
    try {
      $fs = [System.IO.File]::OpenRead($resolved.FullName)
      $buf = [byte[]]::new(2); [void]$fs.Read($buf, 0, 2); $fs.Close()
      if ($buf[0] -eq 0x4D -and $buf[1] -eq 0x5A) { $contentKind = 'PE executable (MZ)' }
      else {
        $contentKind = 'text'
        $firstLines = (Get-Content -LiteralPath $resolved.FullName -TotalCount 12 -ErrorAction SilentlyContinue) -join "`n"
      }
    } catch { $contentKind = "unreadable: $($_.Exception.Message)" }
  }
  [pscustomobject]@{
    path = $item.FullName
    exists = $true
    name = $item.Name
    extension = $item.Extension
    kind = $kind
    linkType = $item.LinkType
    isSymlink = ($item.LinkType -eq 'SymbolicLink')
    target = $target
    targetExists = if ($target) { [bool]$resolved } else { $null }
    size = $size
    contentKind = $contentKind
    firstLines = $firstLines
  }
}

function Get-RegistryPath {
  $userRaw = (Get-Item 'HKCU:\Environment').GetValue('Path', $null, 'DoNotExpandEnvironmentNames')
  $machineRaw = (Get-Item 'HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager\Environment').GetValue('Path', $null, 'DoNotExpandEnvironmentNames')
  [pscustomobject]@{
    userRaw = $userRaw
    userExpanded = [System.Environment]::GetEnvironmentVariable('Path', 'User')
    machineRaw = $machineRaw
    machineExpanded = [System.Environment]::GetEnvironmentVariable('Path', 'Machine')
  }
}

# PATH as a new process would get it: the registry User + Machine Path, as the
# plugin's PowerShell lookup builds it.
function Get-FreshPath {
  $u = [System.Environment]::GetEnvironmentVariable('Path', 'User')
  $m = [System.Environment]::GetEnvironmentVariable('Path', 'Machine')
  return "$u;$m"
}

function Get-CopilotInFreshShell {
  $cmd = '$env:Path = [Environment]::GetEnvironmentVariable(''Path'',''User'') + '';'' + [Environment]::GetEnvironmentVariable(''Path'',''Machine''); ' +
         '@(Get-Command copilot -All -ErrorAction SilentlyContinue | ForEach-Object { [pscustomobject]@{ source = $_.Source; commandType = "$($_.CommandType)"; version = "$($_.Version)" } }) | ConvertTo-Json -Depth 3 -AsArray'
  $r = Invoke-Captured 'pwsh' @('-NoProfile', '-NonInteractive', '-Command', $cmd) 60
  $parsed = $null
  try { $parsed = $r.stdout | ConvertFrom-Json } catch { }
  [pscustomobject]@{ all = $parsed; first = if ($parsed) { $parsed[0].source } else { $null }; raw = $r }
}

function Get-CopilotVersion([string]$Path) {
  $r = Invoke-Captured $Path @('--version') 120
  [pscustomobject]@{ path = $Path; exitCode = $r.exitCode; firstLine = Get-FirstLine $r.stdout; stderr = $r.stderr; error = $r.error; ms = $r.ms }
}
