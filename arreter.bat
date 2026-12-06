@echo off
rem A.E.G.I.S. : arrête l'API et l'interface ouvertes par lancer.bat (fenêtres « A.E.G.I.S. - API » et « - Interface »).
chcp 65001 >nul
taskkill /FI "WINDOWTITLE eq A.E.G.I.S. - API*" /T /F >nul 2>&1 && echo API arretee. || echo API : aucune fenetre lancee par lancer.bat.
taskkill /FI "WINDOWTITLE eq A.E.G.I.S. - Interface*" /T /F >nul 2>&1 && echo Interface arretee. || echo Interface : aucune fenetre lancee par lancer.bat.
timeout /t 3 >nul
