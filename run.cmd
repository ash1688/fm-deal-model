@echo off
rem FM Deal Maker - double-click to run on Windows.
rem Installs dependencies on first run, rebuilds when the source has changed, then starts the app
rem and opens it in your browser.
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Get the LTS version from https://nodejs.org and run this again.
  pause
  exit /b 1
)

if not exist node_modules (
  echo Installing... this only happens the first time.
  call npm install --no-audit --no-fund || goto :fail
)

node scripts/needs-build.cjs
if errorlevel 1 (
  echo Building... this happens the first time, and again after an update.
  call npm run build || goto :fail
)

if "%PORT%"=="" set PORT=3000
echo.
echo FM Deal Maker is starting on http://localhost:%PORT%
echo Keep this window open while you use it. Close it to stop.
echo.
start "" "http://localhost:%PORT%"
call npx next start -p %PORT%
goto :eof

:fail
echo.
echo Something went wrong. Scroll up for the error.
pause
exit /b 1
