@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 goto missing
where npm >nul 2>nul
if errorlevel 1 goto missing
if not exist node_modules call npm ci
if errorlevel 1 goto failed
echo Opening Flood Guard. Keep this window open while playing.
echo The game is at http://localhost:3000/#multiplayer
echo For two computers, follow MULTIPLAYER_SETUP.md before connecting.
call npm run dev:coop:open
goto done
:missing
echo Install Node.js 24 LTS, then run this file again.
goto done
:failed
echo Dependencies could not install. Check the error above and README.md.
:done
pause
