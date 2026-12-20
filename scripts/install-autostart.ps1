# Installe le démarrage automatique de l'autopilote HelPConfig à l'ouverture de session Windows.
# Aucun droit administrateur n'est nécessaire : simple raccourci dans le dossier Démarrage de l'utilisateur.
# Désinstallation : scripts/uninstall-autostart.ps1

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$autopilot = Join-Path $projectRoot 'scripts\autopilot.mjs'
if (-not (Test-Path $autopilot)) { throw "Fichier introuvable : $autopilot" }

$bun = $null
if ($env:FREEBUFF_BUN -and (Test-Path $env:FREEBUFF_BUN)) {
    $bun = $env:FREEBUFF_BUN
} else {
    $cmd = Get-Command bun -ErrorAction SilentlyContinue
    if ($cmd) { $bun = $cmd.Source }
}
if (-not $bun) { throw "Bun introuvable. Lancez ce script depuis l'environnement Freebuff ou installez Bun." }
$bun = (Get-Item $bun).FullName
$projectRoot = (Get-Item $projectRoot).FullName

$startup = [Environment]::GetFolderPath('Startup')
$target = Join-Path $startup 'HelPConfig-autopilot.vbs'
$vbs = @"
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = "$projectRoot"
sh.Run """$bun"" ""$autopilot""", 0, False
"@
Set-Content -Path $target -Value $vbs -Encoding ASCII
Write-Host "Démarrage automatique installé : $target"
Write-Host "L'autopilote se lancera à chaque ouverture de session (log : logs\live.log)."
