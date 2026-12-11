# Enables or disables a current-user startup item (same mechanism Task Manager uses: StartupApproved).
param([Parameter(Mandatory=$true)][string]$Name, [switch]$Enable)
$base = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved'
$run  = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$target = $null
if ((Get-ItemProperty -Path $run -ErrorAction SilentlyContinue).PSObject.Properties.Name -contains $Name) { $target = "$base\Run" }
else {
  $sf = "$base\StartupFolder"
  $props = (Get-ItemProperty -Path $sf -ErrorAction SilentlyContinue).PSObject.Properties.Name
  foreach ($c in @($Name, "$Name.lnk")) { if ($props -contains $c) { $target = $sf; $Name = $c; break } }
}
if (-not $target) { throw 'Item not found in the current user startup entries (system-wide items need administrator tools).' }
if (-not (Test-Path $target)) { New-Item -Path $target -Force | Out-Null }
$bytes = if ($Enable) { [byte[]](2,0,0,0,0,0,0,0,0,0,0,0) } else { [byte[]](3,0,0,0,0,0,0,0,0,0,0,0) }
Set-ItemProperty -Path $target -Name $Name -Value $bytes -Type Binary
