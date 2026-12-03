[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('Podpisz', 'Sprawdz', 'Pakiet', 'Publikacja', 'Instalacja')][string]$Tryb,
    [Parameter(Mandatory)][string]$Sciezka
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
$oidSha256 = '2.16.840.1.101.3.4.2.1'

function Pobierz-SignTool {
    $sdk = Join-Path ([Environment]::GetFolderPath('ProgramFilesX86')) 'Windows Kits/10/bin'
    $narzedzie = Get-ChildItem -LiteralPath $sdk -Directory |
        Where-Object Name -Match '^\d+\.\d+\.\d+\.\d+$' |
        Sort-Object { [version]$_.Name } -Descending |
        ForEach-Object { Join-Path $_.FullName 'x64/signtool.exe' } |
        Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
    if (!$narzedzie) { throw 'Brak SignTool x64 z Windows SDK.' }
    return $narzedzie
}

function Odczytaj-PodpisPe([string]$Plik) {
    $strumien = [IO.File]::OpenRead($Plik)
    try {
        $pe = [Reflection.PortableExecutable.PEReader]::new(
            $strumien, [Reflection.PortableExecutable.PEStreamOptions]::LeaveOpen)
        try { $tablica = $pe.PEHeaders.PEHeader.CertificateTableDirectory }
        finally { $pe.Dispose() }

        $strumien.Position = $tablica.RelativeVirtualAddress
        $czytnik = [IO.BinaryReader]::new($strumien)
        $rozmiar = $czytnik.ReadUInt32()
        if ($tablica.RelativeVirtualAddress -le 0 -or $rozmiar -le 8 -or $rozmiar -gt 1MB -or
            $rozmiar -gt $tablica.Size -or $strumien.Position - 4 + $tablica.Size -gt $strumien.Length -or
            $czytnik.ReadUInt16() -ne 0x0200 -or $czytnik.ReadUInt16() -ne 2) {
            throw "Nieprawidłowa tablica podpisu PE: $Plik"
        }
        $cms = [Security.Cryptography.Pkcs.SignedCms]::new()
        $cms.Decode($czytnik.ReadBytes($rozmiar - 8))
        return $cms
    } finally { $strumien.Dispose() }
}

function Sprawdz-PodpisWydawcy([string]$Plik) {
    $podpis = Get-AuthenticodeSignature -LiteralPath $Plik
    if ($podpis.Status -ne 'Valid' -or $podpis.SignatureType -ne 'Authenticode') {
        throw "Brak ważnego osadzonego Authenticode: $Plik ($($podpis.Status))."
    }
    $certyfikat = $podpis.SignerCertificate
    if ($certyfikat.Subject -cne $env:WINDOWS_SIGN_SUBJECT -or
        $certyfikat.GetCertHashString('SHA256') -ne $env:WINDOWS_AUTHENTICODE_CERT_SHA256 -or
        $certyfikat.Subject -eq $certyfikat.Issuer) {
        throw "Niezgodna tożsamość lub odcisk certyfikatu wydawcy: $Plik."
    }
    if (!$podpis.TimeStamperCertificate) { throw "Brak znacznika czasu: $Plik." }

    Add-Type -AssemblyName System.Security.Cryptography.Pkcs
    $cms = Odczytaj-PodpisPe $Plik
    $sygnatariusz = $cms.SignerInfos[0]
    if ($cms.ContentInfo.ContentType.Value -ne '1.3.6.1.4.1.311.2.1.4' -or $cms.SignerInfos.Count -ne 1 -or
        $sygnatariusz.DigestAlgorithm.Value -ne $oidSha256 -or $sygnatariusz.Certificate.Thumbprint -ne $certyfikat.Thumbprint) {
        throw "Oczekiwano podpisu SHA-256 wskazanego wydawcy: $Plik."
    }

    $danePosrednie = [Formats.Asn1.AsnReader]::new(
        [ReadOnlyMemory[byte]]::new($cms.ContentInfo.Content), [Formats.Asn1.AsnEncodingRules]::BER).ReadSequence()
    $null = $danePosrednie.ReadEncodedValue()
    $skrotPliku = $danePosrednie.ReadSequence()
    if ($skrotPliku.ReadSequence().ReadObjectIdentifier() -ne $oidSha256 -or $skrotPliku.ReadOctetString().Length -ne 32) {
        throw "Oczekiwano skrótu pliku SHA-256 w podpisie: $Plik."
    }

    $znaczniki = @($sygnatariusz.UnsignedAttributes | Where-Object { $_.Oid.Value -eq '1.3.6.1.4.1.311.3.3.1' })
    if ($znaczniki.Count -ne 1 -or $znaczniki[0].Values.Count -ne 1) {
        throw "Oczekiwano jednego znacznika RFC 3161: $Plik."
    }
    $token = $null
    $odczytane = 0
    $certyfikatCzasu = $null
    $daneTokenu = $znaczniki[0].Values[0].RawData
    if (![Security.Cryptography.Pkcs.Rfc3161TimestampToken]::TryDecode(
            [ReadOnlyMemory[byte]]::new($daneTokenu), [ref]$token, [ref]$odczytane) -or
        $odczytane -ne $daneTokenu.Length -or $token.TokenInfo.HashAlgorithmId.Value -ne $oidSha256 -or
        !$token.VerifySignatureForSignerInfo($sygnatariusz, [ref]$certyfikatCzasu, $null) -or
        $certyfikatCzasu.Thumbprint -ne $podpis.TimeStamperCertificate.Thumbprint) {
        throw "Nieprawidłowy znacznik RFC 3161 z SHA-256: $Plik."
    }
    & $narzedzie verify /pa /all /tw $Plik
    if ($LASTEXITCODE -ne 0) { throw "SignTool odrzucił podpis lub łańcuch zaufania: $Plik." }
}

