@echo off
title Daybrief update
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0update.ps1"
pause
