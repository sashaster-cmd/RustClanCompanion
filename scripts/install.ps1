# Rust Clan Companion: установка на Windows 11 одним запуском.
# Что делает: проверяет Docker Desktop, создаёт .env со случайными секретами,
# собирает и запускает контейнеры, включает ежедневное автообновление.
# Запуск (PowerShell):
#   powershell -ExecutionPolicy Bypass -File scripts\install.ps1
# Повторный запуск безопасен: данные в томах Docker сохраняются.

#Requires -Version 5.1
[CmdletBinding()]
param(
  # Не регистрировать задачу автообновления в Планировщике Windows.
  [switch]$NoAutoUpdate,
  # Порт веб-интерфейса. 0 — оставить как в .env (по умолчанию 8080).
  [int]$WebPort = 0
)

$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

function Fail([string]$message) {
  Write-Host ''
  Write-Host "[ОШИБКА] $message" -ForegroundColor Red
  exit 1
}

function Test-Docker {
  docker info *> $null
  return ($LASTEXITCODE -eq 0)
}

Write-Host '=== Rust Clan Companion: установка ===' -ForegroundColor Cyan

# ---------- 1. Docker Desktop ----------
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
  $winget = Get-Command winget -ErrorAction SilentlyContinue
  if (-not $winget) {
    Fail 'Docker Desktop не найден. Установи его с https://www.docker.com/products/docker-desktop/ , перезагрузи компьютер и запусти скрипт снова.'
  }
  Write-Host 'Docker Desktop не найден. Устанавливаю через winget (это может занять несколько минут)…'
  winget install -e --id Docker.DockerDesktop --accept-source-agreements --accept-package-agreements
  if ($LASTEXITCODE -ne 0) {
    Fail 'winget не смог установить Docker Desktop. Поставь его вручную с https://www.docker.com/products/docker-desktop/ и запусти скрипт снова.'
  }
  Write-Host ''
  Write-Host 'Docker Desktop установлен. Скорее всего, нужна перезагрузка.' -ForegroundColor Yellow
  Write-Host 'После перезагрузки запусти Docker Desktop, дождись надписи «Engine running» и запусти этот скрипт ещё раз.' -ForegroundColor Yellow
  exit 0
}

if (-not (Test-Docker)) {
  $exe = Join-Path $env:ProgramFiles 'Docker\Docker\Docker Desktop.exe'
  if (Test-Path $exe) {
    Write-Host 'Docker не запущен. Открываю Docker Desktop…'
    Start-Process $exe | Out-Null
  } else {
    Fail 'Docker не отвечает. Открой Docker Desktop, дождись «Engine running» и запусти скрипт снова.'
  }
  Write-Host 'Жду запуск Docker (до 3 минут)…'
  for ($i = 0; $i -lt 90; $i++) {
    if (Test-Docker) { break }
    Start-Sleep -Seconds 2
  }
  if (-not (Test-Docker)) {
    Fail 'Docker так и не запустился. Открой Docker Desktop, дождись «Engine running» и запусти скрипт снова.'
  }
}

docker compose version *> $null
if ($LASTEXITCODE -ne 0) {
  Fail 'В Docker нет команды compose. Обнови Docker Desktop до свежей версии.'
}

# ---------- 2. Файл .env ----------
$envFile = Join-Path $root '.env'
if (-not (Test-Path $envFile)) {
  $envExample = Join-Path $root '.env.example'
  if (-not (Test-Path $envExample)) { Fail 'Не найден .env.example. Скачай проект заново.' }
  $content = [System.IO.File]::ReadAllText($envExample, [System.Text.Encoding]::UTF8)

  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  $secretBytes = New-Object byte[] 32
  $rng.GetBytes($secretBytes)
  $jwtSecret = -join ($secretBytes | ForEach-Object { $_.ToString('x2') })
  $dbBytes = New-Object byte[] 16
  $rng.GetBytes($dbBytes)
  $dbPassword = -join ($dbBytes | ForEach-Object { $_.ToString('x2') })
  $rng.Dispose()

  $content = [regex]::Replace($content, '(?m)^JWT_SECRET=.*$', "JWT_SECRET=$jwtSecret")
  $content = [regex]::Replace($content, '(?m)^POSTGRES_PASSWORD=.*$', "POSTGRES_PASSWORD=$dbPassword")
  # Пароль в DATABASE_URL для локальной разработки — тот же, что у базы.
  $content = [regex]::Replace($content, '(?m)^DATABASE_URL=.*$', "DATABASE_URL=postgres://rustclan:$dbPassword@localhost:5432/rustclan")
  [System.IO.File]::WriteAllText($envFile, $content, $utf8NoBom)
  Write-Host 'Создан .env со случайными JWT_SECRET и паролем базы.'
} else {
  Write-Host '.env уже есть — оставляю как есть.'
}

