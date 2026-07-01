# Clipbridge WebRTC Signaling Server Startup Script
# This script starts the local signaling server for offline P2P clipboard sync

Write-Host "========================================" -ForegroundColor Cyan
Write-Host "Clipbridge Signaling Server" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

# Check if Node.js is installed
try {
    $nodeVersion = node --version
    Write-Host "Node.js version: $nodeVersion" -ForegroundColor Green
} catch {
    Write-Host "ERROR: Node.js is not installed or not in PATH" -ForegroundColor Red
    Write-Host "Please install Node.js from https://nodejs.org/" -ForegroundColor Yellow
    exit 1
}

# Check if ws package is installed
if (-not (Test-Path "node_modules\ws")) {
    Write-Host "Installing ws package..." -ForegroundColor Yellow
    npm install ws
    if ($LASTEXITCODE -ne 0) {
        Write-Host "ERROR: Failed to install ws package" -ForegroundColor Red
        exit 1
    }
    Write-Host "ws package installed successfully" -ForegroundColor Green
}

Write-Host ""
Write-Host "Starting signaling server..." -ForegroundColor Yellow
Write-Host ""
Write-Host "IMPORTANT:" -ForegroundColor Cyan
Write-Host "- Both devices must be on the same WiFi network" -ForegroundColor Yellow
Write-Host "- Keep this terminal window open while using offline mode" -ForegroundColor Yellow
Write-Host "- Use the local IP shown below in the Clipbridge app" -ForegroundColor Yellow
Write-Host ""
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

# Start the signaling server
node signaling-server.js
