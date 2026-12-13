@echo off
chcp 65001 >nul
title Nyxvion Decks — Rust Windows .EXE Builder
echo Building NyxvionDecks.exe (Rust Native Release)...
cargo build --release
if %errorlevel% neq 0 (
  echo [ERROR] Rust build failed. Make sure rustup/cargo and Visual Studio C++ Build Tools are installed.
  pause
  exit /b 1
)
if not exist "..\release" mkdir "..\release"
copy /Y "target\release\NyxvionDecks.exe" "..\release\NyxvionDecks.exe" >nul
echo Done: ..\release\NyxvionDecks.exe
pause
