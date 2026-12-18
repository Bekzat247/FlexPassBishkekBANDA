# FlexPass: подготовка этого компьютера к запуску бэкенда (один раз).
# Запуск: двойной щелчок по backend\setup.cmd (или: powershell -ExecutionPolicy Bypass -File backend\setup.ps1)
#  1. Python-пакеты бэкенда в .venv (PyPI)
#  2. PostgreSQL 17 без установки и без прав администратора: архив EDB (официальные сборки для Windows)
#  3. cloudflared (официальный релиз Cloudflare на GitHub) — туннель в интернет
#  4. база flexpass, пароль — случайный, в backend\.env (в git не попадает)
#  5. таблицы и данные: залы, прогноз модели, каталог мест OSM, синтетическая история
# Сайт — отдельный репозиторий flexpass-frontend (там свой npm ci / npm run dev). Бэкенд отдаёт только API.
# Повторный запуск безопасен: что уже готово, пропускается. Программы кладём в папку runtime рядом с репозиторием.
param(
    [string]$Runtime = "",
    [int]$PgPort = 5433
)
$ErrorActionPreference = "Continue"   # коды выхода программ проверяем сами (throw)
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$env:PYTHONIOENCODING = "utf-8"
$env:PYTHONUTF8 = "1"
$Repo = Split-Path $PSScriptRoot -Parent
if (-not $Runtime) { $Runtime = Join-Path (Split-Path $Repo -Parent) "runtime" }
$PgVersion = "17.12"
$PgUrl = "https://sbp.enterprisedb.com/getfile.jsp?fileid=1260827"   # EDB: postgresql-17.12-windows-x64-binaries.zip
$CfUrl = "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe"

# PostgreSQL на Windows не работает, если в пути к его папкам есть русские буквы (initdb падает:
# invalid byte sequence for encoding "UTF8"). Берём короткое имя папки 8.3 — в нём только латиница.
function Get-AsciiPath([string]$path) {
    if ($path -match '^[\x00-\x7F]*$') { return $path }
    $short = (cmd /c "for %I in (""$path"") do @echo %~sI" | Select-Object -Last 1).Trim()
    if ($short -match '^[\x00-\x7F]*$') { return $short }
    throw "В пути $path есть русские буквы, а коротких имён 8.3 нет. Укажите папку латиницей: -Runtime C:\fp-runtime"
}
$Py = Join-Path $Repo ".venv\Scripts\python.exe"
$Secrets = Join-Path $Repo "backend\.secrets"
$EnvFile = Join-Path $Repo "backend\.env"
New-Item -ItemType Directory -Force -Path $Runtime, $Secrets | Out-Null
$RtA = Get-AsciiPath $Runtime                 # та же папка, путь латиницей — для PostgreSQL
$PgBin = Join-Path $RtA "pgsql\bin"
$PgData = Join-Path $RtA "pgdata"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$ProgressPreference = "SilentlyContinue"   # иначе Invoke-WebRequest качает в разы медленнее

