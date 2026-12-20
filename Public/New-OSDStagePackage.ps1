function New-OSDStagePackage {
    [CmdletBinding(SupportsShouldProcess)]
    param(
        [Parameter(Mandatory)][string]$Id,
        [Parameter(Mandatory)][string]$Version,
        [Parameter(Mandatory)][string]$SourcePath,
        [Parameter(Mandatory)][string]$OutputPath,

        [ValidateSet('App','Script','Font','Certificate','Driver','Wallpaper','LockScreen')]
        [string]$PackageType = 'App'
    )

    $resolvedSource = (Resolve-Path -LiteralPath $SourcePath -ErrorAction Stop).Path
    $installScript = Join-Path $resolvedSource 'Install.ps1'

    $isImage = $PackageType -in @('Wallpaper','LockScreen')
    if ($isImage) {
        $folder = Get-Item -LiteralPath $resolvedSource -Force -ErrorAction Stop
        if ($folder -isnot [IO.DirectoryInfo] -or ($folder.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw 'Image packages require an ordinary source directory.'
        }
        $items = @(Get-ChildItem -LiteralPath $resolvedSource -Force -ErrorAction Stop)
        if ($items.Count -ne 1 -or $items[0] -isnot [IO.FileInfo] -or
            ($items[0].Attributes -band [IO.FileAttributes]::ReparsePoint) -or
            $items[0].Length -gt 32MB -or $items[0].Length -eq 0) {
            throw 'Provide one non-empty PNG or JPEG file up to 32 MiB in a dedicated directory.'
        }
        Assert-OSDStageImageFileName -FileName $items[0].Name
    }
    elseif ($PackageType -eq 'Driver') {
        Get-OSDStageDriverInfFiles -PayloadRoot $resolvedSource | Out-Null
    }
    elseif ($PackageType -eq 'Certificate') {
        Get-OSDStageCertificatePackageOperations -PayloadRoot $resolvedSource -Store CA | Out-Null
    }
    elseif ($PackageType -eq 'Font') {
        $fontFiles = @(
            Get-ChildItem -LiteralPath $resolvedSource -File -Recurse -ErrorAction Stop |
                Where-Object { $_.Extension.ToLowerInvariant() -in @('.ttf','.otf') }
        )
        if ($fontFiles.Count -eq 0) {
            throw "Font packages must contain at least one .ttf or .otf file: $resolvedSource"
        }
    }
    elseif (-not (Test-Path -LiteralPath $installScript -PathType Leaf)) {
        throw "Install.ps1 must exist at the root of the source folder for App and Script packages: $resolvedSource"
    }

    $packagePath = Join-Path $OutputPath 'Package.zip'
    if (-not $PSCmdlet.ShouldProcess($packagePath, "Create OSDStage package $Id $Version")) {
        return
    }

    New-Item -ItemType Directory -Path $OutputPath -Force | Out-Null
    if ($isImage) {
        # Build a fresh archive alongside the output. Validate it before replacing
        # any previous package. Only the single selected file is ever added.
        Add-Type -AssemblyName System.IO.Compression -ErrorAction Stop
        Add-Type -AssemblyName System.IO.Compression.FileSystem -ErrorAction Stop
        $outputFolder = (Get-Item -LiteralPath $OutputPath -Force -ErrorAction Stop).FullName
        $target = [IO.Path]::Combine($outputFolder,'Package.zip')
        $tempZip = [IO.Path]::Combine($outputFolder,([guid]::NewGuid().ToString('N')+'.zip'))
        try {
            $archive = [IO.Compression.ZipFile]::Open($tempZip,[IO.Compression.ZipArchiveMode]::Create)
            try {
                [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,$items[0].FullName,('Package/'+$items[0].Name)) | Out-Null
            }
            finally { $archive.Dispose() }
            Get-OSDStageImageEntry -PackagePath $tempZip | Out-Null
            if ([IO.File]::Exists($target)) { [IO.File]::Replace($tempZip,$target,$tempZip+'.bak') }
            else { [IO.File]::Move($tempZip,$target) }
            [IO.File]::Delete($tempZip+'.bak')
        }
        finally { [IO.File]::Delete($tempZip) }
        return [pscustomobject]@{
            PSTypeName='OSDStage.Package'; Id=$Id; Version=$Version; PackageType=$PackageType
            PackagePath=$packagePath; Sha256=(Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash
        }
    }
    if (Test-Path -LiteralPath $packagePath) {
        Remove-Item -LiteralPath $packagePath -Force
    }

    $tempRoot = Join-Path ([System.IO.Path]::GetTempPath()) ("OSDStage-" + [guid]::NewGuid().Guid)
    $tempPackage = Join-Path $tempRoot 'Package'

    try {
        New-Item -ItemType Directory -Path $tempPackage -Force | Out-Null
        Copy-Item -Path (Join-Path $resolvedSource '*') -Destination $tempPackage -Recurse -Force

        if ($PackageType -eq 'Driver') {
            # Compress-Archive skips hidden files. Driver payloads must preserve
            # every vendor support file, including hidden siblings.
            Add-Type -AssemblyName System.IO.Compression -ErrorAction Stop
            Add-Type -AssemblyName System.IO.Compression.FileSystem -ErrorAction Stop
            [IO.Compression.ZipFile]::CreateFromDirectory($tempPackage, $packagePath, [IO.Compression.CompressionLevel]::Optimal, $true)
        }
        else {
            Compress-Archive -Path $tempPackage -DestinationPath $packagePath -CompressionLevel Optimal
        }

        [pscustomobject]@{
            PSTypeName = 'OSDStage.Package'
            Id          = $Id
            Version     = $Version
            PackageType = $PackageType
            PackagePath = $packagePath
            Sha256      = (Get-FileHash -LiteralPath $packagePath -Algorithm SHA256).Hash
        }
    }
    finally {
        Remove-Item -LiteralPath $tempRoot -Recurse -Force -ErrorAction SilentlyContinue
    }
}
