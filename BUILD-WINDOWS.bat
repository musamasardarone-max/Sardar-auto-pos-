@echo off
setlocal
cd /d "%~dp0"
title Sardar Autos Pro Suite - Windows Installer Builder

echo ======================================================
echo  Sardar Autos ^& Oil Store Pro Suite - Windows Build
echo ======================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo ERROR: Node.js is not installed.
  echo Install Node.js 22 LTS from https://nodejs.org/ and run this file again.
  pause
  exit /b 1
)

where npm >nul 2>nul
if errorlevel 1 (
  echo ERROR: npm is not available. Reinstall Node.js 22 LTS.
  pause
  exit /b 1
)

for /f "tokens=1" %%v in ('node -p "process.versions.node.split('.')[0]"') do set NODE_MAJOR=%%v
if not "%NODE_MAJOR%"=="22" (
  echo WARNING: This project is configured for Node.js 22 LTS. Detected major version %NODE_MAJOR%.
  echo Continue only if you understand native Electron module compatibility.
  choice /C YN /M "Continue"
  if errorlevel 2 exit /b 1
)

echo [1/4] Installing dependencies...
call npm install --no-audit
if errorlevel 1 goto failed

echo.
echo [2/4] Running source and database tests...
call npm test
if errorlevel 1 goto failed

echo.
echo [3/4] Building 64-bit Windows NSIS installer...
call npm run build -- --publish never
if errorlevel 1 goto failed

echo.
echo [4/4] Build complete.
echo Installer files are in: %CD%\dist\
start "" "%CD%\dist"
echo.
echo IMPORTANT: Install on a test PC first. Restore a COPY of your shop backup and verify invoices,
echo stock, service history, printer, WhatsApp, and reports before using it in the live shop.
pause
exit /b 0

:failed
echo.
echo BUILD FAILED. Read the error above, fix the issue, and run BUILD-WINDOWS.bat again.
pause
exit /b 1
