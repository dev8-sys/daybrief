# Daybrief setup: run once per PC (double-click Setup.cmd). Safe to re-run any time.
# Everything stays on this PC. Daybrief uses YOUR Claude account (Claude Code) to read YOUR Gmail read-only.
$ErrorActionPreference = 'Stop'
$Dash = $PSScriptRoot

function Say($msg, $color = 'Gray') { Write-Host $msg -ForegroundColor $color }
function Step($n, $msg) { Write-Host ""; Write-Host "[$n/7] $msg" -ForegroundColor Cyan }
function Ask($q, $default = '') {
    $a = Read-Host ($(if ($default) { "$q [$default]" } else { $q }))
    if ([string]::IsNullOrWhiteSpace($a)) { return $default } else { return $a.Trim() }
}
function YesNo($q) { (Ask "$q (Y/n)" 'Y') -match '^(y|yes)$' }
function Refresh-Path { $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User') }

Write-Host ""
Write-Host "  Daybrief setup" -ForegroundColor Green
Write-Host "  Your live daily brief: mail digested, tasks auto-tracked, EOD written for you." -ForegroundColor DarkGray

# --- run from a stable folder, not Downloads/Temp -------------------------------------------
if ($Dash -match '\\(Downloads|Temp|AppData\\Local\\Temp)(\\|$)') {
    $target = Join-Path $env:USERPROFILE 'Daybrief'
    Say "Daybrief is in a temporary folder ($Dash)." Yellow
    if (YesNo "Move it to $target and continue there?") {
        New-Item -ItemType Directory -Force $target | Out-Null
        Copy-Item -Path (Join-Path $Dash '*') -Destination $target -Recurse -Force
        & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $target 'setup.ps1')
        exit
    }
}
Get-ChildItem $Dash -Recurse -File | Unblock-File -ErrorAction SilentlyContinue   # files from a ZIP download

# --- 1. Python --------------------------------------------------------------------------------
Step 1 'Python'
function Find-Pythonw {
    foreach ($c in @((Get-Command pythonw.exe -ErrorAction SilentlyContinue).Source,
                     "$env:LOCALAPPDATA\Programs\Python\Python313\pythonw.exe",
                     "$env:LOCALAPPDATA\Programs\Python\Python312\pythonw.exe",
                     "$env:LOCALAPPDATA\Programs\Python\Python311\pythonw.exe")) {
        if ($c -and (Test-Path $c) -and $c -notmatch 'WindowsApps') { return $c }
    }
    try { $exe = & py -3 -c "import sys;print(sys.executable)" 2>$null; if ($exe) { $w = $exe.Trim() -replace 'python\.exe$', 'pythonw.exe'; if (Test-Path $w) { return $w } } } catch { }
    return $null
}
$Pyw = Find-Pythonw
if (-not $Pyw) {
    Say 'Python 3 is not installed.' Yellow
    if (YesNo 'Install Python 3.13 now (official package, via winget)?') {
        winget install -e --id Python.Python.3.13 --scope user --accept-package-agreements --accept-source-agreements
        Refresh-Path; $Pyw = Find-Pythonw
    }
    if (-not $Pyw) { Say 'Please install Python 3.11+ from https://www.python.org/downloads/ and run setup again.' Red; exit 1 }
}
$Py = $Pyw -replace 'pythonw\.exe$', 'python.exe'
Say "  OK  $Pyw" Green

# --- 2. Chrome --------------------------------------------------------------------------------
Step 2 'Google Chrome'
$chrome = @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe", "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
            "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $chrome) {
    Say 'Chrome is needed (the app opens in its own Chrome window, and your Chrome history shows what you worked on).' Yellow
    if (YesNo 'Install Google Chrome now (via winget)?') { winget install -e --id Google.Chrome --accept-package-agreements --accept-source-agreements }
} else { Say "  OK  $chrome" Green }

