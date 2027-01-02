@echo off
cd /d "%~dp0"
call npm.cmd run dist
echo.
echo Finished. If there are no errors above, the new app is in the dist folder.
pause
