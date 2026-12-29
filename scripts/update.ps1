# Rust Clan Companion: обновление на Windows 11.
# Что делает: git pull (если папка — git-репозиторий), пересборка и перезапуск
# изменившихся контейнеров, очистка старых образов. Данные в томах Docker сохраняются.
# Запуск: powershell -ExecutionPolicy Bypass -File scripts\update.ps1
# Обычно запускается сам по задаче Планировщика Windows (её ставит install.ps1).

#Requires -Version 5.1

$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$log = Join-Path $root 'update.log'

function Write-Log([string]$text) {
  $line = '[{0}] {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $text
  Add-Content -Path $log -Value $line -Encoding UTF8
  Write-Host $line
}

Write-Log '--- Старт обновления ---'

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
  Write-Log 'Docker не найден. Обновление остановлено.'
  exit 1
}

# 1. Исходники: если папка лежит в git-репозитории — подтягиваем изменения.
$isGit = $false
if (Get-Command git -ErrorAction SilentlyContinue) {
  git rev-parse --is-inside-work-tree *> $null
  if ($LASTEXITCODE -eq 0) { $isGit = $true }
}
if ($isGit) {
  git rev-parse --abbrev-ref --symbolic-full-name '@{u}' *> $null
  if ($LASTEXITCODE -ne 0) {
    Write-Log 'У ветки нет upstream: git pull пропущен. Настрой ветку: git branch --set-upstream-to=origin/main'
  } else {
    git pull --ff-only 2>&1 | ForEach-Object { Write-Log "$_" }
    if ($LASTEXITCODE -ne 0) {
      Write-Log 'git pull не удался (локальные правки или нет связи). Файлы не тронуты, обновление остановлено.'
      exit 1
    }
  }
} else {
  Write-Log 'Папка не git-репозиторий: git pull пропущен, собираю то, что лежит на диске.'
}

# 2. Базовые образы (postgres, redis). Ошибки сети не мешают обновлению.
docker compose pull --ignore-buildable 2>&1 | ForEach-Object { Write-Log "$_" }

# 3. Пересборка и перезапуск только изменившихся сервисов.
docker compose up -d --build --remove-orphans 2>&1 | ForEach-Object { Write-Log "$_" }
if ($LASTEXITCODE -ne 0) {
  Write-Log 'docker compose up завершился с ошибкой. Смотри строки выше и `docker compose logs server`.'
  exit 1
}

# 4. Чистим старые образы, чтобы диск не рос.
docker image prune -f 2>&1 | ForEach-Object { Write-Log "$_" }

Write-Log '--- Обновление завершено ---'
exit 0
