; maimai B50 Video Studio — Single-File Cached Self-Extracting Launcher
; - Zero UAC (`RequestExecutionLevel user`), zero wizard clicks (`SilentInstall silent`)
; - Solid LZMA compression of the full slim portable bundle
; - Extracts once to %TEMP%\maimai-b50-studio-runtime\<BUILD_ID>\ and writes `.ready`
; - Subsequent launches detect `.ready` and launch instantly (<0.5s, zero re-extraction!)
; - Automatically sweeps older sibling <OLD_BUILD_ID> folders on upgrade
; - Passes B50_DEFAULT_OUT_DIR=$EXEDIR\maimai-b50-output so rendered MP4s save right next to this .exe
; - Non-blocking `Exec` so this launcher exits immediately without staying resident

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
VIAddVersionKey "LegalCopyright" "Copyright (c) bakapiano"

Section "RunStandalone"
  StrCpy $INSTDIR "$TEMP\maimai-b50-studio-runtime\${BUILD_ID}"

  ; Always save rendered videos next to this single .exe (NEVER inside %TEMP%!)
  System::Call 'kernel32::SetEnvironmentVariableW(w "B50_DEFAULT_OUT_DIR", w "$EXEDIR\maimai-b50-output") i .r2'

  ; Fast path: if this exact BUILD_ID is already extracted & ready, skip extraction completely!
  ${IfNot} ${FileExists} "$INSTDIR\.ready"
    Banner::show /NOUNLOAD /set 76 "maimai B50 Video Studio" "首次启动正在解压离线渲染引擎，后续启动将秒开..."

    ; Non-fatal sweep of older cached versions under %TEMP%\maimai-b50-studio-runtime\*
    FindFirst $0 $1 "$TEMP\maimai-b50-studio-runtime\*"
    ${DoWhile} $1 != ""
      ${If} $1 != "."
      ${AndIf} $1 != ".."
      ${AndIf} $1 != "${BUILD_ID}"
        RMDir /r "$TEMP\maimai-b50-studio-runtime\$1"
      ${EndIf}
      FindNext $0 $1
    ${Loop}
    FindClose $0

    ; Best-effort sweep of legacy ephemeral %TEMP%\maimai-b50-studio-* folders
    FindFirst $0 $1 "$TEMP\maimai-b50-studio-*"
    ${DoWhile} $1 != ""
      ${If} $1 != "maimai-b50-studio-runtime"
        RMDir /r "$TEMP\$1"
      ${EndIf}
      FindNext $0 $1
    ${Loop}
    FindClose $0

    ; Extract full self-contained portable runtime
    SetOutPath "$INSTDIR"
    File /r "${STAGE_DIR}\*.*"

    ; Atomically mark extraction complete only after all files are written
    FileOpen $4 "$INSTDIR\.ready" w
    FileWrite $4 "${BUILD_ID}"
    FileClose $4

    Banner::destroy
  ${EndIf}

  ; Launch app immediately and let this wrapper exit without staying resident
  SetOutPath "$INSTDIR"
  Exec '"$INSTDIR\maimai-b50-video-studio.exe"'
SectionEnd
