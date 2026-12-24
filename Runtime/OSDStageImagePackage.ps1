# Shared by the repository tools, offline validation and the Windows runner.
# WinPE does not require the desktop imaging stack or an external ZIP utility.
function Assert-OSDStageImageFileName {
    param([Parameter(Mandatory)][string]$FileName)
    Assert-OSDStagePayloadFileName -FileName $FileName | Out-Null
    if ($FileName -notmatch '\A[^ .].*\.(png|jpe?g)\z' -or
        $FileName -match '\A(CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|COM[1-9\u00b9\u00b2\u00b3]|LPT[1-9\u00b9\u00b2\u00b3]) *\.') {
        throw 'Image packages require a safe PNG, JPG or JPEG file name.'
    }
}

function Assert-OSDStageImageFormat {
    param([Parameter(Mandatory)][string]$FileName, [Parameter(Mandatory)][byte[]]$Bytes)

    # Check the container structure and declared dimensions. Windows still
    # decides whether it can decode and display the selected image.
    $size = $Bytes.Length
    $width = $height = 0
    if ($FileName -match '\.png\z') {
        if ($size -lt 58 -or [BitConverter]::ToString($Bytes, 0, 16) -ne '89-50-4E-47-0D-0A-1A-0A-00-00-00-0D-49-48-44-52' -or
            [BitConverter]::ToString($Bytes, $size-12) -ne '00-00-00-00-49-45-4E-44-AE-42-60-82') {
            throw 'Invalid PNG signature, header or end marker.'
        }
        $width = [Net.IPAddress]::NetworkToHostOrder([BitConverter]::ToInt32($Bytes,16))
        $height = [Net.IPAddress]::NetworkToHostOrder([BitConverter]::ToInt32($Bytes,20))
        $offset = 33
        $dataFound = $false
        for ($count = 0; $offset -lt $size-12; $count++) {
            if ($count -gt 8192 -or $offset+12 -gt $size-12) { throw 'Invalid PNG chunk table.' }
            $length = [Net.IPAddress]::NetworkToHostOrder([BitConverter]::ToInt32($Bytes,$offset))
            $type = [Text.Encoding]::ASCII.GetString($Bytes,$offset+4,4)
            if ($type -cin @('IHDR','IEND') -or $length -lt 0 -or $length -gt $size-$offset-24) {
                throw 'Invalid PNG chunk.'
            }
            if ($type -ceq 'IDAT' -and $length -gt 0) { $dataFound = $true }
            $offset += $length + 12
        }
        if (!$dataFound) { throw 'PNG image data is missing.' }
    }
    else {
        if ($size -lt 28 -or $Bytes[0] -ne 255 -or $Bytes[1] -ne 216 -or $Bytes[-2] -ne 255 -or $Bytes[-1] -ne 217) {
            throw 'Invalid JPEG start or end marker.'
        }
        $offset = 2
        $scanFound = $false
        for ($count = 0; $offset+4 -lt $size-2; $count++) {
            if ($count -gt 8192 -or $Bytes[$offset++] -ne 255) { throw 'Invalid JPEG marker.' }
            $marker = $Bytes[$offset++]
            if ($marker -eq 255) { $offset--; continue }
            $length = [int]$Bytes[$offset]*256 + $Bytes[$offset+1]
            if ($length -lt 2 -or $length -gt $size-$offset-2) { throw 'Invalid JPEG segment length.' }
            if ($marker -in @(192,193,194)) {
                if ($length -lt 11) { throw 'Invalid JPEG frame.' }
                $height = [int]$Bytes[$offset+3]*256 + $Bytes[$offset+4]
                $width = [int]$Bytes[$offset+5]*256 + $Bytes[$offset+6]
            }
            if ($marker -eq 218) {
                $scanFound = $length -ge 8 -and $offset+$length -lt $size-2
                break
            }
            $offset += $length
        }
        if (!$scanFound) { throw 'JPEG scan data is missing.' }
    }
    if ($width -le 0 -or $height -le 0 -or [long]$width*$height -gt 64000000) {
        throw 'Image dimensions are missing or exceed 64 million pixels.'
    }
}

