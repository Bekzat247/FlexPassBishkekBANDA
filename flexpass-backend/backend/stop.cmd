@echo off
rem FlexPass: stop tunnel, backend and PostgreSQL
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0stop.ps1" %*
pause
