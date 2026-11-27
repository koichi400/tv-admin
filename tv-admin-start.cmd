@echo off
rem Start tv-admin next to this script.
cd /d %~dp0
node server.js >> tv-admin-svc.log 2>&1
