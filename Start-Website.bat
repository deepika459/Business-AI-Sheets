@echo off
title Business Insight AI
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  Node.js is needed first. Install it from https://nodejs.org then try again.
  pause
  exit /b 1
)
if not exist node_modules (
  echo  Setting up for the first time. This takes a minute...
  call npm install --no-fund --no-audit
  if errorlevel 1 (
    echo  Setup did not finish. Check your internet and try again.
    pause
    exit /b 1
  )
)
start "" /min cmd /c "ping -n 3 127.0.0.1 >nul & start http://localhost:3000"
node server.js
pause
