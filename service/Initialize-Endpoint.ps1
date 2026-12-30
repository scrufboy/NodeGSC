# Generate credentials only in an empty, already access-controlled directory.
function Initialize-NodeGscEndpoint([string] $Root) {
    $ErrorActionPreference='Stop'
    $private=Join-Path $Root 'private'
    $cfg=Join-Path $Root 'connection.json'
    if ((Test-Path -LiteralPath $cfg) -or (Test-Path -LiteralPath "$private\vault.key") -or (Test-Path -LiteralPath "$private\transport.pfx")) {throw 'Existing service identity'}
    $rsa=[System.Security.Cryptography.RSA]::Create(2048)
    $rng=[System.Security.Cryptography.RandomNumberGenerator]::Create()
    $ip=[Net.IPAddress]::Loopback
    $listener=[Net.Sockets.TcpListener]::new($ip,0)
    try {
        $req=[Security.Cryptography.X509Certificates.CertificateRequest]::new('CN=Node GSC local',$rsa,[Security.Cryptography.HashAlgorithmName]::SHA256,[Security.Cryptography.RSASignaturePadding]::Pkcs1)
        $san=[Security.Cryptography.X509Certificates.SubjectAlternativeNameBuilder]::new()
        $san.AddIpAddress($ip)
        $req.CertificateExtensions.Add($san.Build())
        $cert=$req.CreateSelfSigned([DateTimeOffset]::UtcNow.AddMinutes(-10),[DateTimeOffset]::UtcNow.AddYears(3))
        $pfx=$cert.Export([Security.Cryptography.X509Certificates.X509ContentType]::Pfx)
        $ca="-----BEGIN CERTIFICATE-----"+[Environment]::NewLine+[Convert]::ToBase64String($cert.RawData,[Base64FormattingOptions]::InsertLineBreaks)+[Environment]::NewLine+"-----END CERTIFICATE-----"
        $listener.Start()
        $port=$listener.LocalEndpoint.Port
        $key=[byte[]]::new(32)
        $token=[byte[]]::new(32)
        $rng.GetBytes($key)
        $rng.GetBytes($token)
        $settings=@{port=$port;token=[BitConverter]::ToString($token).Replace('-','').ToLowerInvariant();ca=$ca}|ConvertTo-Json -Compress
        [IO.File]::WriteAllBytes("$private\transport.pfx",$pfx)
        [IO.File]::WriteAllBytes("$private\vault.key",$key)
        [IO.File]::WriteAllText($cfg,$settings,[Text.UTF8Encoding]::new($false))
    } finally {
        $listener.Stop()
        if($cert){$cert.Dispose()}
        $rsa.Dispose()
        $rng.Dispose()
    }
}
