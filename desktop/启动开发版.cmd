@echo off
chcp 65001 >nul
cd /d "%~dp0"
rem 清掉会让 Electron 退化成纯 Node 的环境变量（从某些宿主继承时会这样）
set "ELECTRON_RUN_AS_NODE="
set "ELECTRON_NO_ATTACH_CONSOLE="
echo 正在编译并启动 mewcode 桌面版...
call npm run dev
echo.
echo 进程已退出（如果没看到窗口，把上面的输出和 %%LOCALAPPDATA%%\mewcode-desktop\logs 里的内容发出来）
pause