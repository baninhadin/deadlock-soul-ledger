<#
 Soul Ledger control.   ledger start | stop | restart | status | logs [-f] | admin | install | uninstall
 install makes it start by itself when you log in to Windows (Task Scheduler, no password, no admin needed).
#>
param([Parameter(Position = 0)][string]$Command = 'status', [switch]$f)
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$port = 8126
$pidFile = Join-Path $here "out\ledger-$port.pid"
$task = 'SoulLedger'

function Get-Health { try { Invoke-RestMethod "http://127.0.0.1:$port/healthz" -TimeoutSec 3 } catch { $null } }
function Get-LedgerPid {
    if (Test-Path $pidFile) { $p = [int](Get-Content $pidFile); if (Get-Process -Id $p -ErrorAction SilentlyContinue) { return $p } }
    # no usable pid file: whoever is listening on the site's port is the app
    (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1).OwningProcess
}

switch ($Command) {
    'start' {
        if (Get-Health) { 'Already running.'; break }
        Start-Process wscript.exe -ArgumentList '//B', (Join-Path $here 'launch.vbs') -WindowStyle Hidden
        1..30 | ForEach-Object { if (-not (Get-Health)) { Start-Sleep -Milliseconds 500 } }
        if (Get-Health) { 'Started. Site: http://127.0.0.1:8126  Control room: http://127.0.0.1:8126/admin' } else { 'Did not come up. See: ledger logs' }
    }
    'stop' {
        $p = Get-LedgerPid
        if ($p) { taskkill /PID $p /T /F | Out-Null; 'Stopped.' } else { 'Not running.' }
        # anything left from a crash: only our own tunnel and nothing else
        Get-CimInstance Win32_Process -Filter "Name='cloudflared.exe'" | Where-Object { $_.CommandLine -match 'soul-ledger.*tunnel\.yml|tunnel\.yml' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
    }
    'restart' { & $PSCommandPath stop; Start-Sleep 2; & $PSCommandPath start }
    'status' {
        $h = Get-Health
        if (-not $h) { 'Not running.'; break }
        "Running: uptime $([int]($h.uptime / 60)) min, tunnel $($h.tunnel), pid $(Get-LedgerPid)"
        Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -eq (Get-LedgerPid) -or $_.ParentProcessId -eq (Get-LedgerPid) } |
            ForEach-Object { '  {0,-16} pid {1,-7} {2:N0} MB' -f $_.Name, $_.ProcessId, ((Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue).WorkingSet64 / 1MB) }
        'Autostart at logon: ' + $(if (Get-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue) { 'on' } else { 'off (run: ledger install)' })
    }
    'logs' {
        $log = Join-Path $here 'out\logs\ledger.log'
        if ($f) { Get-Content $log -Tail 40 -Wait } else { Get-Content $log -Tail 60 }
    }
    'admin' { Start-Process 'http://127.0.0.1:8126/admin' }
    'install' {
        $action = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument "//B `"$(Join-Path $here 'launch.vbs')`"" -WorkingDirectory $here
        $trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
        $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -StartWhenAvailable
        Register-ScheduledTask -TaskName $task -Action $action -Trigger $trigger -Settings $settings -Description 'Soul Ledger website, downloader and tunnel' -Force | Out-Null
        'Installed: the Soul Ledger now starts when you log in.'
    }
    'uninstall' { Unregister-ScheduledTask -TaskName $task -Confirm:$false; 'Autostart removed.' }
    default { 'Usage: ledger start | stop | restart | status | logs [-f] | admin | install | uninstall' }
}
