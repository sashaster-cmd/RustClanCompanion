@echo off
rem Rust Clan Companion: install / start on Windows 11.
rem Double-click this file. It runs scripts\install.ps1 with the right policy.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\install.ps1" %*
echo.
pause
