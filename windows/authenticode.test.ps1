[CmdletBinding()]
param([string]$NiepodpisanyInstalator)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
$skrypt = Join-Path $PSScriptRoot 'authenticode.ps1'
$sdk = Join-Path ([Environment]::GetFolderPath('ProgramFilesX86')) 'Windows Kits/10/bin'
$narzedzie = Get-ChildItem -LiteralPath $sdk -Directory |
    Where-Object Name -Match '^\d+\.\d+\.\d+\.\d+$' |
    Sort-Object { [version]$_.Name } -Descending |
    ForEach-Object { Join-Path $_.FullName 'x64/signtool.exe' } |
    Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
if (!$narzedzie) { throw 'Brak SignTool i próbki z Windows SDK.' }
$probka = Join-Path (Split-Path -Parent $narzedzie) 'accevent.exe'
$katalog = (New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ('authenticode-' + [guid]::NewGuid()))).FullName
$podmiotPrzed = $env:WINDOWS_SIGN_SUBJECT
$odciskPrzed = $env:WINDOWS_AUTHENTICODE_CERT_SHA256

function Oczekuj-Odrzucenia([string]$Plik, [string]$Powod) {
    try { & $skrypt -Tryb Sprawdz -Sciezka $Plik }
    catch {
        if ($_.Exception.Message -notmatch $Powod) { throw }
        Write-Host "Odrzucono $([IO.Path]::GetFileName($Plik)): $($_.Exception.Message)"
        return
    }
    throw "Nie odrzucono próbki $Plik."
}

try {
    $certyfikat = (Get-AuthenticodeSignature -LiteralPath $probka).SignerCertificate
    $env:WINDOWS_SIGN_SUBJECT = $certyfikat.Subject
    $env:WINDOWS_AUTHENTICODE_CERT_SHA256 = $certyfikat.GetCertHashString('SHA256')
    & $skrypt -Tryb Sprawdz -Sciezka $probka

    $obcy = Join-Path $katalog 'obcy-wydawca.exe'
    Copy-Item -LiteralPath $probka -Destination $obcy
    $env:WINDOWS_AUTHENTICODE_CERT_SHA256 = '0' * 64
    Oczekuj-Odrzucenia $obcy 'odcisk certyfikatu'
    $env:WINDOWS_AUTHENTICODE_CERT_SHA256 = $certyfikat.GetCertHashString('SHA256')

    $bezCzasu = Join-Path $katalog 'bez-znacznika.exe'
    Copy-Item -LiteralPath $probka -Destination $bezCzasu
    & $narzedzie remove /u $bezCzasu
    if ($LASTEXITCODE -ne 0) { throw 'Nie udało się przygotować próbki bez znacznika.' }
    if ((Get-AuthenticodeSignature -LiteralPath $bezCzasu).TimeStamperCertificate) { throw 'Znacznik nadal obecny.' }
    # Przy wygasłym certyfikacie usunięcie znacznika unieważnia również podpis według Windows.
    Oczekuj-Odrzucenia $bezCzasu 'Brak znacznika czasu|Brak ważnego osadzonego Authenticode'

    $bezPodpisu = Join-Path $katalog 'bez-podpisu.exe'
    Copy-Item -LiteralPath $probka -Destination $bezPodpisu
    & $narzedzie remove /s $bezPodpisu
    if ($LASTEXITCODE -ne 0) { throw 'Nie udało się przygotować próbki bez podpisu.' }
    Oczekuj-Odrzucenia $bezPodpisu 'NotSigned'

    $zmieniony = Join-Path $katalog 'zmienione-bajty.exe'
    Copy-Item -LiteralPath $probka -Destination $zmieniony
    $strumien = [IO.File]::Open($zmieniony, 'Open', 'ReadWrite')
    try {
        $pe = [Reflection.PortableExecutable.PEReader]::new(
            $strumien, [Reflection.PortableExecutable.PEStreamOptions]::LeaveOpen)
        try { $pozycja = $pe.PEHeaders.SectionHeaders[0].PointerToRawData }
        finally { $pe.Dispose() }
        $strumien.Position = $pozycja
        $znak = $strumien.ReadByte()
        $strumien.Position = $pozycja
        $strumien.WriteByte([byte]($znak -bxor 1))
    } finally { $strumien.Dispose() }
    Oczekuj-Odrzucenia $zmieniony 'HashMismatch'

    $niezaufany = Join-Path $katalog 'niezaufany.exe'
    $pfx = Join-Path $katalog 'testowy.pfx'
    Copy-Item -LiteralPath $bezPodpisu -Destination $niezaufany
    $klucz = [Security.Cryptography.RSA]::Create(2048)
    try {
        $zadanie = [Security.Cryptography.X509Certificates.CertificateRequest]::new(
            'CN=Ogarniacz Authenticode test', $klucz, [Security.Cryptography.HashAlgorithmName]::SHA256,
            [Security.Cryptography.RSASignaturePadding]::Pkcs1)
        $eku = [Security.Cryptography.OidCollection]::new()
        $null = $eku.Add([Security.Cryptography.Oid]::new('1.3.6.1.5.5.7.3.3'))
        $zadanie.CertificateExtensions.Add(
            [Security.Cryptography.X509Certificates.X509EnhancedKeyUsageExtension]::new($eku, $false))
        $chwila = [DateTimeOffset]::UtcNow
        $certyfikatTestowy = $zadanie.CreateSelfSigned($chwila.AddMinutes(-5), $chwila.AddHours(1))
        try { [IO.File]::WriteAllBytes($pfx, $certyfikatTestowy.Export('Pfx', 'jednorazowy-test')) }
        finally { $certyfikatTestowy.Dispose() }
    } finally { $klucz.Dispose() }
    & $narzedzie sign /fd SHA256 /f $pfx /p jednorazowy-test $niezaufany
    if ($LASTEXITCODE -ne 0) { throw 'Nie udało się przygotować próbki z niezaufanym certyfikatem.' }
    Oczekuj-Odrzucenia $niezaufany 'Brak ważnego osadzonego Authenticode'

    if ($NiepodpisanyInstalator) {
        $instalator = Get-Item -LiteralPath $NiepodpisanyInstalator
        Oczekuj-Odrzucenia $instalator.FullName 'NotSigned'
        $oczekiwana = (Get-FileHash -LiteralPath $instalator.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
        $suma = (Get-Content -Raw -LiteralPath "$($instalator.FullName).sha256").Trim()
        if ($suma -cne "$oczekiwana  $($instalator.Name)") { throw 'Niezgodna suma pliku z buildu bez certyfikatu.' }
    }
} finally {
    $env:WINDOWS_SIGN_SUBJECT = $podmiotPrzed
    $env:WINDOWS_AUTHENTICODE_CERT_SHA256 = $odciskPrzed
    Get-ChildItem -LiteralPath $katalog -File | Remove-Item -Force
    Remove-Item -LiteralPath $katalog
}