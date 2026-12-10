@echo off
chcp 65001 >nul
cd /d "%~dp0"
set "ELECTRON_RUN_AS_NODE="
set "ELECTRON_NO_ATTACH_CONSOLE="
echo Starting mewcode desktop (dev)...
call npm run dev
echo.
echo Exited. If no window appeared, check %LOCALAPPDATA%\mewcode-desktop\logs
pause