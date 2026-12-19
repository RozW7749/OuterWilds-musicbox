@echo off
rem Stop the musicbox dev server started by start.bat
set FOUND=0
for /f "tokens=5" %%P in ('netstat -ano ^| findstr /R /C:":5173 .*LISTENING"') do (
  taskkill /F /T /PID %%P >nul 2>nul
  set FOUND=1
)
if "%FOUND%"=="1" (echo [musicbox] Server stopped.) else (echo [musicbox] No server running.)
ping -n 3 127.0.0.1 >nul
