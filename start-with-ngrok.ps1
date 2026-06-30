Write-Host "========================================" -ForegroundColor Cyan
Write-Host "  Clipbridge with ngrok" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "This script will:" -ForegroundColor Yellow
Write-Host "  1. Start the local server on port 8080" -ForegroundColor White
Write-Host "  2. Start ngrok to create a public HTTPS URL" -ForegroundColor White
Write-Host "  3. Your phone can access via the ngrok URL" -ForegroundColor White
Write-Host ""
Write-Host "Requirements:" -ForegroundColor Yellow
Write-Host "  - ngrok installed (https://ngrok.com/download)" -ForegroundColor White
Write-Host "  - ngrok authtoken configured (ngrok config add-authtoken YOUR_TOKEN)" -ForegroundColor White
Write-Host ""
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

# Check if ngrok is installed
try {
    $null = Get-Command ngrok -ErrorAction Stop
} catch {
    Write-Host "ERROR: ngrok is not installed or not in PATH" -ForegroundColor Red
    Write-Host ""
    Write-Host "Install ngrok from: https://ngrok.com/download" -ForegroundColor Yellow
    Write-Host "After installation, restart this terminal" -ForegroundColor Yellow
    Read-Host "Press Enter to exit"
    exit 1
}

Write-Host "Starting local server on port 8080..." -ForegroundColor Green
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$PSScriptRoot'; .\start-server.ps1'" -WindowStyle Normal

Write-Host "Waiting 3 seconds for server to start..." -ForegroundColor Yellow
Start-Sleep -Seconds 3

Write-Host "Starting ngrok tunnel..." -ForegroundColor Green
Start-Process powershell -ArgumentList "-NoExit", "-Command", "ngrok http 8080" -WindowStyle Normal

Write-Host ""
Write-Host "========================================" -ForegroundColor Cyan
Write-Host "  Setup Complete!" -ForegroundColor Green
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "Next steps:" -ForegroundColor Yellow
Write-Host "  1. Check the ngrok window for the HTTPS URL" -ForegroundColor White
Write-Host "  2. Open that URL on your laptop" -ForegroundColor White
Write-Host "  3. Scan the QR code with your phone" -ForegroundColor White
Write-Host "  4. The ngrok URL will work from anywhere!" -ForegroundColor White
Write-Host ""
Write-Host "The ngrok URL looks like:" -ForegroundColor Yellow
Write-Host "  https://xxxx-xx-xx-xx-xx.ngrok-free.app" -ForegroundColor Green
Write-Host "========================================" -ForegroundColor Cyan
