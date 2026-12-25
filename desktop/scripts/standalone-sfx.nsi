; maimai B50 Video Studio — Single-File Ephemeral Self-Extracting Launcher (Strategy B)
; - Zero UAC (`RequestExecutionLevel user`), zero wizard clicks (`SilentInstall silent`)
; - Solid LZMA compression of the full portable bundle
; - Extracts to %TEMP%\maimai-b50-studio-<pid>-<tick>\, sets B50_DEFAULT_OUT_DIR=$EXEDIR\maimai-b50-output
; - Runs maimai-b50-video-studio.exe synchronously (ExecWait)
; - 100% removes %TEMP%\maimai-b50-studio-<pid>-<tick>\ on exit with retry loop (zero residue)

Unicode true
Name "maimai B50 Video Studio"
OutFile "${OUT_EXE}"
Icon "${ICON_PATH}"
RequestExecutionLevel user
SilentInstall silent
AutoCloseWindow true
ShowInstDetails nevershow
CRCCheck off

SetCompressor /SOLID lzma
SetCompressorDictSize 32

!include "LogicLib.nsh"

VIProductVersion "1.0.0.0"
VIAddVersionKey "ProductName" "maimai B50 Video Studio"
VIAddVersionKey "FileDescription" "maimai B50 Video Studio — Standalone Portable Edition"
VIAddVersionKey "FileVersion" "1.0.0.0"
VIAddVersionKey "ProductVersion" "1.0.0.0"
VIAddVersionKey "CompanyName" "bakapiano"

Section "RunStandalone"
  ; 1. Best-effort sweep of stale %TEMP%\maimai-b50-studio-* dirs from prior crashed runs
  ;    (Active instances keep their files locked, so RMDir /r naturally skips them)
  FindFirst $0 $1 "$TEMP\maimai-b50-studio-*"
  ${DoWhile} $1 != ""
    RMDir /r "$TEMP\$1"
    FindNext $0 $1
  ${Loop}
  FindClose $0

  ; 2. Compute unique ephemeral unpack directory in %TEMP%
  System::Call 'kernel32::GetCurrentProcessId() i .r0'
  System::Call 'kernel32::GetTickCount() i .r1'
  StrCpy $INSTDIR "$TEMP\maimai-b50-studio-$0-$1"

  ; 3. Show brief auto-closing banner while decompressing (zero clicks needed)
  Banner::show /NOUNLOAD /set 76 "maimai B50 Video Studio" "正在准备本机离线渲染环境，请稍候..."

  ; 4. Extract entire self-contained portable bundle
  SetOutPath "$INSTDIR"
  File /r "${STAGE_DIR}\*.*"

  ; 5. Point default output directory right next to this single .exe (NEVER inside %TEMP%!)
  System::Call 'kernel32::SetEnvironmentVariableW(w "B50_DEFAULT_OUT_DIR", w "$EXEDIR\maimai-b50-output") i .r2'

  ; 6. Close decompression banner and run the Tauri desktop app until user closes it
  Banner::destroy
  ExecWait '"$INSTDIR\maimai-b50-video-studio.exe"'

  ; 7. Release CWD handle and wipe ephemeral %TEMP% directory completely (retry loop for late file handles)
  SetOutPath "$TEMP"
  StrCpy $3 0
  ${DoWhile} $3 < 15
    RMDir /r "$INSTDIR"
    ${IfNot} ${FileExists} "$INSTDIR\*.*"
      RMDir "$INSTDIR"
    ${EndIf}
    ${IfNot} ${FileExists} "$INSTDIR"
      ${ExitDo}
    ${EndIf}
    Sleep 300
    IntOp $3 $3 + 1
  ${Loop}
SectionEnd
