# Environment snapshot: the process values Windows (and the runner) give a
# process, and the registry User and Machine Path, raw and expanded.
param([Parameter(Mandatory)][string]$Label)
. "$PSScriptRoot\common.ps1"

$names = @('Path', 'PATHEXT', 'TEMP', 'TMP', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA',
  'ComSpec', 'SystemRoot', 'ProgramFiles', 'ProgramFiles(x86)', 'PSModulePath')
$process = [ordered]@{}
foreach ($n in $names) { $process[$n] = [System.Environment]::GetEnvironmentVariable($n, 'Process') }

$reg = Get-RegistryPath
# Registry values of the same variables, where Windows stores them (User, then Machine).
$registryVars = [ordered]@{}
foreach ($n in $names) {
  $registryVars[$n] = [ordered]@{
    user = [System.Environment]::GetEnvironmentVariable($n, 'User')
    machine = [System.Environment]::GetEnvironmentVariable($n, 'Machine')
  }
}

$data = [ordered]@{
  label = $Label
  process = $process
  registry = $registryVars
  registryPath = $reg
  processPathEntries = @($process['Path'] -split ';' | Where-Object { $_ })
  registryUserPathEntries = @($reg.userExpanded -split ';' | Where-Object { $_ })
  registryMachinePathEntries = @($reg.machineExpanded -split ';' | Where-Object { $_ })
}
Save-Section "env-$Label" $data

$rows = foreach ($n in $names) {
  [pscustomobject]@{
    Variable = $n
    Process = $process[$n]
    'Registry User' = $registryVars[$n].user
    'Registry Machine' = $registryVars[$n].machine
  }
}
$rows += [pscustomobject]@{ Variable = 'Path (User, raw)'; Process = ''; 'Registry User' = $reg.userRaw; 'Registry Machine' = '' }
$rows += [pscustomobject]@{ Variable = 'Path (Machine, raw)'; Process = ''; 'Registry User' = ''; 'Registry Machine' = $reg.machineRaw }
Add-SummaryTable "Environment ($Label)" $rows @('Variable', 'Process', 'Registry User', 'Registry Machine') `
  'Process values are this step''s own environment. Registry values are what a newly started process (such as Obsidian from the Start menu) would build its environment from. Long cells are cut at 400 characters; probe-report.json has them in full.'
