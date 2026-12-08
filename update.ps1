# Gets the latest Daybrief (git copies) and restarts the background service.
Set-Location $PSScriptRoot
if (Test-Path .git) { git pull --ff-only }
else { Write-Host "This copy came from a ZIP: download the latest ZIP from GitHub, extract it over this folder, then run this again." -ForegroundColor Yellow }
Get-CimInstance Win32_Process -Filter "Name='pythonw.exe'" | Where-Object { $_.CommandLine -like "*server.py*" } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Start-ScheduledTask -TaskName 'Daybrief - App'
Write-Host "Daybrief restarted with the latest version." -ForegroundColor Green
