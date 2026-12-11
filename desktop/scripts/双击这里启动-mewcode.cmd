@echo off
rem Launch mewcode. Normal start keeps Chromium sandbox; on sandbox-init crash
rem (0x80000003 / 0xC0000005) retry once with --no-sandbox.
cd /d "%~dp0"
if /i "%MEWCODE_FORCE_SANDBOX_FAIL%"=="1" goto fallback
start "" /wait "%~dp0mewcode.exe"
set "CODE=%ERRORLEVEL%"
if "%CODE%"=="0" exit /b 0
if "%CODE%"=="-2147483645" goto fallback
if "%CODE%"=="2147483651" goto fallback
if "%CODE%"=="-1073741819" goto fallback
if "%CODE%"=="3221225477" goto fallback
rem User close / real failure: report as-is, do not relaunch.
exit /b %CODE%
:fallback
start "" "%~dp0mewcode.exe" --no-sandbox
exit /b 0
