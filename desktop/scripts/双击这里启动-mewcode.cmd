@echo off
rem Launch mewcode. Keep Chromium sandbox; retry once with --no-sandbox on
rem sandbox-init crash (0x80000003 / 0xC0000005).
rem Clear ELECTRON_RUN_AS_NODE / ELECTRON_NO_ATTACH_CONSOLE: terminals spawned
rem from VS Code or other Electron apps export them, which would make
rem mewcode.exe run as plain node (no window, exit code 0). The packaged exe
rem also has the RunAsNode fuse disabled; this is a second layer for older
rem builds and for the dev tree.
set "ELECTRON_RUN_AS_NODE="
set "ELECTRON_NO_ATTACH_CONSOLE="
cd /d "%~dp0"
rem Checkout layout (win-unpacked lives under desktop\release): keep config and
rem workspace outside appOutDir, because electron-builder wipes it on every
rem rebuild and the setup wizard would otherwise come back each time.
if not defined MEWCODE_HOME if exist "%~dp0..\..\..\.cache" set "MEWCODE_HOME=%~dp0..\..\..\.cache\mewcode-home"
if defined MEWCODE_HOME if not exist "%MEWCODE_HOME%" mkdir "%MEWCODE_HOME%"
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
