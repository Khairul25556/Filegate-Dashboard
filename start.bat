@echo off
cd /d "%~dp0"
title Southeast Bank PLC - Card Division Dashboard
:loop
node server.js
echo.
echo Server stopped. Restarting in 5 seconds (Ctrl+C to quit)...
timeout /t 5 /nobreak >nul
goto loop
