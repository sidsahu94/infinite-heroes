# INFINITE HEROES — Instant Multi-Device Launcher (Windows)
# Starts the authoritative server on port 3000 and, if cloudflared is installed,
# opens a free public HTTPS/WSS tunnel playable from any phone or PC anywhere.

$ErrorActionPreference = "Stop"
$Port = 3000

$healthy = $false
try {
  $res = Invoke-RestMethod "http://127.0.0.1:$Port/api/health" -TimeoutSec 2
  if ($res.ok) { $healthy = $true }
} catch {}

if (-not $healthy) {
  Write-Host "Starting Infinite Heroes server on port $Port..." -ForegroundColor Cyan
  Start-Process -FilePath "node" -ArgumentList "server/index.js" -WorkingDirectory (Split-Path $PSScriptRoot -Parent) -WindowStyle Minimized
  Start-Sleep -Seconds 2
}

$lanIp = (Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
  Where-Object { $_.IPAddress -notmatch '^127\.|^169\.254\.' -and $_.PrefixOrigin -ne 'WellKnown' } |
  Select-Object -First 1 -ExpandProperty IPAddress)
if ($lanIp) {
  Write-Host "Same-WiFi Mobile/PC URL : http://${lanIp}:$Port" -ForegroundColor Green
}
Write-Host "Localhost URL           : http://localhost:$Port" -ForegroundColor Green

if (Get-Command cloudflared -ErrorAction SilentlyContinue) {
  Write-Host "Opening free public HTTPS/WSS tunnel via cloudflared..." -ForegroundColor Yellow
  cloudflared tunnel --url "http://127.0.0.1:$Port"
} else {
  Write-Host ""
  Write-Host "For an instant public https://*.trycloudflare.com link (works outside Wi-Fi):" -ForegroundColor Yellow
  Write-Host "  1) winget install Cloudflare.cloudflared"
  Write-Host "  2) Re-run: powershell -ExecutionPolicy Bypass -File tools/start-public.ps1"
}