# --- 3. Claude Code ---------------------------------------------------------------------------
Step 3 'Claude Code (the AI that reads your mail and writes your brief)'
function Find-Claude {
    foreach ($c in @("$env:USERPROFILE\.local\bin\claude.exe", (Get-Command claude -ErrorAction SilentlyContinue).Source, "$env:APPDATA\npm\claude.cmd")) {
        if ($c -and (Test-Path $c)) { return $c }
    }
    return $null
}
$claude = Find-Claude
if (-not $claude) {
    Say 'Claude Code is not installed.' Yellow
    if (YesNo 'Install it now with the official installer from claude.ai?') {
        Invoke-RestMethod https://claude.ai/install.ps1 | Invoke-Expression
        Refresh-Path; $claude = Find-Claude
    }
    if (-not $claude) { Say 'Install Claude Code (https://docs.claude.com/claude-code), then run setup again.' Red; exit 1 }
}
Say "  OK  $claude" Green

function Test-Claude($prompt, $tools) {
    $cargs = @('-p', '--model', 'haiku', '--output-format', 'json', '--no-session-persistence')
    if ($tools) { $cargs += @('--allowedTools', $tools) }
    try {
        $out = $prompt | & $claude @cargs 2>$null | Out-String
        $j = $out | ConvertFrom-Json
        if ($j.is_error) { return $null } else { return [string]$j.result }
    } catch { return $null }
}
Say '  Checking you are signed in to Claude...'
while (-not (Test-Claude 'Reply with exactly: OK' $null)) {
    Say '  Not signed in yet. A Claude window will open: sign in with your Claude account, then close that window.' Yellow
    Start-Process powershell -ArgumentList '-NoExit', '-Command', "& '$claude'" -Wait
    if (-not (YesNo '  Signed in? Check again')) { Say 'Run setup again after signing in to Claude.' Red; exit 1 }
}
Say '  OK  signed in' Green

# --- 4. Gmail access (read-only, through your Claude account) --------------------------------
Step 4 'Gmail access'
Say '  Checking Claude can read your Gmail (read-only)...'
while ($true) {
    $r = Test-Claude 'Call the Gmail list_labels tool once. If it works reply exactly GMAIL_OK, otherwise reply exactly GMAIL_MISSING.' 'mcp__claude_ai_Gmail__list_labels'
    if ($r -match 'GMAIL_OK') { Say '  OK  Gmail connected' Green; break }
    Say '  Gmail is not connected to your Claude account yet.' Yellow
    Say '  1. Opening https://claude.ai/settings/connectors' Yellow
    Say '  2. Connect "Gmail" (and "Google Calendar" if you want meetings auto-added), using your work Google account.' Yellow
    Start-Process 'https://claude.ai/settings/connectors'
    if (-not (YesNo '  Done? Check again')) { Say '  Skipping: the brief will not include mail until Gmail is connected.' Yellow; break }
}

# --- 5. Your settings -------------------------------------------------------------------------
Step 5 'Your settings'
$cfgPath = Join-Path $Dash 'config.json'
$cfg = if (Test-Path $cfgPath) { Get-Content $cfgPath -Raw | ConvertFrom-Json } else { Get-Content (Join-Path $Dash 'config.example.json') -Raw | ConvertFrom-Json }
$cfg.user_name  = Ask '  Your first name (how Daybrief greets you)' $(if ($cfg.user_name) { $cfg.user_name } else { (Get-Culture).TextInfo.ToTitleCase($env:USERNAME) })
$cfg.user_email = Ask '  Your work email (so your own sent mail is not treated as new)' $cfg.user_email
$vipNow = ($cfg.vip_senders -join ', ')
$vip = Ask '  Important senders, comma separated (manager, key clients) - optional' $vipNow
$cfg.vip_senders = @($vip -split '[,; ]+' | Where-Object { $_ -match '@' })
$cfg.private_paths = @($Dash)
$profiles = Get-ChildItem "$env:LOCALAPPDATA\Google\Chrome\User Data" -Directory -ErrorAction SilentlyContinue |
            Where-Object { $_.Name -eq 'Default' -or $_.Name -like 'Profile *' } | Where-Object { Test-Path (Join-Path $_.FullName 'History') } | ForEach-Object Name
if ($profiles) { $cfg.chrome_profiles = @($profiles) }
[IO.File]::WriteAllText($cfgPath, ($cfg | ConvertTo-Json -Depth 6), (New-Object Text.UTF8Encoding $false))
New-Item -ItemType Directory -Force (Join-Path $Dash 'data'), (Join-Path $Dash 'logs'), (Join-Path $Dash 'output') | Out-Null
Say "  OK  saved $cfgPath" Green