if ($WebPort -gt 0) {
  $content = [System.IO.File]::ReadAllText($envFile, [System.Text.Encoding]::UTF8)
  if ($content -match '(?m)^WEB_PORT=') {
    $content = [regex]::Replace($content, '(?m)^WEB_PORT=.*$', "WEB_PORT=$WebPort")
  } else {
    $content = $content.TrimEnd() + "`r`nWEB_PORT=$WebPort`r`n"
  }
  [System.IO.File]::WriteAllText($envFile, $content, $utf8NoBom)
  Write-Host "Порт веб-интерфейса: $WebPort"
}

$port = 8080
$content = [System.IO.File]::ReadAllText($envFile, [System.Text.Encoding]::UTF8)
$m = [regex]::Match($content, '(?m)^WEB_PORT=(\d+)')
if ($m.Success) { $port = [int]$m.Groups[1].Value }

# ---------- 3. Сборка и запуск ----------
Write-Host 'Собираю образы и запускаю контейнеры (первый раз это 2–5 минут)…'
docker compose up -d --build --remove-orphans
if ($LASTEXITCODE -ne 0) {
  Fail 'docker compose up завершился с ошибкой. Покажи текст выше или проверь `docker compose logs server`.'
}

$url = "http://localhost:$port"
Write-Host "Жду ответ приложения на $url…"
$ready = $false
for ($i = 0; $i -lt 60; $i++) {
  try {
    $res = Invoke-WebRequest -Uri "$url/api/health" -UseBasicParsing -TimeoutSec 3
    if ($res.StatusCode -eq 200) { $ready = $true; break }
  } catch {
    Start-Sleep -Seconds 2
  }
}
if (-not $ready) {
  Write-Host 'Приложение пока не ответило, но контейнеры запущены. Проверь: docker compose logs -f server' -ForegroundColor Yellow
}

# ---------- 4. Автообновление ----------
if (-not $NoAutoUpdate) {
  $updateScript = Join-Path $PSScriptRoot 'update.ps1'
  $taskName = 'RustClanCompanion-AutoUpdate'
  try {
    $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$updateScript`""
    $trigger = New-ScheduledTaskTrigger -Daily -At 05:00
    Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Description 'Rust Clan Companion: ежедневное обновление (git pull + пересборка контейнеров)' -Force | Out-Null
    Write-Host "Автообновление включено: задача «$taskName», каждый день в 05:00." -ForegroundColor Green
  } catch {
    Write-Host "Автообновление включить не удалось: $($_.Exception.Message)" -ForegroundColor Yellow
    Write-Host "Обновляй вручную: powershell -ExecutionPolicy Bypass -File scripts\update.ps1"
    Write-Host 'Или запусти установку от имени администратора, чтобы включить задачу.'
  }
} else {
  Write-Host 'Автообновление не включаю (-NoAutoUpdate).'
}

# ---------- 5. Ярлык на рабочем столе ----------
$desktop = [Environment]::GetFolderPath('Desktop')
$wsh = New-Object -ComObject WScript.Shell
$lnk = $wsh.CreateShortcut((Join-Path $desktop 'Rust Clan Companion.lnk'))
$lnk.TargetPath = 'cmd.exe'
$lnk.Arguments = "/c start $url"
$lnk.WorkingDirectory = $root
$lnk.IconLocation = 'shell32.dll,14'
$lnk.Save()
Write-Host 'Ярлык «Rust Clan Companion» создан на рабочем столе.' -ForegroundColor Green

Write-Host ''
Write-Host 'Готово!' -ForegroundColor Green
Write-Host "Открой в браузере: $url"
Write-Host 'Первый вход: создай администратора клана прямо на странице.'
Write-Host ''
Write-Host 'Полезные команды:'
Write-Host '  Логи:        docker compose logs -f server worker'
Write-Host '  Остановить:  docker compose down'
Write-Host '  Запустить:   docker compose up -d'
Write-Host '  Обновить:    powershell -ExecutionPolicy Bypass -File scripts\update.ps1'

if ($ready) {
  try { Start-Process $url } catch { }
}
