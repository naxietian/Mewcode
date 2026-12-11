@echo off
rem Chromium sandbox fails on this machine (0x80000003) before JS runs,
rem so --no-sandbox is required. Double-clicking mewcode.exe directly
rem crashes; launch through this script instead.
rem Keep this file ASCII-only: cmd.exe reads .cmd in the OEM codepage,
rem and UTF-8 Chinese comments can corrupt parsing.
cd /d "%~dp0"
if not exist "%~dp0mewcode.exe" (
  echo mewcode.exe not found next to this script.
  pause
  exit /b 1
)
start "" "%~dp0mewcode.exe" --no-sandbox