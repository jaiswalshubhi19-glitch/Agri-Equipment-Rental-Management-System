@echo off
setlocal
title Dharti Agri Rentals
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [Error] Node.js is not installed or not in PATH.
  echo Please install Node.js LTS from https://nodejs.org/ and try again.
  pause
  exit /b 1
)

if not exist "node_modules\tsx\dist\cli.mjs" (
  echo Installing dependencies for first run...
  call npm install
  if errorlevel 1 (
    echo [Error] npm install failed.
    pause
    exit /b 1
  )
)

node -e "fetch('http://localhost:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" >nul 2>nul
if not errorlevel 1 (
  echo Dharti Agri Rentals is already running!
  echo Laptop URL: http://localhost:3000
  node -e "const os=require('os');for(const i of Object.values(os.networkInterfaces())){for(const a of i||[]){if(a.family==='IPv4'&&!a.internal)console.log('Mobile / LAN URL: http://'+a.address+':3000')}}"
  start "" "http://localhost:3000"
  timeout /t 4 >nul
  exit /b 0
)

echo Starting Dharti Agri Rentals server...
echo Keep this window open while using the app on laptop or mobile.
echo Press Ctrl+C or close this window to stop the server.
echo.

start "" /b node -e "const cp=require('child_process');let n=0;const t=setInterval(()=>{n++;fetch('http://localhost:3000/api/health').then(r=>{if(r.ok){clearInterval(t);cp.spawn('cmd',['/c','start','','http://localhost:3000'],{detached:true,stdio:'ignore'}).unref();}}).catch(()=>{});if(n>40)clearInterval(t);},500);"

node "node_modules\tsx\dist\cli.mjs" server.ts
if errorlevel 1 (
  echo.
  echo [Error] Server exited unexpectedly.
  pause
)
