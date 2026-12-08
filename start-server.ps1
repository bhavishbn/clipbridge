$port = 8080
$rootPath = (Get-Location).Path

$publicFiles = @{
    "/"                    = @{ File = "index.html";           Mime = "text/html; charset=utf-8" }
    "/index.html"          = @{ File = "index.html";           Mime = "text/html; charset=utf-8" }
    "/styles.css"          = @{ File = "styles.css";           Mime = "text/css; charset=utf-8" }
    "/app.js"              = @{ File = "app.js";               Mime = "application/javascript; charset=utf-8" }
    "/security.js"         = @{ File = "security.js";          Mime = "application/javascript; charset=utf-8" }
    "/manifest.json"       = @{ File = "manifest.json";        Mime = "application/json; charset=utf-8" }
    "/assets/icon.svg"     = @{ File = "assets\icon.svg";      Mime = "image/svg+xml" }
    "/vendor/mqtt.min.js"  = @{ File = "vendor\mqtt.min.js";   Mime = "application/javascript; charset=utf-8" }
    "/vendor/qrcode.min.js"= @{ File = "vendor\qrcode.min.js"; Mime = "application/javascript; charset=utf-8" }
}

$cspHeader = "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self' wss://broker.emqx.io:8084; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'"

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

Start-Process $url

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://+:$port/")
$listener.Start()

try {
    while ($listener.IsListening) {
        $context = $listener.GetContext()
        $request = $context.Request
        $response = $context.Response

        $response.Headers.Add("Content-Security-Policy", $cspHeader)
        $response.Headers.Add("X-Content-Type-Options", "nosniff")
        $response.Headers.Add("X-Frame-Options", "DENY")
        $response.Headers.Add("Referrer-Policy", "no-referrer")

        if ($request.HttpMethod -ne "GET" -and $request.HttpMethod -ne "HEAD") {
            $response.StatusCode = 405
            $response.Headers.Add("Allow", "GET, HEAD")
            $response.OutputStream.Close()
            continue
        }

        $urlPath = $request.Url.LocalPath
        $entry = $publicFiles[$urlPath]

        if ($null -ne $entry) {
            $filePath = [System.IO.Path]::GetFullPath((Join-Path $rootPath $entry.File))
            if ($filePath.StartsWith($rootPath, [System.StringComparison]::OrdinalIgnoreCase) -and (Test-Path $filePath -PathType Leaf)) {
                $content = [System.IO.File]::ReadAllBytes($filePath)
                $response.ContentType = $entry.Mime
                $response.ContentLength64 = $content.Length
                $output = $response.OutputStream
                if ($request.HttpMethod -eq "GET") {
                    $output.Write($content, 0, $content.Length)
                }
                $output.Close()
                Write-Host "200 OK: $urlPath"
                continue
            }
        }

        $response.StatusCode = 404
        $response.OutputStream.Close()
        Write-Host "404 Not Found: $urlPath" -ForegroundColor Red
    }
} finally {
    $listener.Stop()
}
