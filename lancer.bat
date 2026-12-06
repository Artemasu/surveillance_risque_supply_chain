@echo off
rem ---------------------------------------------------------------------------------------------
rem  A.E.G.I.S. : lancement en un double-clic (Windows).
rem    1. API FastAPI      -> http://localhost:8000  (fenêtre « A.E.G.I.S. - API », réduite)
rem    2. Interface (Vite) -> http://localhost:5173  (fenêtre « A.E.G.I.S. - Interface », réduite)
rem    3. Ouverture du navigateur quand l'interface répond.
rem  Un service déjà lancé n'est pas relancé. Pour tout arrêter : arreter.bat
rem  Python : environnement conda « supplychain » s'il existe, sinon le python du PATH.
rem ---------------------------------------------------------------------------------------------
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title A.E.G.I.S. - lancement

rem --- Python de l'environnement « supplychain »
set "PY="
for %%P in ("%USERPROFILE%\anaconda3\envs\supplychain\python.exe" "%USERPROFILE%\miniconda3\envs\supplychain\python.exe" "%ProgramData%\anaconda3\envs\supplychain\python.exe" "%ProgramData%\miniconda3\envs\supplychain\python.exe") do (
  if not defined PY if exist "%%~P" set "PY=%%~P"
)
if not defined PY (
  where python >nul 2>&1 && set "PY=python"
)
if not defined PY (
  echo Python introuvable : creez l'environnement conda « supplychain » ^(voir README^).
  pause
  exit /b 1
)

where npm >nul 2>&1 || (
  echo Node.js ^(npm^) introuvable : installez-le depuis https://nodejs.org puis relancez.
  pause
  exit /b 1
)

rem --- Dépendances de l'interface (premier lancement seulement)
if not exist "frontend\node_modules" (
  echo Installation des dependances de l'interface, une seule fois...
  call npm --prefix frontend install
)

rem --- API
netstat -ano | findstr "LISTENING" | findstr ":8000 " >nul
if errorlevel 1 (
  echo Demarrage de l'API...
  start "A.E.G.I.S. - API" /min cmd /k ""%PY%" -m uvicorn src.api.main:app --port 8000 --reload"
) else (
  echo API deja lancee sur le port 8000.
)

rem --- Interface
netstat -ano | findstr "LISTENING" | findstr ":5173 " >nul
if errorlevel 1 (
  echo Demarrage de l'interface...
  start "A.E.G.I.S. - Interface" /min cmd /k "npm --prefix frontend run dev"
) else (
  echo Interface deja lancee sur le port 5173.
)

rem --- Attente de l'interface (90 s au plus), puis ouverture du navigateur
echo Attente de l'interface...
set /a ESSAIS=0
:attente
curl -s -o nul http://localhost:5173 && goto pret
set /a ESSAIS+=1
if %ESSAIS% geq 90 goto pret
timeout /t 1 /nobreak >nul
goto attente

:pret
if not "%AEGIS_SANS_NAVIGATEUR%"=="1" start "" http://localhost:5173
echo.
echo A.E.G.I.S. est lance : http://localhost:5173  (API : http://localhost:8000/docs)
echo Les deux services tournent dans des fenetres reduites. Pour les arreter : arreter.bat
timeout /t 5 >nul
endlocal
