# Suspends or resumes a process on Windows (NtSuspendProcess / NtResumeProcess).
param([Parameter(Mandatory=$true)][int]$ProcId, [switch]$Resume)
Add-Type -Namespace Native -Name Ntdll -MemberDefinition @'
[DllImport("ntdll.dll")] public static extern uint NtSuspendProcess(IntPtr h);
[DllImport("ntdll.dll")] public static extern uint NtResumeProcess(IntPtr h);
'@
$p = Get-Process -Id $ProcId -ErrorAction Stop
if ($Resume) { [void][Native.Ntdll]::NtResumeProcess($p.Handle) } else { [void][Native.Ntdll]::NtSuspendProcess($p.Handle) }
