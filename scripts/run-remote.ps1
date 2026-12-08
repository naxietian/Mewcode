# 启动 mewcode Remote，并把后台输出同时打到当前窗口和日志文件。
# 用法： pwsh -File scripts\run-remote.ps1            （默认 :18888）
#        pwsh -File scripts\run-remote.ps1 -Addr :18900
# Ctrl+C 停止服务。

param(
    [string]$Addr = ':18888',
    [string]$Jar = 'build/libs/mewcode.jar'
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

if (-not (Test-Path $Jar)) {
    Write-Host "找不到 $Jar，先打包： .\gradlew.bat shadowJar" -ForegroundColor Red
    exit 1
}

$logDir = Join-Path $root 'logs'
New-Item -ItemType Directory -Force $logDir | Out-Null
$log = Join-Path $logDir ("remote-" + (Get-Date -Format 'yyyyMMdd-HHmmss') + ".log")

Write-Host ""
Write-Host "日志文件： $log" -ForegroundColor Cyan
Write-Host "启动后把下面这行（含 ?token=）复制到浏览器：" -ForegroundColor Cyan
Write-Host ""
Write-Host "停止服务： 在本窗口按 Ctrl+C" -ForegroundColor DarkGray
Write-Host ""

# 2>&1 把 stderr（异常栈、Javalin 警告）也接进来；Tee 同时写屏和写文件
& java -jar $Jar "--remote=$Addr" 2>&1 | Tee-Object -FilePath $log