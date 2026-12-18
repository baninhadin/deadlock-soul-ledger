@echo off
rem Soul Ledger control: ledger start | stop | restart | status | logs | admin | install | uninstall
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0ledger.ps1" %*
