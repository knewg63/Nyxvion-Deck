$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path -Parent $PSScriptRoot
Set-Location $ProjectRoot

if (-not (Test-Path ".venv")) {
    Write-Host "[Nyxvion] Creating virtual environment..." -ForegroundColor Cyan
    python -m venv .venv
}

& .\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip -q
pip install -r server\requirements.txt -q

Write-Host "[Nyxvion] Starting Desktop Server..." -ForegroundColor Magenta
python -m server.main
