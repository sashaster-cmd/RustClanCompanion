# Rust Clan Companion: one-click bootstrap for Windows 11.
# Paste this whole block into PowerShell (no admin needed; UAC prompts come from winget).
# It installs Git and Docker Desktop, clones the project, runs install.ps1 and creates a desktop shortcut.
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$phase2 = @'
$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$root = 'C:\RustClanCompanion'
if (-not (Test-Path (Join-Path $root '.git'))) {
    if (-not (Test-Path $root)) { New-Item -ItemType Directory -Path $root -Force | Out-Null }
    git clone https://github.com/sashaster-cmd/RustClanCompanion.git $root
}
Set-Location $root
powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $root 'scripts\install.ps1')
$desktop = [Environment]::GetFolderPath('Desktop')
$port = 8080
$envFile = Join-Path $root '.env'
if (Test-Path $envFile) {
    $m = [regex]::Match((Get-Content $envFile -Raw), '(?m)^WEB_PORT=(\d+)')
    if ($m.Success) { $port = [int]$m.Groups[1].Value }
}
$wsh = New-Object -ComObject WScript.Shell
$lnk = $wsh.CreateShortcut((Join-Path $desktop 'Rust Clan Companion.lnk'))
$lnk.TargetPath = 'cmd.exe'
$lnk.Arguments = "/c start http://localhost:$port"
$lnk.WorkingDirectory = $root
$lnk.IconLocation = 'shell32.dll,14'
$lnk.Save()
Remove-Item -Path 'C:\RustClanCompanion-phase2.ps1' -Force -ErrorAction SilentlyContinue
'@

function Refresh-Path {
    $env:Path = [System.Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [System.Environment]::GetEnvironmentVariable('Path', 'User')
}

if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    winget install -e --id Git.Git --accept-source-agreements --accept-package-agreements --silent
    Refresh-Path
}

$dockerJustInstalled = $false
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    winget install -e --id Docker.DockerDesktop --accept-source-agreements --accept-package-agreements --silent
    $dockerJustInstalled = $true
    Refresh-Path
}

function Docker-Ready {
    docker info *> $null
    return ($LASTEXITCODE -eq 0)
}

$exe = Join-Path $env:ProgramFiles 'Docker\Docker\Docker Desktop.exe'
if (-not (Docker-Ready)) {
    if (Test-Path $exe) { Start-Process $exe | Out-Null }
    for ($i = 0; $i -lt 60; $i++) {
        if (Docker-Ready) { break }
        Start-Sleep -Seconds 2
    }
}

if (-not (Docker-Ready)) {
    $phase2Path = 'C:\RustClanCompanion-phase2.ps1'
    Set-Content -Path $phase2Path -Value $phase2 -Encoding UTF8
    $runOnce = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\RunOnce'
    if (-not (Test-Path $runOnce)) { New-Item -Path $runOnce -Force | Out-Null }
    $cmd = "powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$phase2Path`""
    Set-ItemProperty -Path $runOnce -Name 'RustClanCompanionSetup' -Value $cmd
    Write-Host 'Docker Desktop установлен. Нужна перезагрузка.' -ForegroundColor Yellow
    Write-Host 'Компьютер перезагрузится через 10 секунд. После входа установка продолжится автоматически.' -ForegroundColor Yellow
    Start-Sleep -Seconds 10
    Restart-Computer -Force
    exit
}

Invoke-Expression $phase2
Write-Host 'Готово. Ярлык «Rust Clan Companion» создан на рабочем столе.' -ForegroundColor Green