# Программы запускаем отдельно от этого окна (через WMI): закрыли окно — сервер работает дальше,
# и окно не ждёт, пока они закончатся. Окна программ скрыты, вывод — в файлы журнала.
function Start-Detached([string]$commandLine, [string]$workDir) {
    $startup = New-CimInstance -ClassName Win32_ProcessStartup -Namespace root/cimv2 -ClientOnly -Property @{ ShowWindow = [UInt16]0 }
    $r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{
        CommandLine = $commandLine; CurrentDirectory = $workDir; ProcessStartupInformation = $startup }
    if ($r.ReturnValue -ne 0) { throw "Не удалось запустить ($($r.ReturnValue)): $commandLine" }
    return $r.ProcessId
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

function Step($text) { Write-Host "`n== $text" -ForegroundColor Cyan }
function NewPassword { -join ((48..57) + (65..90) + (97..122) | Get-Random -Count 24 | ForEach-Object { [char]$_ }) }

Step "1/5 Python-пакеты бэкенда (.venv)"
if (-not (Test-Path $Py)) { python -m venv (Join-Path $Repo ".venv") }
& $Py -m pip install --disable-pip-version-check -q -r (Join-Path $Repo "backend\requirements.txt") -r (Join-Path $Repo "model\requirements.txt")
if ($LASTEXITCODE) { throw "pip install не удался" }

Step "2/5 PostgreSQL $PgVersion (архив EDB, без установки)"
if (-not (Test-Path (Join-Path $PgBin "pg_ctl.exe"))) {
    $zip = Join-Path $Runtime "postgresql-$PgVersion-windows-x64-binaries.zip"
    if (-not (Test-Path $zip)) {
        Write-Host "Скачиваем $PgUrl (около 390 МБ)…"
        Invoke-WebRequest -Uri $PgUrl -OutFile "$zip.part" -UseBasicParsing -ErrorAction Stop
        Move-Item "$zip.part" $zip
    }
    Write-Host "Распаковываем только bin, lib, share…"
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $archive = [IO.Compression.ZipFile]::OpenRead($zip)
    try {
        foreach ($e in $archive.Entries) {
            if ($e.FullName -notmatch '^pgsql/(bin|lib|share)/' -or $e.FullName.EndsWith('/')) { continue }
            $target = Join-Path $Runtime ($e.FullName -replace '/', '\')
            New-Item -ItemType Directory -Force -Path (Split-Path $target) | Out-Null
            [IO.Compression.ZipFileExtensions]::ExtractToFile($e, $target, $true)
        }
    } finally { $archive.Dispose() }
    Remove-Item $zip
}
& (Join-Path $PgBin "postgres.exe") --version

Step "3/5 cloudflared (Cloudflare Tunnel)"
$Cf = Join-Path $Runtime "cloudflared.exe"
if (-not (Test-Path $Cf)) {
    Write-Host "Скачиваем $CfUrl…"
    Invoke-WebRequest -Uri $CfUrl -OutFile "$Cf.part" -UseBasicParsing -ErrorAction Stop
    Move-Item "$Cf.part" $Cf
}
& $Cf --version

Step "4/5 База данных flexpass"
$SuperFile = Join-Path $Secrets "postgres_superuser.txt"
if (-not (Test-Path (Join-Path $PgData "PG_VERSION"))) {
    $super = NewPassword
    $pwfile = Join-Path $RtA "pw.tmp"
    [IO.File]::WriteAllText($pwfile, $super)
    & (Join-Path $PgBin "initdb.exe") -D $PgData -U postgres --pwfile=$pwfile -A scram-sha-256 -E UTF8 --no-locale | Out-Host
    Remove-Item $pwfile
    if ($LASTEXITCODE) { throw "initdb не удался" }
    [IO.File]::WriteAllText($SuperFile, $super)
}
$env:PGPASSWORD = (Get-Content -Raw $SuperFile).Trim()
& (Join-Path $PgBin "pg_ctl.exe") -D $PgData status | Out-Null
if ($LASTEXITCODE) {
    if (Start-Postgres) { throw "PostgreSQL не запустился: смотрите $RtA\postgres.log" }
}
$psql = Join-Path $PgBin "psql.exe"
if (-not (Test-Path $EnvFile)) {
    $pw = NewPassword
    & $psql -h 127.0.0.1 -p $PgPort -U postgres -d postgres -v ON_ERROR_STOP=1 -q -c "CREATE ROLE flexpass LOGIN PASSWORD '$pw'" -c "CREATE DATABASE flexpass OWNER flexpass" -c "CREATE DATABASE flexpass_test OWNER flexpass"
    if ($LASTEXITCODE) { throw "не удалось создать базу" }
    $lines = @(
        "# Создано backend\setup.ps1 $(Get-Date -Format s). Не публикуйте этот файл.",
        "DATABASE_URL=postgresql://flexpass:$pw@127.0.0.1:$PgPort/flexpass",
        "TEST_DATABASE_URL=postgresql://flexpass:$pw@127.0.0.1:$PgPort/flexpass_test",
        "FLEXPASS_RUNTIME=$Runtime",
        "FLEXPASS_PG_PORT=$PgPort"
    )
    [IO.File]::WriteAllLines($EnvFile, $lines)
}
Remove-Item Env:PGPASSWORD

Step "5/5 Таблицы и данные (залы, прогноз модели, каталог мест, синтетическая история)"
Push-Location $Repo
try {
    & $Py backend\manage.py seed --reset
    if ($LASTEXITCODE) { throw "seed не удался" }
    & $Py backend\manage.py export-static | Out-Host
} finally { Pop-Location }

Write-Host "`nГотово. Запуск: backend\start.cmd. Коды доступа залов: backend\.secrets\access_codes.json" -ForegroundColor Green
