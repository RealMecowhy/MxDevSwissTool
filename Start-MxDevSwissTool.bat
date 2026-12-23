@echo off
setlocal
cd /d "%~dp0"
color 0B
echo ==============================================================
echo             MxDev Swiss Tool Launcher
echo ==============================================================
echo.

rem A portable copy in runtime\ takes priority, then Node.js from PATH.
rem It is tried out first: a download that was cut off leaves a file that never
rem starts. PowerShell does it because cmd would stop at a Windows message box.
set "NODE_EXE=%~dp0runtime\node.exe"
if not exist "%NODE_EXE%" goto :no_portable
powershell -NoProfile -Command "try { & '.\runtime\node.exe' -v | Out-Null } catch { exit 3 }"
if not %errorlevel%==3 goto :node_found
echo [!] runtime\node.exe is damaged (a download that was cut off?) and is not used.
echo.
:no_portable
set "NODE_EXE=node"
where node >nul 2>&1
if %errorlevel%==0 goto :node_found

echo [!] Node.js was not found on this computer.
echo     MxDev Swiss Tool needs Node.js to run its local bridge server.
echo.
echo     It can be downloaded now as a single portable file (about 90 MB)
echo     into the "runtime" folder next to this launcher.
echo     No installation and no admin rights are required.
echo.
choice /c YN /m "Download portable Node.js now"
if errorlevel 2 goto :manual_help

echo.
echo Downloading portable Node.js (this can take a few minutes)...
if not exist "%~dp0runtime" mkdir "%~dp0runtime"
rem The download gets its final name only when it is complete and its checksum
rem matches the one nodejs.org publishes.
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; [Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; $url='https://nodejs.org/dist/latest-v24.x/'; $part='runtime\node.exe.part'; Invoke-WebRequest -UseBasicParsing -Uri ($url + 'win-x64/node.exe') -OutFile $part; $sums=(Invoke-WebRequest -UseBasicParsing -Uri ($url + 'SHASUMS256.txt')).Content; $hash=(Get-FileHash $part -Algorithm SHA256).Hash; if ($sums -notmatch ($hash + '\s+win-x64/node\.exe')) { throw 'The checksum does not match.' }; Move-Item -Force $part 'runtime\node.exe'"
if errorlevel 1 goto :download_failed
set "NODE_EXE=%~dp0runtime\node.exe"
goto :node_found

:download_failed
echo.
echo [!] The download failed (a corporate proxy or firewall may be blocking it).
:manual_help
echo.
echo     To run the tool, do ONE of the following:
echo       1. Install Node.js LTS from https://nodejs.org (needs admin rights), or
echo       2. Download the portable "node.exe" manually:
echo            https://nodejs.org/dist/latest-v24.x/win-x64/node.exe
echo          and save it into a folder named "runtime" next to this launcher:
echo            %~dp0runtime\node.exe
echo     Then start this launcher again.
echo.
pause
exit /b 1

:node_found
echo Closing old Agent processes...
rem Only a process that LISTENS on port 9999 exactly (":9999 ", so not 19999 or a
rem PID containing 9999), and only if it is node.exe - an earlier bridge. Anything
rem else on the port is somebody else's program and is left alone.
for /f "tokens=5" %%a in ('netstat -aon ^| find ":9999 " ^| find "LISTENING"') do (
  for /f "tokens=1 delims=," %%n in ('tasklist /fi "PID eq %%a" /fo csv /nh') do (
    if /i "%%~n"=="node.exe" (
      taskkill /f /pid %%a >nul 2>&1
    ) else (
      echo [!] Port 9999 is used by %%~n ^(PID %%a^), not by an earlier bridge - leaving it alone.
      echo     Close that program, then start this launcher again.
    )
  )
)
echo.
echo Starting Mendix Observability Bridge...
rem /c (not /k) so the window closes itself when the bridge stops - for example
rem when the built-in updater restarts it. "|| pause" keeps the window open if
rem the bridge crashes, so the error stays readable.
start "Mendix Observability Agent" cmd /c ""%NODE_EXE%" server\mendix-observability-bridge.js || pause"
echo.
echo Opening MxDev Swiss Tool interface in default browser...
start http://localhost:9999/
echo.
echo Done! You can close this launcher window now.
echo [!] REMEMBER: Do not close the second black window "Mendix Observability Agent" while using the tool!
echo.
timeout /t 5 >nul