function Get-OSDStageImageEntry {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][string]$PackagePath,
        [ValidateNotNullOrEmpty()][string]$DestinationDirectory,
        [ValidatePattern('\A[a-fA-F0-9]{64}\z')][string]$ExpectedArchiveSha256
    )
    $ErrorActionPreference = 'Stop'
    Add-Type -AssemblyName System.IO.Compression -ErrorAction Stop
    Add-Type -AssemblyName System.IO.Compression.FileSystem -ErrorAction Stop
    $file = Get-Item -LiteralPath $PackagePath -Force
    if ($file -isnot [IO.FileInfo] -or ($file.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'Expected an ordinary image archive.'
    }
    # Keep one handle from package verification through decompression. No
    # archive-supplied path is ever passed to an extraction API.
    $stream = $file.OpenRead()
    $archive = $null
    try {
        if ($stream.Length -gt 34MB) { throw 'Image package exceeds 34 MiB.' }
        if ($ExpectedArchiveSha256) {
            if ((Get-FileHash -InputStream $stream -Algorithm SHA256).Hash -ne $ExpectedArchiveSha256) {
                throw 'Image package SHA-256 mismatch.'
            }
            $stream.Position = 0
        }
        $archive = [IO.Compression.ZipArchive]::new($stream,[IO.Compression.ZipArchiveMode]::Read,$true)
        if ($archive.Entries.Count -notin @(1,2)) { throw 'Expected one image in Package/.' }
        $image = $null
        foreach ($entry in $archive.Entries) {
            $name = $entry.FullName.Replace('\','/')
            $attributes = $entry.ExternalAttributes
            $unixType = ($attributes -shr 16) -band 0xf000
            if ($attributes -band 0x400) { throw 'Image package cannot contain reparse points.' }
            if ($name -ceq 'Package/' -and $entry.Length -eq 0 -and $unixType -in @(0,0x4000)) { continue }
            if ($image -or $name -cnotmatch '\APackage/([^/]+)\z' -or
                $unixType -notin @(0,0x8000) -or ($attributes -band 0x10)) {
                throw 'Expected only one ordinary image directly under Package/.'
            }
            $leaf = $Matches[1]
            Assert-OSDStageImageFileName -FileName $leaf
            $image = $entry
        }
        if (!$image -or $image.Length -lt 1 -or $image.Length -gt 32MB) {
            throw 'Expected one non-empty image of at most 32 MiB.'
        }
        $bytes = [byte[]]::new([int]$image.Length)
        $reader = $image.Open()
        try {
            $offset = 0
            while ($offset -lt $bytes.Length) {
                $read = $reader.Read($bytes,$offset,$bytes.Length-$offset)
                if (!$read) { throw 'Truncated image payload.' }
                $offset += $read
            }
            if ($reader.ReadByte() -ne -1) { throw 'Image exceeds declared length.' }
        }
        finally { $reader.Dispose() }
    }
    finally {
        if ($archive) { $archive.Dispose() }
        $stream.Dispose()
    }

    Assert-OSDStageImageFormat -FileName $leaf -Bytes $bytes
    $memory = [IO.MemoryStream]::new($bytes,$false)
    try { $hash = (Get-FileHash -InputStream $memory -Algorithm SHA256).Hash }
    finally { $memory.Dispose() }

    $imagePath = $null
    if ($DestinationDirectory) {
        $folder = Get-Item -LiteralPath $DestinationDirectory -Force
        if ($folder -isnot [IO.DirectoryInfo] -or ($folder.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw 'Image extraction requires an ordinary work directory.'
        }
        $imagePath = [IO.Path]::Combine($folder.FullName,$leaf)
        $output = [IO.File]::Open($imagePath,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
        try { $output.Write($bytes,0,$bytes.Length) }
        finally { $output.Dispose() }
    }
    [pscustomobject]@{ FileName=$leaf; Sha256=$hash; ImagePath=$imagePath }
}
