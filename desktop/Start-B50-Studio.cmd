@echo off
setlocal
title maimai B50 Video Studio (Desktop)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0launch-windows.ps1" %*
endlocal
