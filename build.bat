@echo off
setlocal EnableExtensions DisableDelayedExpansion
if /i "%~1"=="--help" goto help
if not "%~1"=="" if /i not "%~1"=="--check" goto usage_error
pushd "%~dp0"
if errorlevel 1 exit /b 1

rem Keep proxy settings local to this invocation. Set BUILD_PROXY=none for direct access.
if not defined BUILD_PROXY set "BUILD_PROXY=http://165.225.112.16:10015"
if /i "%BUILD_PROXY%"=="none" set "BUILD_PROXY="
set "HTTP_PROXY=%BUILD_PROXY%"
set "HTTPS_PROXY=%BUILD_PROXY%"
set "npm_config_proxy=%BUILD_PROXY%"
set "npm_config_https_proxy=%BUILD_PROXY%"
set "YARN_NETWORK_TIMEOUT=100000"
set "CSC_IDENTITY_AUTO_DISCOVERY=false"

set "BUILD_STEP=Check Windows x64 Node.js 22"
node -e "console.log('Node: ' + process.version + ' ' + process.platform + ' ' + process.arch); process.exit(process.platform === 'win32' && process.arch === 'x64' && process.versions.node.split('.')[0] === '22' ? 0 : 1)"
if errorlevel 1 goto failed
set "BUILD_STEP=Check Yarn Classic 1.x (yarn.cmd)"
call yarn.cmd --version
if errorlevel 1 goto failed
call yarn.cmd --version | findstr /b /r "1\." >nul
if errorlevel 1 goto failed
if /i "%~1"=="--check" goto checked

rem Follow build-app.yaml's community build preparation.
set "BUILD_STEP=adjustPackageJson --community"
node adjustPackageJson --community
if errorlevel 1 goto failed
set "BUILD_STEP=Install workspace dependencies and build libraries/plugins"
call yarn.cmd install --network-timeout 100000
if errorlevel 1 goto failed
set "BUILD_STEP=setCurrentVersion"
call yarn.cmd setCurrentVersion
if errorlevel 1 goto failed
set "BUILD_STEP=fillPackagedPlugins"
call yarn.cmd fillPackagedPlugins
if errorlevel 1 goto failed
set "BUILD_STEP=Copy plugin distributions"
call yarn.cmd plugins:copydist
if errorlevel 1 goto failed
set "BUILD_STEP=Install Electron dependencies"
cd /d "%~dp0app"
call yarn.cmd install --network-timeout 100000
if errorlevel 1 goto failed
cd /d "%~dp0"
set "BUILD_STEP=Build API"
call yarn.cmd build:api
if errorlevel 1 goto failed
set "BUILD_STEP=Build web UI"
call yarn.cmd build:web
if errorlevel 1 goto failed
set "BUILD_STEP=Package Windows x64 ZIP"
cd /d "%~dp0app"
rem Yarn runs predist automatically; CLI targets override the package.json matrix.
call yarn.cmd dist --win zip --x64
if errorlevel 1 goto failed
set "BUILD_STEP=Verify ZIP artifact"
node -e "const fs = require('fs'); const p = require('./package.json'); const f = 'dist/dbgate-' + p.version + '-win_x64.zip'; if (!fs.statSync(f).size) process.exit(1); console.log('Built: ' + require('path').resolve(f));"
if errorlevel 1 goto failed
popd
exit /b 0

:checked
echo Tool checks passed. No dependencies installed or build files changed.
popd
exit /b 0

:failed
echo.
echo [DBGM-00000] Build failed: %BUILD_STEP%
echo See the error above. For network, authentication or certificate errors,
echo stop and prepare an accessible network before running again.
popd
exit /b 1

:usage_error
echo [DBGM-00000] Unknown argument: %~1
exit /b 1

:help
echo Usage: build.bat [--check ^| --help]
echo Builds the community Windows x64 ZIP in app\dist, without publishing.
echo Requires Windows x64 Node.js 22 and Yarn Classic 1.x on PATH.
echo Native modules may require Python 3.11 and Visual Studio C++ Build Tools.
echo --check only checks Node and Yarn; it does not verify native build tools.
echo Default proxy: http://165.225.112.16:10015
echo Set BUILD_PROXY to override it, or set BUILD_PROXY=none for direct access.
echo Pipeline preparation modifies package manifests and generated files in place.
exit /b 0
