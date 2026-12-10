# Smart Farm - stop what dev-start.ps1 started: its 4 windows and everything running in them
# (broker 1884, server 4000, client 5173, 3D simulator 8090).
# Usage (project root):  powershell -ExecutionPolicy Bypass -File .\dev-stop.ps1
# The Windows Mosquitto service on port 1883 is not touched.

$Root = $PSScriptRoot
$PidFile = Join-Path $Root '.dev\windows.txt'

# 1. The windows dev-start.ps1 opened, with everything started inside them (taskkill /T = whole tree).
if (Test-Path $PidFile) {
  foreach ($id in Get-Content $PidFile) {
    if ($id -and (Get-Process -Id $id -ErrorAction SilentlyContinue)) { taskkill /T /F /PID $id | Out-Null }
  }
  Remove-Item $PidFile
}

# 2. Anything still listening on the dev ports (for example started by hand), with its parent
#    when that parent is a "node --watch" that would start it again.
foreach ($port in 1884, 4000, 5173, 8090) {
  $owners = (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue).OwningProcess | Sort-Object -Unique
  foreach ($id in $owners) {
    $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$id" -ErrorAction SilentlyContinue
    if ($proc) {
      $parent = Get-CimInstance Win32_Process -Filter "ProcessId=$($proc.ParentProcessId)" -ErrorAction SilentlyContinue
      if ($parent -and $parent.CommandLine -match '--watch') { taskkill /T /F /PID $parent.ProcessId | Out-Null }
      taskkill /T /F /PID $id 2>$null | Out-Null
    }
  }
}

foreach ($port in 1884, 4000, 5173, 8090) {
  $busy = [bool](Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)
  if ($busy) { Write-Host "port ${port}: still in use" -ForegroundColor Red } else { Write-Host "port ${port}: stopped" -ForegroundColor Green }
}
