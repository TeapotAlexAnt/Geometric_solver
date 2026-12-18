$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

# Явно выбираем MSYS/Git bash (минуя WSL-шим в C:\Windows\System32\bash.exe).
# PATH НЕ трогаем, чтобы C:\Program Files\CMake\bin остался раньше msys-cmake.
$msysBash = "C:\msys64\usr\bin\bash.exe"
if (-not (Test-Path $msysBash)) {
    $msysBash = "C:\Program Files\Git\bin\bash.exe"
}
if (-not (Test-Path $msysBash)) {
    throw "MSYS2 или Git Bash не найден."
}
$env:GEOM_BASH = $msysBash

$vitePath = "node_modules\.bin\vite.cmd"
$lockFile = "package-lock.json"
$installedLock = "node_modules\.package-lock.json"

$needInstall = -not (Test-Path $vitePath) -or `
               -not (Test-Path $installedLock) -or `
               ((Get-Item $lockFile).LastWriteTime -gt (Get-Item $installedLock).LastWriteTime)

if ($needInstall) {
    npm ci
}

npm run dev -- @args