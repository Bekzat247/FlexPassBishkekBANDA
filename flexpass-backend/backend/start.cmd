set PYTHONUTF8=1
@echo off
rem FlexPass: start PostgreSQL, backend and Cloudflare Tunnel. See BACKEND.md
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1" %*
pause
