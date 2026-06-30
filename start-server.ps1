$port = 8080
$path = (Get-Location).Path

# Get the local IPv4 address
$ipAddress = (Get-NetIPAddress -AddressFamily IPv4 -InterfaceAlias Wi-Fi -ErrorAction SilentlyContinue | Select-Object -ExpandProperty IPAddress -First 1)
if (-not $ipAddress) {
    $ipAddress = (Get-NetIPAddress -AddressFamily IPv4 -InterfaceAlias Ethernet -ErrorAction SilentlyContinue | Select-Object -ExpandProperty IPAddress -First 1)
}
if (-not $ipAddress) {
    $ipAddress = "localhost"
}

$url = "http://$ipAddress`:$port"
Write-Host "========================================" -ForegroundColor Cyan
Write-Host "  Clipbridge Server Started" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "IMPORTANT: For clipboard sync to work, you need:" -ForegroundColor Yellow
Write-Host "  1. Both devices on the same WiFi network" -ForegroundColor White
Write-Host "  2. HTTPS or localhost (browsers block clipboard API on HTTP)" -ForegroundColor White
Write-Host ""
Write-Host "For best results, use ngrok or similar to get HTTPS:" -ForegroundColor Yellow
Write-Host "  ngrok http $port" -ForegroundColor Green
Write-Host ""
Write-Host "Local access: $url" -ForegroundColor Green
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

# Auto-open browser on the laptop to the correct IP so the Javascript knows its IP
Start-Process $url

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://+:$port/")
$listener.Start()

try {
    while ($listener.IsListening) {
        $context = $listener.GetContext()
        $request = $context.Request
        $response = $context.Response

        $urlPath = $request.Url.LocalPath
        if ($urlPath -eq "/") {
            $urlPath = "/index.html"
        }

        $filePath = Join-Path $path $urlPath

        if (Test-Path $filePath -PathType Leaf) {
            $content = [System.IO.File]::ReadAllBytes($filePath)
            $response.ContentLength64 = $content.Length
            
            # Basic MIME types
            if ($urlPath.EndsWith(".html")) { $response.ContentType = "text/html" }
            elseif ($urlPath.EndsWith(".css")) { $response.ContentType = "text/css" }
            elseif ($urlPath.EndsWith(".js")) { $response.ContentType = "application/javascript" }
            
            $output = $response.OutputStream
            $output.Write($content, 0, $content.Length)
            $output.Close()
            Write-Host "200 OK: $urlPath"
        } else {
            $response.StatusCode = 404
            $output = $response.OutputStream
            $output.Close()
            Write-Host "404 Not Found: $urlPath" -ForegroundColor Red
        }
    }
} finally {
    $listener.Stop()
}