function Podpisz-Plik([string]$Plik) {
    $podpis = Get-AuthenticodeSignature -LiteralPath $Plik
    if ($podpis.Status -eq 'NotSigned') {
        if ($env:WINDOWS_SIGN_TIMESTAMP -notmatch '^https?://[^\s]+$') {
            throw 'Brak adresu serwera znacznika czasu RFC 3161.'
        }
        $certyfikaty = @(Get-ChildItem Cert:\CurrentUser\My -CodeSigningCert | Where-Object {
            $_.HasPrivateKey -and $_.GetCertHashString('SHA256') -eq $env:WINDOWS_AUTHENTICODE_CERT_SHA256
        })
        if ($certyfikaty.Count -ne 1) { throw 'Brak jednoznacznego certyfikatu podpisującego w CurrentUser\My.' }
        & $narzedzie sign /fd SHA256 /tr $env:WINDOWS_SIGN_TIMESTAMP /td SHA256 /s My /sha1 $certyfikaty[0].Thumbprint $Plik
        if ($LASTEXITCODE -ne 0) { throw "SignTool nie podpisał pliku: $Plik." }
    }
    Sprawdz-PodpisWydawcy $Plik
}

function Sprawdz-PlikZewnetrzny([string]$Plik) {
    $podpis = Get-AuthenticodeSignature -LiteralPath $Plik
    if ($podpis.Status -ne 'Valid' -or !$podpis.SignerCertificate) {
        throw "Nieprawidłowy podpis komponentu zewnętrznego: $Plik ($($podpis.Status))."
    }
    # Dostarczane obecnie zależności PE pochodzą z .NET i WebView2.
    if (!$podpis.SignerCertificate.SubjectName.Decode('UseNewLines').Split([Environment]::NewLine,
            [StringSplitOptions]::RemoveEmptyEntries).Trim().Contains('O=Microsoft Corporation')) {
        throw "Niezatwierdzony wydawca komponentu zewnętrznego: $Plik."
    }
}

if ([string]::IsNullOrWhiteSpace($env:WINDOWS_SIGN_SUBJECT) -or
    $env:WINDOWS_AUTHENTICODE_CERT_SHA256 -notmatch '^[a-fA-F0-9]{64}$') {
    throw 'Ustaw oczekiwany Subject oraz SHA-256 certyfikatu wydawcy.'
}

$narzedzie = Pobierz-SignTool
$element = Get-Item -LiteralPath $Sciezka
$pelnaSciezka = $element.FullName
switch ($Tryb) {
    'Podpisz' { Podpisz-Plik $pelnaSciezka }
    'Sprawdz' { Sprawdz-PodpisWydawcy $pelnaSciezka }
    'Pakiet' {
        $pliki = @(Get-Content -LiteralPath $pelnaSciezka | Sort-Object -Unique |
            Where-Object { [IO.Path]::GetExtension($_) -in '.dll', '.exe' })
        $wlasne = @($pliki | Where-Object { [IO.Path]::GetFileName($_) -eq 'Ogarniacz.Desktop.dll' })
        if ($wlasne.Count -ne 1) { throw 'Oczekiwano jednej biblioteki Ogarniacz.Desktop.dll w pakiecie .NET.' }
        Podpisz-Plik $wlasne[0]
        foreach ($plik in $pliki) {
            if ($plik -ne $wlasne[0]) { Sprawdz-PlikZewnetrzny $plik }
        }
        Write-Host "Sprawdzono pliki PE wewnątrz pakietu .NET ($($pliki.Count))."
    }
    { $_ -in 'Publikacja', 'Instalacja' } {
        $program = Join-Path $pelnaSciezka 'Ogarniacz.Desktop.exe'
        if ($Tryb -eq 'Publikacja') { Podpisz-Plik $program }
        else { Sprawdz-PodpisWydawcy $program }
        $deinstalatory = @(Get-ChildItem -LiteralPath $pelnaSciezka -File -Filter 'unins*.exe')
        if ($Tryb -eq 'Instalacja' -and $deinstalatory.Count -ne 1) {
            throw 'Oczekiwano jednego deinstalatora Inno Setup.'
        }
        foreach ($plik in $deinstalatory) { Sprawdz-PodpisWydawcy $plik.FullName }
        foreach ($plik in Get-ChildItem -LiteralPath $pelnaSciezka -File -Recurse) {
            if ($plik.Extension -in '.exe', '.dll' -and $plik.FullName -ne $program -and $plik.FullName -notin $deinstalatory.FullName) {
                Sprawdz-PlikZewnetrzny $plik.FullName
            }
        }
    }
}
