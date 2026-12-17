@echo off
cd /d "%~dp0"
if not exist .venv py -3 -m venv .venv
.venv\Scripts\python -m pip install -q -r requirements.txt
.venv\Scripts\python -m playwright install chromium
.venv\Scripts\python jarvis_companion.py %*
pause
