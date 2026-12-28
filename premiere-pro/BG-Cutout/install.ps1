# Installs BG Cutout CEP panel into Premiere Pro 2025 (per-user, no Administrator required).
$ErrorActionPreference = "Stop"

$srcDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$extRoot = Join-Path $env:APPDATA "Adobe\CEP\extensions"
$oldDir = Join-Path $extRoot "com.ben3.bgremover"
$destDir = Join-Path $extRoot "com.editing.bgcutout"

Write-Output "=== Installing BG Cutout CEP Panel ==="
New-Item -ItemType Directory -Path $extRoot -Force | Out-Null

# Remove previous extension ID if upgrading from v1/v2.0
if (Test-Path $oldDir) {
    Remove-Item $oldDir -Recurse -Force
    Write-Output "Removed old panel: $oldDir"
}

if (Test-Path $destDir) {
    Remove-Item $destDir -Recurse -Force
}
New-Item -ItemType Directory -Path $destDir -Force | Out-Null

$items = @("CSXS", "css", "js", "jsx", "index.html")
foreach ($item in $items) {
    $src = Join-Path $srcDir $item
    if (Test-Path $src) {
        Copy-Item -Path $src -Destination $destDir -Recurse -Force
    }
}

Write-Output "Copied extension to: $destDir"

# Enable unsigned local CEP panels for current user (CSXS.12 for Premiere Pro 2024/2025/2026)
$csxsKey = "HKCU:\Software\Adobe\CSXS.12"
if (-not (Test-Path $csxsKey)) {
    New-Item -Path $csxsKey -Force | Out-Null
}
New-ItemProperty -Path $csxsKey -Name "PlayerDebugMode" -Value "1" -PropertyType String -Force | Out-Null
Write-Output "Set HKCU:\Software\Adobe\CSXS.12\PlayerDebugMode = 1"

Write-Output ""
Write-Output "Done! Restart Premiere Pro 2025, then open:"
Write-Output "  Window -> Extensions -> BG Cutout"
