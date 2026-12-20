# Retire le démarrage automatique de l'autopilote HelPConfig (raccourci du dossier Démarrage).
$target = Join-Path ([Environment]::GetFolderPath('Startup')) 'HelPConfig-autopilot.vbs'
if (Test-Path $target) {
    Remove-Item -Path $target -Force
    Write-Host "Démarrage automatique retiré : $target"
} else {
    Write-Host "Aucun démarrage automatique installé."
}
