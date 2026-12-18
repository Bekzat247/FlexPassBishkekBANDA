# FlexPass: запустить PostgreSQL, бэкенд (FastAPI) и Cloudflare Tunnel на этом компьютере.
# Запуск: двойной щелчок по backend\start.cmd. Остановить: backend\stop.cmd.
# API: http://127.0.0.1:8000 (документация: /docs) — и адрес туннеля https://….trycloudflare.com (он новый при каждом запуске).
# Сайт — отдельный репозиторий flexpass-frontend: в его .env.local VITE_API_URL — один из этих адресов.
# Если бэкенд уже работает, скрипт ничего не перезапускает: проверяет туннель (жив ли его процесс из runtime\pids.txt
# и открывается ли его адрес снаружи) и, если туннель не работает, запускает только его. При каждом запуске — резервная копия базы в runtime\backups\.
param([int]$Port = 8000, [switch]$NoTunnel)
$ErrorActionPreference = "Continue"   # коды выхода программ проверяем сами (throw)
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$env:PYTHONIOENCODING = "utf-8"
$env:PYTHONUTF8 = "1"
$Repo = Split-Path $PSScriptRoot -Parent
$EnvFile = Join-Path $Repo "backend\.env"
if (-not (Test-Path $EnvFile)) { throw "Нет backend\.env — сначала backend\setup.cmd" }
$cfg = @{}
foreach ($line in Get-Content -Encoding UTF8 $EnvFile) { if ($line -match '^\s*([A-Z_]+)=(.*)$') { $cfg[$Matches[1]] = $Matches[2].Trim() } }

# PostgreSQL на Windows не работает, если в пути к его папкам есть русские буквы (initdb падает:
# invalid byte sequence for encoding "UTF8"). Берём короткое имя папки 8.3 — в нём только латиница.
function Get-AsciiPath([string]$path) {
    if ($path -match '^[\x00-\x7F]*$') { return $path }
    $short = (cmd /c "for %I in (""$path"") do @echo %~sI" | Select-Object -Last 1).Trim()
    if ($short -match '^[\x00-\x7F]*$') { return $short }
    throw "В пути $path есть русские буквы, а коротких имён 8.3 нет. Укажите папку латиницей: -Runtime C:\fp-runtime"
}
$Runtime = $cfg["FLEXPASS_RUNTIME"]
$PgPort = $cfg["FLEXPASS_PG_PORT"]
$RtA = Get-AsciiPath $Runtime
$PgBin = Join-Path $RtA "pgsql\bin"
$PgData = Join-Path $RtA "pgdata"
$Py = Join-Path $Repo ".venv\Scripts\python.exe"
$Pids = Join-Path $Runtime "pids.txt"
$TunnelUrlFile = Join-Path $Runtime "tunnel_url.txt"

# Программы запускаем отдельно от этого окна (через WMI): закрыли окно — сервер работает дальше,
# и окно не ждёт, пока они закончатся. Окна программ скрыты, вывод — в файлы журнала.
function Start-Detached([string]$commandLine, [string]$workDir) {
    $startup = New-CimInstance -ClassName Win32_ProcessStartup -Namespace root/cimv2 -ClientOnly -Property @{ ShowWindow = [UInt16]0 }
    $r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{
        CommandLine = $commandLine; CurrentDirectory = $workDir; ProcessStartupInformation = $startup }
    if ($r.ReturnValue -ne 0) { throw "Не удалось запустить ($($r.ReturnValue)): $commandLine" }
    return $r.ProcessId
}

# pids.txt: строки «api=PID» и «tunnel=PID» (PID окна cmd, внутри него python или cloudflared)
function Get-SavedPid([string]$name) {
    if (-not (Test-Path $Pids)) { return $null }
    foreach ($line in Get-Content $Pids) { if ($line -match "^$name=(\d+)$") { return [int]$Matches[1] } }
    return $null
}
function Set-SavedPid([string]$name, [int]$id) {
    $lines = @()
    if (Test-Path $Pids) { $lines = @(Get-Content $Pids | Where-Object { $_ -notmatch "^$name=" }) }
    Set-Content $Pids (@($lines) + "$name=$id")
}
# Жива ли программа: окно cmd из pids.txt существует и внутри него работает нужная программа.
# (Только номер процесса проверять мало: после перезагрузки Windows может отдать его другой программе.)
function Test-Running([string]$name, [string]$exe) {
    $id = Get-SavedPid $name
    if (-not $id) { return $false }
    $child = Get-CimInstance Win32_Process -Filter "Name = '$exe' AND ParentProcessId = $id" -ErrorAction SilentlyContinue
    return [bool]$child
}

