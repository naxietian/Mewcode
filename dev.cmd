@echo off
rem Wrapper for dev.ps1: prefer PowerShell 7, fall back to Windows PowerShell.
rem Usage is identical to dev.ps1, e.g. dev.cmd / dev.cmd -Test / dev.cmd -p "hello".
rem Keep this file ASCII-only: cmd.exe reads .cmd in the OEM codepage.
setlocal
set "SCRIPT=%~dp0dev.ps1"
where pwsh >nul 2>nul
if %errorlevel%==0 (
    pwsh -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%SCRIPT%" %*
) else (
    powershell -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%SCRIPT%" %*
)
exit /b %errorlevel%