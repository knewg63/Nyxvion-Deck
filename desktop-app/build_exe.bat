@echo off
chcp 65001 >nul
title Nyxvion Decks — Windows .EXE Derleyici
echo ============================================================
echo   NYXVION DECKS — BAGIMSIZ WINDOWS .EXE DERLEYICI
echo ============================================================
echo.

where python >nul 2>nul
if %errorlevel% neq 0 (
  echo [HATA] Python 3 bulunamadi.
  echo Lutfen https://www.python.org/downloads/ adresinden Python 3 kurun
  echo ve "Add Python to PATH" secenegini isaretleyin.
  pause
  exit /b 1
)

echo [1/2] Gerekli kutuphaneler ve PyInstaller kuruluyor...
python -m pip install --upgrade pip --quiet
python -m pip install -r requirements.txt --quiet

echo [2/2] NyxvionDecks.exe derleniyor (tek dosya, penceresiz GUI)...
python -m PyInstaller ^
  --noconfirm ^
  --clean ^
  --onefile ^
  --windowed ^
  --name "NyxvionDecks" ^
  --icon "nyxvion.ico" ^
  --hidden-import "qrcode" ^
  --add-data "logo.png;." ^
  --add-data "nyxvion.ico;." ^
  nyxvion_desktop.py

if %errorlevel% neq 0 (
  echo [HATA] Derleme basarisiz oldu.
  pause
  exit /b 1
)

if exist "config.json" copy /Y "config.json" "dist\config.json" >nul

echo.
echo ============================================================
echo   BASARILI! Uygulamaniz hazir: dist\NyxvionDecks.exe
echo   Cift tiklayarak kurulumsuz olarak calistirabilirsiniz.
echo ============================================================
start "" explorer.exe "dist"
pause