function Start-Postgres {
    $pgctl = Join-Path $PgBin "pg_ctl.exe"
    $log = Join-Path $RtA "postgres.log"
    $null = Start-Detached "`"$pgctl`" -D `"$PgData`" -l `"$log`" -o `"-p $PgPort -c listen_addresses=localhost`" start" $RtA
    foreach ($i in 1..30) {
        Start-Sleep -Seconds 1
        & $pgctl -D $PgData status | Out-Null
        if (-not $LASTEXITCODE) { Write-Host "PostgreSQL запущен (порт $PgPort)"; return 0 }
    }
    return 1
}

# Открывается ли адрес туннеля снаружи. Бывает, что cloudflared ещё работает, а Cloudflare адрес уже удалил
# (quick tunnel без аккаунта): тогда процесс жив, но API по этому адресу не открывается. 3 попытки по 10 секунд.
function Test-TunnelUrl {
    if (-not (Test-Path $TunnelUrlFile)) { return $false }
    $root = ((Get-Content $TunnelUrlFile | Select-Object -First 1) -replace '/flexpass-bishkek/?$', '').Trim()   # старый формат файла — с /flexpass-bishkek/
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    foreach ($i in 1..3) {
        try { $h = Invoke-RestMethod "$root/api/health" -TimeoutSec 10; if ($h.ok) { return $true } } catch { }
        Start-Sleep -Seconds 2
    }
    return $false
}
# Остановить старый туннель (окно cmd из pids.txt и cloudflared внутри) — только если там правда cloudflared
function Stop-Tunnel {
    $id = Get-SavedPid "tunnel"
    if ($id -and (Test-Running "tunnel" "cloudflared.exe")) { taskkill /PID $id /T /F | Out-Null }
}

# Cloudflare Tunnel (quick tunnel: без аккаунта, адрес новый при каждом запуске)
function Start-Tunnel {
    $log = Join-Path $Runtime "tunnel.log"
    if (Test-Path $log) { Remove-Item $log }
    $cf = Join-Path $Runtime "cloudflared.exe"
    $cfPid = Start-Detached "cmd.exe /s /c `"`"$cf`" tunnel --no-autoupdate --url http://127.0.0.1:$Port > `"$log`" 2>&1`"" $Runtime
    Set-SavedPid "tunnel" $cfPid
    $url = $null
    foreach ($i in 1..60) {
        Start-Sleep -Seconds 1
        if (Test-Path $log) {
            $m = Select-String -Path $log -Pattern 'https://(?!api\.)[a-z0-9-]+\.trycloudflare\.com' | Select-Object -First 1
            if ($m) { $url = $m.Matches[0].Value; break }
        }
    }
    if ($url) {
        Set-Content $TunnelUrlFile $url
        Write-Host "API через туннель (НОВЫЙ адрес): $url" -ForegroundColor Green
        Write-Host "Сайт с этим сервером: в flexpass-frontend\.env.local — VITE_API_URL=$url (или ссылка сайта с ?api=$url)"
    } else {
        Write-Warning "Адрес туннеля не появился за 60 секунд: смотрите $log"
    }
}

# 0. Бэкенд уже работает?
$apiUp = $false
try { $h = Invoke-RestMethod "http://127.0.0.1:$Port/api/health" -TimeoutSec 2; $apiUp = [bool]$h.ok } catch { }

# 1. PostgreSQL
& (Join-Path $PgBin "pg_ctl.exe") -D $PgData status | Out-Null
if ($LASTEXITCODE) {
    if (Start-Postgres) { throw "PostgreSQL не запустился: смотрите $RtA\postgres.log" }
}

# 2. Резервная копия базы при каждом запуске (runtime\backups\, 7 последних). Не получилось — предупреждаем и работаем дальше.
$out = & $Py (Join-Path $Repo "backend\manage.py") backup 2>&1
if ($LASTEXITCODE) { Write-Warning "Резервная копия базы не сделана: $out" } else { Write-Host $out }

# 3. Бэкенд (uvicorn), только на этом компьютере: 127.0.0.1
if ($apiUp) {
    Write-Host "Бэкенд уже работает: http://127.0.0.1:$Port (перезапуск: backend\stop.cmd, потом backend\start.cmd)" -ForegroundColor Yellow
} else {
    $apiLog = Join-Path $Runtime "api.log"
    $apiPid = Start-Detached "cmd.exe /s /c `"`"$Py`" -X utf8 backend\manage.py serve --port $Port > `"$apiLog`" 2>&1`"" $Repo
    Set-SavedPid "api" $apiPid
    $ok = $false
    foreach ($i in 1..40) {
        Start-Sleep -Seconds 1
        try { $h = Invoke-RestMethod "http://127.0.0.1:$Port/api/health" -TimeoutSec 2; $ok = $h.ok; break } catch { }
    }
    if (-not $ok) { throw "Бэкенд не ответил: смотрите $apiLog" }
    Write-Host "Бэкенд (API): http://127.0.0.1:$Port  (проверка: /api/health, документация: /docs)" -ForegroundColor Green
}

# 4. Туннель: работает и адрес открывается — показываем его; иначе запускаем только туннель (адрес будет новый)
if (-not $NoTunnel) {
    $running = Test-Running "tunnel" "cloudflared.exe"
    if ($running -and (Test-TunnelUrl)) {
        Write-Host "Туннель работает: $(Get-Content $TunnelUrlFile)" -ForegroundColor Green
    } else {
        if (Test-Path $TunnelUrlFile) { Write-Host "Туннель не работает (старый адрес $(Get-Content $TunnelUrlFile) больше не откроется) — запускаю новый." -ForegroundColor Yellow }
        if ($running) { Stop-Tunnel }
        Start-Tunnel
    }
}
