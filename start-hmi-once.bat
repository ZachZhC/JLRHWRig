@echo off
rem ============================================================
rem  One-click HMI launcher (double-click)
rem  1) Starts BMCLI Web on 127.0.0.1:8080 if not running
rem  2) Starts the HMI preview server on 4173 if not running
rem  3) Waits until both respond, then opens a new Chrome window
rem  Keep the minimized "BMCLI Web" / "HMI server" windows open.
rem ============================================================
setlocal
set "ROOT=c:\JLR\70 AI\JLRHWRig"
set "BMCLI=%LOCALAPPDATA%\Programs\BMCLI\bin\bmcli.exe"
set "URL=http://localhost:4173/"

cd /d "%ROOT%"
if errorlevel 1 (
  echo [ERROR] Project folder not found: %ROOT%
  pause
  exit /b 1
)

rem use bundled Node.js when npm is not on PATH
where npm >nul 2>nul || set "PATH=%PATH%;%USERPROFILE%\.local\lib\nodejs"

rem ---- 1. BMCLI Web (127.0.0.1:8080) ----
powershell -NoProfile -Command "try { $h = Invoke-RestMethod 'http://127.0.0.1:8080/api/v1/health' -TimeoutSec 2; if ($h.web -eq 'running') { exit 0 } } catch {}; exit 1"
if not errorlevel 1 goto bmcli_ok
if not exist "%BMCLI%" (
  echo [ERROR] BMCLI not found: %BMCLI%
  pause
  exit /b 1
)
echo Starting BMCLI Web ...
start "BMCLI Web" /min "%BMCLI%" web start --project="%ROOT%"
goto bmcli_done
:bmcli_ok
echo BMCLI Web is already running.
:bmcli_done

rem ---- 2. HMI preview server (4173) ----
powershell -NoProfile -Command "try { $r = Invoke-WebRequest 'http://localhost:4173/' -UseBasicParsing -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } } catch {}; exit 1"
if not errorlevel 1 goto hmi_ok
if not exist "%ROOT%\dist\index.html" (
  echo [ERROR] dist\index.html is missing, run "npm run build" in %ROOT% first.
  pause
  exit /b 1
)
echo Starting HMI server ...
start "HMI server" /min cmd /c "npm run preview -- --strictPort --host localhost"
goto hmi_done
:hmi_ok
echo HMI server is already running.
:hmi_done

rem ---- 3. wait until both services respond (max 30 s) ----
echo Waiting for services ...
powershell -NoProfile -Command "$deadline = (Get-Date).AddSeconds(30); while ((Get-Date) -lt $deadline) { try { $h = Invoke-RestMethod 'http://127.0.0.1:8080/api/v1/health' -TimeoutSec 2; $r = Invoke-WebRequest 'http://localhost:4173/' -UseBasicParsing -TimeoutSec 2; if ($h.web -eq 'running' -and $r.StatusCode -eq 200) { exit 0 } } catch {}; Start-Sleep -Milliseconds 500 }; exit 1"
if errorlevel 1 echo [WARN] Services did not respond in 30 s, opening HMI anyway ...

rem ---- 4. open Chrome ----
set "CHROME="
if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" set "CHROME=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not defined CHROME if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" set "CHROME=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
if not defined CHROME if exist "%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe" set "CHROME=%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"
if defined CHROME (
  start "" "%CHROME%" --new-window "%URL%"
) else (
  echo Chrome not found, opening default browser ...
  start "" "%URL%"
)

echo.
echo HMI is running at %URL%
timeout /t 3 >nul
endlocal
