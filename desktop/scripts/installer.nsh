; 本机 Chromium 沙箱起不来（error_code=18 → 0x80000003 退出），打包版必须在命令行带 --no-sandbox。
; 双击 exe 时没有参数，所以快捷键里把参数带上；安装向导保持原样。
!macro customInstall
  CreateShortCut "$DESKTOP\mewcode.lnk" "$INSTDIR\mewcode.exe" "--no-sandbox"
  CreateDirectory "$SMPROGRAMS\mewcode"
  CreateShortCut "$SMPROGRAMS\mewcode\mewcode.lnk" "$INSTDIR\mewcode.exe" "--no-sandbox"
!macroend

!macro customUnInstall
  Delete "$DESKTOP\mewcode.lnk"
  Delete "$SMPROGRAMS\mewcode\mewcode.lnk"
  RMDir "$SMPROGRAMS\mewcode"
!macroend