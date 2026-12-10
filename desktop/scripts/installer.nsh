; 本机 Chromium 沙箱起不来（error_code=18 → 0x80000003 退出），打包版必须在命令行带 --no-sandbox。
; 双击 exe 时没有参数，所以快捷键里把参数带上；安装向导保持原样。
;
; 安装过程明细页：electron-builder 默认 ShowInstDetails nevershow，这里在全局作用域打开，
; 让向导的"安装"页显示文件解压/路径信息（用户反馈想要看到安装了什么）。


!macro customHeader
  ShowInstDetails show
!macroend

; 解压阶段的明细打印需要在 .onInit（函数内）设置，customHeader 是全局作用域会报错
!macro preInit
  SetDetailsPrint both
!macroend

!macro customInstall
  SetDetailsPrint both
  DetailPrint "安装目录: $INSTDIR"
  DetailPrint "写入运行时与 jar..."
  DetailPrint "创建快捷方式..."
  CreateShortCut "$DESKTOP\mewcode.lnk" "$INSTDIR\mewcode.exe" "--no-sandbox" "$INSTDIR\resources\icon.ico" 0
  CreateDirectory "$SMPROGRAMS\mewcode"
  CreateShortCut "$SMPROGRAMS\mewcode\mewcode.lnk" "$INSTDIR\mewcode.exe" "--no-sandbox" "$INSTDIR\resources\icon.ico" 0
  DetailPrint "完成: $INSTDIR"
!macroend

!macro customUnInstall
  Delete "$DESKTOP\mewcode.lnk"
  Delete "$SMPROGRAMS\mewcode\mewcode.lnk"
  RMDir "$SMPROGRAMS\mewcode"
!macroend
