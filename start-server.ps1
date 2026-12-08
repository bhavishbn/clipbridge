param(
    [int]$Port = 8080,
    [switch]$NoBrowser
)

$rootPath = [System.IO.Path]::GetFullPath((Get-Location).Path)

$publicFiles = @{
    "/"                            = @{ File = "index.html";                  Mime = "text/html; charset=utf-8" }
    "/index.html"                  = @{ File = "index.html";                  Mime = "text/html; charset=utf-8" }
    "/styles.css"                  = @{ File = "styles.css";                  Mime = "text/css; charset=utf-8" }
    "/app.js"                      = @{ File = "app.js";                      Mime = "application/javascript; charset=utf-8" }
    "/security.js"                 = @{ File = "security.js";                 Mime = "application/javascript; charset=utf-8" }
    "/src/crypto.js"               = @{ File = "src\crypto.js";               Mime = "application/javascript; charset=utf-8" }
    "/src/network.js"              = @{ File = "src\network.js";              Mime = "application/javascript; charset=utf-8" }
    "/src/clipboard.js"            = @{ File = "src\clipboard.js";            Mime = "application/javascript; charset=utf-8" }
    "/src/scanner.js"              = @{ File = "src\scanner.js";              Mime = "application/javascript; charset=utf-8" }
    "/src/ui.js"                   = @{ File = "src\ui.js";                   Mime = "application/javascript; charset=utf-8" }
    "/sw.js"                       = @{ File = "sw.js";                       Mime = "application/javascript; charset=utf-8" }
    "/manifest.json"               = @{ File = "manifest.json";               Mime = "application/json; charset=utf-8" }
    "/assets/icon.svg"             = @{ File = "assets\icon.svg";             Mime = "image/svg+xml" }
    "/assets/icon-192.png"         = @{ File = "assets\icon-192.png";         Mime = "image/png" }
    "/assets/icon-512.png"         = @{ File = "assets\icon-512.png";         Mime = "image/png" }
    "/assets/icon-maskable-512.png"= @{ File = "assets\icon-maskable-512.png";Mime = "image/png" }
    "/vendor/mqtt.min.js"          = @{ File = "vendor\mqtt.min.js";          Mime = "application/javascript; charset=utf-8" }
    "/vendor/qrcode.min.js"        = @{ File = "vendor\qrcode.min.js";        Mime = "application/javascript; charset=utf-8" }
    "/vendor/jsQR.js"              = @{ File = "vendor\jsQR.js";              Mime = "application/javascript; charset=utf-8" }
}

$cspHeader = "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self' wss: ws://localhost:* ws://127.0.0.1:*; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"

# Get the local IPv4 address
$ipAddress = (Get-NetIPAddress -AddressFamily IPv4 -InterfaceAlias Wi-Fi -ErrorAction SilentlyContinue | Select-Object -ExpandProperty IPAddress -First 1)
if (-not $ipAddress) {
    $ipAddress = (Get-NetIPAddress -AddressFamily IPv4 -InterfaceAlias Ethernet -ErrorAction SilentlyContinue | Select-Object -ExpandProperty IPAddress -First 1)
}
if (-not $ipAddress) {
    $ipAddress = "localhost"
}

$listener = New-Object System.Net.HttpListener
$boundLocalOnly = $false
try {
    $listener.Prefixes.Add("http://+:$Port/")
    $listener.Start()
} catch {
    # Non-elevated Windows shells cannot bind http://+:PORT/ without URLACL; fall back to localhost/127.0.0.1
    $listener = New-Object System.Net.HttpListener
    $listener.Prefixes.Add("http://localhost:$Port/")
    $listener.Prefixes.Add("http://127.0.0.1:$Port/")
    $listener.Start()
    $boundLocalOnly = $true
}

$url = if ($boundLocalOnly) { "http://localhost:$Port" } else { "http://$ipAddress`:$Port" }
Write-Host "========================================" -ForegroundColor Cyan
Write-Host "  Clipbridge Server Started" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""
if ($boundLocalOnly) {
    Write-Host "Bound to localhost/127.0.0.1 (run as Admin or use node server.js for LAN access)." -ForegroundColor Yellow
}
Write-Host "Local access: $url" -ForegroundColor Green
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

if (-not $NoBrowser) {
    Start-Process $url
}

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

        $rawPath = ($request.RawUrl -split '\?')[0]
        $urlPath = $request.Url.LocalPath
        $hasTraversal = $rawPath -match '(\.\.|\\|%2e|%5c)'
        $entry = if (-not $hasTraversal) { $publicFiles[$urlPath] } else { $null }

        if ($null -ne $entry) {
            $filePath = [System.IO.Path]::GetFullPath((Join-Path $rootPath $entry.File))
            if ($filePath.StartsWith($rootPath + [System.IO.Path]::DirectorySeparatorChar, [System.StringComparison]::OrdinalIgnoreCase) -and (Test-Path $filePath -PathType Leaf)) {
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
