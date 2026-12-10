@echo off
chcp 65001 >nul
title Nyxvion Decks — Android .APK Derleyici
echo ============================================================
echo   NYXVION DECKS — ANDROID .APK DERLEYICI
echo ============================================================
echo.

where gradle >nul 2>nul
if %errorlevel% neq 0 (
  echo [BILGI] Sistemde Gradle bulunamadi.
  echo Android .APK derlemek icin iki kolay yol var:
  echo   1. GitHub'da "Actions -> Build NyxvionDecks Android APK -> Run workflow" ile
  echo      bilgisayarina hicbir sey kurmadan hazir NyxvionDecks.apk indir.
  echo   2. Veya Android Studio ile bu klasoru acip "Build -> Build APK(s)" de.
  pause
  exit /b 1
)

echo [1/1] NyxvionDecks.apk derleniyor...
gradle assembleDebug --no-daemon

if %errorlevel% neq 0 (
  echo [HATA] APK derleme basarisiz oldu. ANDROID_HOME ve JDK 17 kurulu oldugundan emin olun.
  pause
  exit /b 1
)

if exist "app\build\outputs\apk\debug\app-debug.apk" (
  copy /Y "app\build\outputs\apk\debug\app-debug.apk" "NyxvionDecks.apk" >nul
  echo.
  echo ============================================================
  echo   BASARILI! Android uygulamaniz hazir: NyxvionDecks.apk
  echo   Bu dosyayi telefonunuza atip kurabilirsiniz.
  echo ============================================================
)
pause
