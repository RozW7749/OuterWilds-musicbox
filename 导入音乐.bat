@echo off
chcp 65001 >nul
cd /d "%~dp0"
set "SRC=%~1"
if "%SRC%"=="" set /p SRC=把音乐文件夹拖到这里（或粘贴路径）后回车： 
set "SRC=%SRC:"=%"
node tools\import-music.mjs "%SRC%"
echo.
pause
