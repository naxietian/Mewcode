# 诊断 Electron 启动：记录退出码、stderr、main.log
$ErrorActionPreference = 'Continue'
# 关键：清掉会把 Electron 变成纯 Node 的环境变量
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
Remove-Item Env:ELECTRON_NO_ATTACH_CONSOLE -ErrorAction SilentlyContinue
$desktop = Split-Path $PSScriptRoot -Parent
$exe = Join-Path $desktop 'node_modules\electron\dist\electron.exe'
Write-Host "electron.exe exists = $(Test-Path $exe)"
Write-Host "ELECTRON_RUN_AS_NODE = [$env:ELECTRON_RUN_AS_NODE]"
Write-Host "Windows = $([Environment]::OSVersion.VersionString)"

$out = Join-Path $env:TEMP 'electron-diag-out.log'
$err = Join-Path $env:TEMP 'electron-diag-err.log'
Remove-Item $out, $err -ErrorAction SilentlyContinue

$p = Start-Process -FilePath $exe -ArgumentList '.', '--no-sandbox', '--enable-logging' `
  -WorkingDirectory $desktop -RedirectStandardOutput $out -RedirectStandardError $err -PassThru
Start-Sleep -Seconds 12
if (-not $p.HasExited) {
  Write-Host 'PROCESS ALIVE (window should be open); killing'
  $p.Kill()
} else {
  Write-Host ("EXITCODE={0} (0x{1:X8})" -f $p.ExitCode, $p.ExitCode)
}

Write-Host "`n--- stderr ---"
if (Test-Path $err) { Get-Content $err -Tail 80 } else { Write-Host '(none)' }
Write-Host "`n--- main.log (LOCALAPPDATA) ---"
$mlog = Join-Path $env:LOCALAPPDATA 'mewcode-desktop\logs\main.log'
if (Test-Path $mlog) { Get-Content $mlog -Tail 15 } else { Write-Host '(none)' }
Write-Host "`n--- boot marker (TEMP) ---"
$boot = Join-Path $env:TEMP 'mewcode-desktop-boot.log'
if (Test-Path $boot) { Get-Content $boot -Tail 15 } else { Write-Host '(none)' }
Write-Host "`n--- backend.log ---"
$blog = Join-Path $env:APPDATA 'mewcode-desktop\logs\backend.log'
if (Test-Path $blog) { Get-Content $blog -Tail 10 } else { Write-Host '(none)' }