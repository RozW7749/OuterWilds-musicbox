@echo off
chcp 65001 >nul
cd /d "%~dp0"
set "SRC=%~1"
if "%SRC%"=="" set /p SRC=Drag a music folder here, or paste its path, then press Enter: 
set "SRC=%SRC:"=%"
node tools\import-music.mjs "%SRC%"
echo.
pause
