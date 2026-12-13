@echo off

chcp 65001 >nul
setlocal enabledelayedexpansion

set "NODE="

if exist "%USERPROFILE%\.workbuddy\binaries\node\versions\current" (
  set /p VER=<"%USERPROFILE%\.workbuddy\binaries\node\versions\current"
  if exist "%USERPROFILE%\.workbuddy\binaries\node\versions\!VER!\node.exe" (
    set "NODE=%USERPROFILE%\.workbuddy\binaries\node\versions\!VER!\node.exe"
  )
)

if not defined NODE (
  where node >nul 2>nul && set "NODE=node"
)

if not defined NODE (
  echo [错误] 未找到 Node.js。
  echo 请安装 Node.js，或使用 WorkBuddy 自带的 Node 环境。
  pause
  exit /b 1
)

cd /d "%~dp0"

echo 使用 Node: %NODE%
echo.

if "%~1"=="" (
  "%NODE%" deploy.mjs
) else (
  "%NODE%" deploy.mjs "%~1"
)

echo.
echo 按任意键退出...
pause >nul
