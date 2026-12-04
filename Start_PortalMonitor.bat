@echo off
cd /d D:\PortalMonitor
start "" "http://127.0.0.1:8780"
"C:\Program Files\nodejs\node.exe" server.js
