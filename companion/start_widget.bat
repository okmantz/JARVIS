@echo off
cd /d "%~dp0"
rem Starts the floating orb without a console window.
start "" pyw -3 jarvis_widget.py %*
