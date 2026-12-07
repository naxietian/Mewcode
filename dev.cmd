@echo off
rem MewCode 开发脚本的 cmd 包装：优先用 PowerShell 7，回退到 Windows PowerShell。
rem 用法与 dev.ps1 完全一致，例如：dev.cmd  /  dev.cmd -Test  /  dev.cmd -p "hello"
setlocal
set "SCRIPT=%~dp0dev.ps1"
where pwsh >nul 2>nul
if %errorlevel%==0 (
    pwsh -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%SCRIPT%" %*
) else (
    powershell -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%SCRIPT%" %*
)
exit /b %errorlevel%