@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 goto missing
where npm >nul 2>nul
if errorlevel 1 goto missing
if not exist node_modules call npm ci
if errorlevel 1 goto failed
if not exist dist\index.html call npm run build
if errorlevel 1 goto failed
node serve.mjs --open
goto done
:missing
echo Install Node.js 24 LTS, then run this file again.
goto done
:failed
echo The game could not install or build. Read the error above and README.md.
:done
pause
