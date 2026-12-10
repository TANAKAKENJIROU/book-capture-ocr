@echo off
setlocal EnableExtensions
chcp 65001 >nul
cd /d "%~dp0"
title BookCaptureOCR - Build EXE Windows

echo ==================================================
echo   BOOK CAPTURE OCR - DONG GOI FILE EXE WINDOWS
echo ==================================================
echo.

where.exe node >nul 2>&1
if errorlevel 1 goto NodeMissing
where.exe npm >nul 2>&1
if errorlevel 1 goto NodeMissing

for /f "delims=" %%V in ('node --version') do set "NODE_VERSION=%%V"
for /f "delims=" %%V in ('npm --version') do set "NPM_VERSION=%%V"
echo Da tim thay Node.js va npm.
echo %NODE_VERSION%
echo %NPM_VERSION%

node -e "process.exit(process.platform==='win32'&&process.arch==='x64'?0:1)"
if errorlevel 1 goto PlatformUnsupported

node -e "const v=process.versions.node.split('.').map(Number);process.exit(v[0]>22||(v[0]===22&&v[1]>=12)?0:1)"
if errorlevel 1 goto NodeTooOld

if not exist "package.json" goto ProjectMissing
if not exist "scripts\ensure-electron.cjs" goto ProjectMissing

echo.
echo [1/4] Dang cai dependencies theo version khai bao trong package.json...
call npm install --include=dev --no-audit --no-fund --foreground-scripts
if errorlevel 1 goto Failed

echo.
echo [2/4] Dang cai va xac minh binary Electron...
call node "scripts\ensure-electron.cjs"
if errorlevel 1 goto ElectronMissing

echo.
echo [3/4] Dang build TypeScript va dong goi NSIS + Portable...
echo Khong dong cua so nay cho den khi hoan tat.
call npm run dist:win
if errorlevel 1 goto Failed

echo.
echo ==================================================
echo   BUILD THANH CONG!
echo   Cac file EXE nam trong thu muc release\
echo ==================================================
if exist "release" start "" explorer "%~dp0release"
pause
exit /b 0

:NodeMissing
echo.
echo KHONG TIM THAY NODE.JS HOAC NPM.
echo Hay cai Node.js LTS tu https://nodejs.org/en/download, sau do chay lai file nay.
start "" "https://nodejs.org/en/download"
pause
exit /b 1

:NodeTooOld
echo.
echo NODE.JS QUA CU. Project can Node.js tu 22.12.0 tro len.
echo Hay cai Node.js LTS tu https://nodejs.org/en/download.
start "" "https://nodejs.org/en/download"
pause
exit /b 1

:PlatformUnsupported
echo.
echo CAN WINDOWS x64 VA BAN NODE.JS x64.
echo Hay cai Node.js ban x64 tu https://nodejs.org/en/download.
start "" "https://nodejs.org/en/download"
pause
exit /b 1

:ProjectMissing
echo.
echo THIEU FILE PROJECT. Hay giai nen day du ZIP vao cung mot thu muc.
pause
exit /b 1

:ElectronMissing
echo.
echo CAI DAT ELECTRON THAT BAI. Xem chi tiet loi phia tren.
pause
exit /b 1

:Failed
echo.
echo BUILD THAT BAI. Hay xem thong bao loi phia tren.
pause
exit /b 1
