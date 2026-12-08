# Dashboard: log each PowerShell command with a timestamp (dot-sourced from your PowerShell profile).
if (-not $global:__DashLoggerLoaded -and (Get-Module -ListAvailable PSReadLine)) {
    $global:__DashLoggerLoaded = $true
    $dashLog = Join-Path (Split-Path $PSScriptRoot -Parent) "data\terminal.jsonl"   # works wherever Daybrief is installed
    $prev = (Get-PSReadLineOption).AddToHistoryHandler
    Set-PSReadLineOption -AddToHistoryHandler ({
        param([string]$line)
        try {
            if ($line.Trim() -and $line -notmatch '(?i)password|passwd|secret|token|apikey|api_key|bearer ') {
                $rec = [ordered]@{ ts = (Get-Date).ToString('o'); shell = 'powershell'; cwd = (Get-Location).Path; cmd = $line } | ConvertTo-Json -Compress
                [IO.File]::AppendAllText($dashLog, $rec + "`n", (New-Object Text.UTF8Encoding $false))
            }
        } catch {}
        if ($prev) { try { return $prev.Invoke($line) } catch {} }
        return $true
    }.GetNewClosure())
}