# --- 6. Terminal tracking, startup, EOD, shortcuts --------------------------------------------
Step 6 'Background tracking, startup and shortcuts'
if ((Get-ExecutionPolicy -Scope CurrentUser) -in 'Undefined', 'Restricted') {
    try { Set-ExecutionPolicy -Scope CurrentUser RemoteSigned -Force } catch { }
}
$psLine = ". `"$Dash\hooks\terminal-logger.ps1`"  # Daybrief terminal logger"
foreach ($p in @("$env:USERPROFILE\Documents\WindowsPowerShell\profile.ps1", "$env:USERPROFILE\Documents\PowerShell\profile.ps1")) {
    New-Item -ItemType Directory -Force (Split-Path $p) | Out-Null
    $existing = if (Test-Path $p) { Get-Content $p | Where-Object { $_ -notmatch 'terminal-logger\.ps1' } } else { @() }
    Set-Content -Path $p -Value (@($existing) + $psLine) -Encoding UTF8
}
$bashrc = "$env:USERPROFILE\.bashrc"
$bashDash = ($Dash -replace '\\', '/')
$shLine = "[ -f `"$bashDash/hooks/terminal-logger.sh`" ] && . `"$bashDash/hooks/terminal-logger.sh`"  # Daybrief terminal logger"
$bl = if (Test-Path $bashrc) { Get-Content $bashrc | Where-Object { $_ -notmatch 'terminal-logger\.sh' } } else { @() }
[IO.File]::WriteAllLines($bashrc, [string[]](@($bl) + $shLine), (New-Object Text.UTF8Encoding $false))

$me = "$env:USERDOMAIN\$env:USERNAME"
$principal = New-ScheduledTaskPrincipal -UserId $me -LogonType Interactive -RunLevel Limited
$appSettings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
$eodSettings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 30) -MultipleInstances IgnoreNew
$logon = New-ScheduledTaskTrigger -AtLogOn -User $me; $logon.Delay = 'PT45S'
Register-ScheduledTask -TaskName 'Daybrief - App' -Force -Settings $appSettings -Principal $principal -Trigger $logon `
    -Action (New-ScheduledTaskAction -Execute $Pyw -Argument "`"$Dash\launcher.py`"" -WorkingDirectory $Dash) | Out-Null
Unregister-ScheduledTask -TaskName 'Dashboard - EOD 3.45 AM' -Confirm:$false -ErrorAction SilentlyContinue
Register-ScheduledTask -TaskName 'Daybrief - EOD 3.45 AM' -Force -Settings $eodSettings -Principal $principal -Trigger (New-ScheduledTaskTrigger -Daily -At '3:45 AM') `
    -Action (New-ScheduledTaskAction -Execute $Pyw -Argument "`"$Dash\run.py`" eod" -WorkingDirectory $Dash) | Out-Null

$ws = New-Object -ComObject WScript.Shell
foreach ($dir in @([Environment]::GetFolderPath('Desktop'), "$env:APPDATA\Microsoft\Windows\Start Menu\Programs")) {
    $lnk = $ws.CreateShortcut("$dir\Daybrief.lnk")
    $lnk.TargetPath = $Pyw; $lnk.Arguments = "`"$Dash\launcher.py`""; $lnk.WorkingDirectory = $Dash
    $lnk.IconLocation = "$Dash\app\daybrief.ico,0"; $lnk.Description = 'Daybrief: your live daily brief'; $lnk.Save()
}
Say '  OK  terminal tracking, starts at login, EOD daily at 3:45 AM, Daybrief shortcut on Desktop + Start menu' Green

# --- 7. Launch --------------------------------------------------------------------------------
Step 7 'Starting Daybrief'
Start-ScheduledTask -TaskName 'Daybrief - App'
Say '  Daybrief is opening. Your first brief takes about a minute while it reads your mail.' Green
Write-Host ""
Say 'All set. Tips: press / to talk to Rex, E for your EOD, R to re-plan. Re-run Setup.cmd any time to change settings.' White
