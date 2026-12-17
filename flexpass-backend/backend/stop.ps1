# FlexPass: остановить туннель, бэкенд и PostgreSQL, которые запустил backend\start.cmd.
$ErrorActionPreference = "Continue"
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$Repo = Split-Path $PSScriptRoot -Parent
$cfg = @{}
foreach ($line in Get-Content -Encoding UTF8 (Join-Path $Repo "backend\.env")) { if ($line -match '^\s*([A-Z_]+)=(.*)$') { $cfg[$Matches[1]] = $Matches[2].Trim() } }

# PostgreSQL на Windows не работает, если в пути к его папкам есть русские буквы (initdb падает:
# invalid byte sequence for encoding "UTF8"). Берём короткое имя папки 8.3 — в нём только латиница.
function Get-AsciiPath([string]$path) {
    if ($path -match '^[\x00-\x7F]*$') { return $path }
    $short = (cmd /c "for %I in (""$path"") do @echo %~sI" | Select-Object -Last 1).Trim()
    if ($short -match '^[\x00-\x7F]*$') { return $short }
    throw "В пути $path есть русские буквы, а коротких имён 8.3 нет. Укажите папку латиницей: -Runtime C:\fp-runtime"
}
$Runtime = $cfg["FLEXPASS_RUNTIME"]
$RtA = Get-AsciiPath $Runtime
$Pids = Join-Path $Runtime "pids.txt"
if (Test-Path $Pids) {
    foreach ($line in Get-Content $Pids) {
        $name, $id = $line -split '='
        # PID — окно cmd, внутри него python или cloudflared: останавливаем всё дерево
        if (Get-Process -Id $id -ErrorAction SilentlyContinue) { taskkill /PID $id /T /F | Out-Null; Write-Host "остановлен: $name (PID $id)" }
    }
    Remove-Item $Pids
}
& (Join-Path $RtA "pgsql\bin\pg_ctl.exe") -D (Join-Path $RtA "pgdata") -m fast stop
