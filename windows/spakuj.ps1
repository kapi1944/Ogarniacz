[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidatePattern('^\d+\.\d+\.\d+$')][string]$Wersja,
    [switch]$Podpisz,
    [switch]$BezOdtwarzania
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
$katalog = Join-Path $PSScriptRoot '../artifacts/windows' | Resolve-Path -ErrorAction SilentlyContinue
if (!$katalog) {
    $katalog = (New-Item -ItemType Directory -Force (Join-Path $PSScriptRoot '../artifacts/windows')).FullName
}
$aplikacja = Join-Path $katalog 'app'
$projekt = Join-Path $PSScriptRoot 'Ogarniacz.Desktop/Ogarniacz.Desktop.csproj'
$skrypt = Join-Path $PSScriptRoot 'authenticode.ps1'
# Każdy build zaczyna od pustego katalogu aplikacji i bez poprzedniego Setup, aby Inno nie spakował nieaktualnych składników.
foreach ($artefakt in @($aplikacja, (Join-Path $katalog "Ogarniacz-$Wersja-Setup.exe"), (Join-Path $katalog "Ogarniacz-$Wersja-Setup.exe.sha256"))) {
    if (Test-Path -LiteralPath $artefakt) { Remove-Item -LiteralPath $artefakt -Recurse -Force }
}
$dllWewnatrz = (!$Podpisz).ToString().ToLowerInvariant()
$parametry = @('-c', 'Release', '-r', 'win-x64', '--self-contained', 'true', '-p:PublishSingleFile=true',
    "-p:IncludeNativeLibrariesForSelfExtract=$dllWewnatrz", "-p:Version=$Wersja", '-o', $aplikacja)
if ($Podpisz) {
    $parametry += '-p:PodpiszAuthenticode=true'
}
if ($BezOdtwarzania) { $parametry += '--no-restore' }
& dotnet publish $projekt @parametry
if ($LASTEXITCODE -ne 0) { throw 'dotnet publish nie powiódł się.' }
$produkt = (Get-Item -LiteralPath (Join-Path $aplikacja 'Ogarniacz.Desktop.exe')).VersionInfo.ProductVersion.Split('+')[0].Trim()
if ($produkt -ne $Wersja) { throw 'Niezgodna wersja aplikacji Windows.' }
if ($env:STAN_WYDANIA) {
    & node (Join-Path $PSScriptRoot '../scripts/platform-release.mjs') metadane $aplikacja
    if ($LASTEXITCODE -ne 0) { throw 'Brak metadanych Windows.' }
}

$kompilator = Join-Path ([Environment]::GetFolderPath('ProgramFilesX86')) 'Inno Setup 6/ISCC.exe'
$opcje = @("/DAppVersion=$Wersja")
if ($Podpisz) {
    & $skrypt -Tryb Publikacja -Sciezka $aplikacja
    # Inno może ponownie użyć poprzednio podpisanego deinstalatora. Każdy build ma osobny katalog.
    $katalogDeinstalatora = Join-Path $katalog ('deinstalator-' + [guid]::NewGuid())
    New-Item -ItemType Directory -Path $katalogDeinstalatora | Out-Null
    $cytowanySkrypt = $skrypt.Replace('$', '$$')
    $polecenie = 'pwsh.exe -NoProfile -NonInteractive -File $q' + $cytowanySkrypt + '$q -Tryb Podpisz -Sciezka $f'
    $opcje += @("/DKatalogDeinstalatora=$katalogDeinstalatora", "/SOgarniacz=$polecenie")
}
& $kompilator @opcje (Join-Path $PSScriptRoot 'installer.iss')
if ($LASTEXITCODE -ne 0) { throw 'Kompilacja instalatora Inno Setup nie powiodła się.' }
$instalator = Get-Item -LiteralPath (Join-Path $katalog "Ogarniacz-$Wersja-Setup.exe")
if ($instalator.VersionInfo.ProductVersion.Trim() -ne $Wersja) { throw 'Niezgodna wersja instalatora Windows.' }
if ($Podpisz) { & $skrypt -Tryb Sprawdz -Sciezka $instalator.FullName }
$suma = (Get-FileHash -LiteralPath $instalator.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
"$suma  $($instalator.Name)" | Set-Content -LiteralPath "$($instalator.FullName).sha256" -Encoding ascii
