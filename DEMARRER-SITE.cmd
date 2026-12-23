@echo off
rem Lance HelPConfig sur ce PC seulement (127.0.0.1 = pas d'acces depuis le reseau ni Internet).
rem Pour arreter : fermer cette fenetre, ou Ctrl+C.
title HelPConfig - serveur prive
cd /d "%~dp0"
set "BUN=%LOCALAPPDATA%\Programs\@codebufffreebuff-desktop\resources\bun\bun.exe"
if exist "%USERPROFILE%\.bun\bin\bun.exe" set "BUN=%USERPROFILE%\.bun\bin\bun.exe"
if not exist "%BUN%" set "BUN=bun"
set "OUVRIR=--open"
if "%~1"=="sans-navigateur" set "OUVRIR="
echo Site : http://127.0.0.1:5173
echo Laissez cette fenetre ouverte. Fermez-la pour arreter le site.
"%BUN%" node_modules\vite\bin\vite.js --host 127.0.0.1 --port 5173 --strictPort %OUVRIR%
if not "%~1"=="sans-navigateur" pause
