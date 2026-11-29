# Runner facts: image, Windows build, shells, Node.
. "$PSScriptRoot\common.ps1"

$cv = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion'
$ps51 = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$ps51Version = $null
if (Test-Path $ps51) {
  $r = Invoke-Captured $ps51 @('-NoProfile', '-NonInteractive', '-Command', '$PSVersionTable.PSVersion.ToString()') 60
  $ps51Version = Get-FirstLine $r.stdout
}
$node = Invoke-Captured 'node' @('--version') 30
$npm = Invoke-Captured 'npm.cmd' @('--version') 60
$pwshCmds = @(Get-Command pwsh -All -ErrorAction SilentlyContinue | ForEach-Object Source)

$data = [ordered]@{
  ImageOS = $env:ImageOS
  ImageVersion = $env:ImageVersion
  windowsProductName = $cv.ProductName
  windowsDisplayVersion = $cv.DisplayVersion
  windowsBuild = "$($cv.CurrentBuildNumber).$($cv.UBR)"
  osVersion = [System.Environment]::OSVersion.VersionString
  pwshVersion = $PSVersionTable.PSVersion.ToString()
  pwshPaths = $pwshCmds
  windowsPowerShell51Exists = (Test-Path $ps51)
  windowsPowerShell51Path = $ps51
  windowsPowerShell51Version = $ps51Version
  nodeVersion = Get-FirstLine $node.stdout
  nodePath = (Get-Command node).Source
  npmVersion = Get-FirstLine $npm.stdout
  userName = $env:USERNAME
  isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
  processArch = $env:PROCESSOR_ARCHITECTURE
}
Save-Section 'runner' $data
$rows = $data.GetEnumerator() | ForEach-Object { [pscustomobject]@{ Fact = $_.Key; Value = ($_.Value -join '; ') } }
Add-SummaryTable 'Runner' $rows @('Fact', 'Value')
