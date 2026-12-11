@echo off
setlocal
py -3 -c "from http.server import ThreadingHTTPServer" >nul 2>&1
if not errorlevel 1 (
    py -3 "%~dp0serve.py"
    exit /b
)
python -c "from http.server import ThreadingHTTPServer" >nul 2>&1
if not errorlevel 1 (
    python "%~dp0serve.py"
    exit /b
)
echo Python 3.7 or newer is needed to start the viewer.
pause
