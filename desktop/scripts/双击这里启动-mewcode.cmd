@echo off
rem 本机 Chromium 沙箱起不来（0x80000003，崩溃发生在 JS 之前，代码里补参数来不及）。
rem 直接双击 mewcode.exe 会闪退；从这个脚本启动即可带上所需参数。
start "" "%~dp0mewcode.exe" --no-sandbox