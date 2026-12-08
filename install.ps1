# One-line install / update for Daybrief. In PowerShell run:
#   irm https://raw.githubusercontent.com/dev8-sys/daybrief/main/install.ps1 | iex
# Downloads the latest version to %USERPROFILE%\Daybrief (your settings and data are kept) and runs setup.
$ErrorActionPreference = 'Stop'
$dest = Join-Path $env:USERPROFILE 'Daybrief'
$zip  = Join-Path $env:TEMP 'daybrief.zip'
$tmp  = Join-Path $env:TEMP ('daybrief-' + [guid]::NewGuid().ToString('N'))
Write-Host 'Downloading Daybrief...' -ForegroundColor Cyan
Invoke-WebRequest 'https://github.com/dev8-sys/daybrief/archive/refs/heads/main.zip' -OutFile $zip -UseBasicParsing
Expand-Archive $zip $tmp -Force
New-Item -ItemType Directory -Force $dest | Out-Null
Get-CimInstance Win32_Process -Filter "Name='pythonw.exe'" | Where-Object { $_.CommandLine -like '*Daybrief*server.py*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Copy-Item (Join-Path $tmp 'daybrief-main\*') $dest -Recurse -Force
Remove-Item $zip, $tmp -Recurse -Force -ErrorAction SilentlyContinue
& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $dest 'setup.ps1')
