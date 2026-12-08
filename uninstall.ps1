# Removes Daybrief's startup tasks, shortcuts and terminal loggers. Your data folder is left for you to delete.
$Dash = $PSScriptRoot
Get-CimInstance Win32_Process -Filter "Name='pythonw.exe'" | Where-Object { $_.CommandLine -like "*server.py*" } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
'Daybrief - App', 'Daybrief - EOD 3.45 AM', 'Dashboard - EOD 3.45 AM' | ForEach-Object { Unregister-ScheduledTask -TaskName $_ -Confirm:$false -ErrorAction SilentlyContinue }
foreach ($dir in @([Environment]::GetFolderPath('Desktop'), "$env:APPDATA\Microsoft\Windows\Start Menu\Programs")) { Remove-Item "$dir\Daybrief.lnk" -ErrorAction SilentlyContinue }
foreach ($p in @("$env:USERPROFILE\Documents\WindowsPowerShell\profile.ps1", "$env:USERPROFILE\Documents\PowerShell\profile.ps1", "$env:USERPROFILE\.bashrc")) {
    if (Test-Path $p) { $keep = Get-Content $p | Where-Object { $_ -notmatch 'terminal-logger\.(ps1|sh)' }; Set-Content -Path $p -Value $keep -Encoding UTF8 }
}
Write-Host "Daybrief removed. You can now delete this folder: $Dash" -ForegroundColor Green
