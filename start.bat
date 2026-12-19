@echo off
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  rem Node was installed after this session started, so PATH may be stale. Try the default install dir.
  if exist "%ProgramFiles%\nodejs\node.exe" set "PATH=%ProgramFiles%\nodejs;%PATH%"
)
where node >nul 2>nul
if errorlevel 1 (
  echo [musicbox] Node.js not found. Install the LTS version from https://nodejs.org/
  pause
  exit /b 1
)

if not exist node_modules (
  echo [musicbox] First run, installing dependencies...
  call npm install --fetch-retries=10 --fetch-retry-mintimeout=3000 --fetch-retry-maxtimeout=60000 --no-audit --no-fund
  if errorlevel 1 (
    echo [musicbox] Dependency install failed. Check your network and try again.
    pause
    exit /b 1
  )
)

netstat -ano | findstr /R /C:":5173 .*LISTENING" >nul
if not errorlevel 1 (
  echo [musicbox] Server already running, opening the page...
  start "" http://127.0.0.1:5173
  exit /b 0
)

echo [musicbox] Starting server in the background...
powershell -NoProfile -Command "Start-Process -WindowStyle Hidden -FilePath cmd.exe -ArgumentList '/c','npm run dev' -WorkingDirectory '%~dp0'"

rem Wait (up to ~60s) until the port is listening, then open the browser and close this window.
set /a TRIES=0
:wait
set /a TRIES+=1
netstat -ano | findstr /R /C:":5173 .*LISTENING" >nul
if not errorlevel 1 goto ready
if %TRIES% GEQ 60 goto failed
ping -n 2 127.0.0.1 >nul
goto wait

:ready
start "" http://127.0.0.1:5173
exit /b 0

:failed
echo [musicbox] Server did not start in time. Run "npm run dev" manually to see the error.
pause
exit /b 1
