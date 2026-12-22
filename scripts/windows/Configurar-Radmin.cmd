@echo off
setlocal DisableDelayedExpansion
chcp 65001 >nul
title Hostel Atatau - Configurar Radmin VPN
if not exist "%~dp0runtime\node.exe" goto incomplete
if not exist "%~dp0backend\src\configure-radmin.js" goto incomplete
"%~dp0runtime\node.exe" "%~dp0backend\src\configure-radmin.js"
set "result=%errorlevel%"
pause
exit /b %result%

:incomplete
echo Extrae todo el ZIP y abre Configurar-Radmin.cmd junto a Atatau.exe.
pause
exit /b 1
