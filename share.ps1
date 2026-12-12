# CrustCrumb - share a link to the site (one click)
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
Set-Location $root

function Stop-Site($app, $ngrok) {
  foreach ($proc in @($app, $ngrok)) {
    if ($proc -and -not $proc.HasExited) { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue }
  }
  # clean up any child processes they spawned
  Get-CimInstance Win32_Process -Filter "Name='python.exe'" |
    Where-Object { $_.CommandLine -like '*backend\app.py*' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Get-Process ngrok -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
}

Write-Host ""
Write-Host "  CrustCrumb - share your site" -ForegroundColor Cyan
Write-Host "  ---------------------------------" -ForegroundColor DarkGray
Write-Host ""

# 1) MySQL must be running (credentials are read from backend/.env)
$cfg = @{}
if (Test-Path "backend\.env") {
  Get-Content "backend\.env" | ForEach-Object {
    if ($_ -match '^\s*([A-Z_]+)\s*=\s*(.*)$') { $cfg[$matches[1]] = $matches[2].Trim() }
  }
}
$dbHost = if ($cfg['DB_HOST']) { $cfg['DB_HOST'] } else { 'localhost' }
$dbUser = if ($cfg['DB_USER']) { $cfg['DB_USER'] } else { 'root' }
$dbPass = if ($cfg['DB_PASS']) { $cfg['DB_PASS'] } else { '' }
$dbName = if ($cfg['DB_NAME']) { $cfg['DB_NAME'] } else { 'crustcrumb' }
try {
  python -c "import pymysql; pymysql.connect(host='$dbHost', user='$dbUser', password='$dbPass', database='$dbName')" 2>$null | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "no database" }
  Write-Host "  [1/3] MySQL connected ($dbName)" -ForegroundColor Green
} catch {
  Write-Host "  MySQL is not running, or the 'crustcrumb' database is missing." -ForegroundColor Red
  Write-Host "  Start MySQL in the XAMPP Control Panel, then run this again." -ForegroundColor Yellow
  Read-Host "  Press ENTER to close"
  exit 1
}

# 2) ngrok must be installed and authenticated
$ngrokCmd = Get-Command ngrok -ErrorAction SilentlyContinue
if (-not $ngrokCmd) {
  # winget installs to a folder this script's PATH may not include yet - search for it
  $found = $null
  foreach ($dir in @("$env:LOCALAPPDATA\Microsoft\WinGet\Packages", "$env:LOCALAPPDATA\Microsoft\WindowsApps")) {
    if (Test-Path $dir) {
      $found = Get-ChildItem $dir -Recurse -Filter 'ngrok.exe' -ErrorAction SilentlyContinue |
        Select-Object -First 1
      if ($found) { break }
    }
  }
  if ($found) { $ngrokCmd = $found.FullName }
}
if (-not $ngrokCmd) {
  Write-Host "  ngrok is not installed yet. One-time setup:" -ForegroundColor Red
  Write-Host "    1. winget install ngrok"
  Write-Host "    2. Create a free account at https://ngrok.com and copy your authtoken"
  Write-Host "    3. ngrok config add-authtoken YOUR_TOKEN"
  Read-Host "  Press ENTER to close"
  exit 1
}
$ngrokExe = if ($ngrokCmd -is [System.Management.Automation.PathInfo]) { $ngrokCmd.Source } else { [string]$ngrokCmd }

# 3) start the site (debug off while public) and open the tunnel
$env:FLASK_DEBUG = "0"
$appLog = Join-Path $env:TEMP 'crustcrumb-site.log'
$app = Start-Process -FilePath "python" -ArgumentList "backend\app.py" -WorkingDirectory $root -PassThru -WindowStyle Minimized -RedirectStandardOutput $appLog -RedirectStandardError "$appLog.err"
Start-Sleep -Seconds 5
if ($app.HasExited) {
  Write-Host "  The site failed to start. Last lines of its log:" -ForegroundColor Red
  if (Test-Path "$appLog.err") { Get-Content "$appLog.err" -Tail 8 | ForEach-Object { "    $_" } }
  if (Test-Path $appLog) { Get-Content $appLog -Tail 8 | ForEach-Object { "    $_" } }
  Stop-Site $null $null
  Read-Host "  Press ENTER to close"
  exit 1
}
Write-Host "  [2/3] Site started" -ForegroundColor Green

$ngrok = Start-Process -FilePath $ngrokExe -ArgumentList "http", "5000" -WorkingDirectory $root -PassThru -WindowStyle Minimized
$link = $null
for ($i = 0; $i -lt 15; $i++) {
  Start-Sleep -Seconds 2
  try {
    $tunnels = Invoke-RestMethod -Uri "http://127.0.0.1:4040/api/tunnels" -TimeoutSec 5
    $link = ($tunnels.tunnels | Where-Object { $_.proto -eq "https" } | Select-Object -First 1).public_url
    if ($link) { break }
  } catch { }
}

if (-not $link) {
  Write-Host "  Could not get a link. Is ngrok authenticated? Run: ngrok config add-authtoken YOUR_TOKEN" -ForegroundColor Red
  Stop-Site $app $ngrok
  Read-Host "  Press ENTER to close"
  exit 1
}

Write-Host "  [3/3] Tunnel open" -ForegroundColor Green
Write-Host ""
Write-Host "  YOUR LINK:  $link" -ForegroundColor Green
Write-Host ""
Write-Host "  Send it to anyone - they see your live site."
Write-Host "  Orders they place appear in your admin: $link/admin"
Write-Host ""
if ([Console]::IsInputRedirected) {
  # no keyboard available (e.g. launched by another program): keep it running
  Write-Host "  Close this window to stop sharing." -ForegroundColor Yellow
  while ($true) { Start-Sleep -Seconds 3600 }
} else {
  Write-Host "  Press ENTER to stop sharing (closes the site and the link)..."
  Read-Host | Out-Null
}
Stop-Site $app $ngrok
Write-Host "  Stopped. The link is dead and the site is closed." -ForegroundColor Cyan