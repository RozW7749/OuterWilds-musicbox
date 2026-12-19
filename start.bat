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

echo [musicbox] Starting dev server at http://127.0.0.1:5173 ^(close this window to stop^)
call npm run dev
pause
