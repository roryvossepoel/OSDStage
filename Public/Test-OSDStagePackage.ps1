function Test-OSDStagePackage {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][string]$PackagePath,

        [ValidateSet('App','Script','Font','Certificate','Driver','Wallpaper','LockScreen')]
        [string]$PackageType = 'App',

        [ValidateSet('Root','CA')][string]$CertificateStore
    )

    $resolved = (Resolve-Path -LiteralPath $PackagePath -ErrorAction Stop).Path
    $temp = Join-Path ([System.IO.Path]::GetTempPath()) ("OSDStage-" + [guid]::NewGuid().Guid)

    # Validation reads the input and owns only this unique temporary directory.
    # A caller's WhatIf/Confirm must not skip its cleanup or prompt for scratch
    # operations. These preferences are local to this function: the caller still
    # decides whether its destination changes are approved via ShouldProcess.
    $WhatIfPreference = $false
    $ConfirmPreference = 'None'

    if ($PackageType -in @('Wallpaper','LockScreen')) {
        $validationError = $null
        $entry = $null
        try { $entry = Get-OSDStageImageEntry -PackagePath $resolved }
        catch { $validationError = $_.Exception.Message }
        # Keep conditional statements outside the hashtable for Windows PowerShell 5.1.
        $imageFileName = $null
        $imageSha256 = $null
        if ($null -ne $entry) {
            $imageFileName = $entry.FileName
            $imageSha256 = $entry.Sha256
        }
        return [pscustomobject]@{
            PSTypeName = 'OSDStage.PackageValidation'
            PackagePath = $resolved
            PackageFolderExists = $null -ne $entry
            PackageType = $PackageType
            InstallPs1Exists = $false
            FontCount = 0
            CertificateCount = 0
            DriverInfCount = 0
            ImageFileName = $imageFileName
            ImageSha256 = $imageSha256
            Error = $validationError
            Sha256 = (Get-FileHash -LiteralPath $resolved -Algorithm SHA256).Hash
            Valid = $null -ne $entry
        }
    }
    try {
        New-Item -ItemType Directory -Path $temp -Force | Out-Null
        # WinPE may discover Microsoft.PowerShell.Archive without being able to
        # load it. Use the .NET ZIP API already used by other WinPE cache helpers.
        Add-Type -AssemblyName System.IO.Compression -ErrorAction Stop
        Add-Type -AssemblyName System.IO.Compression.FileSystem -ErrorAction Stop
        [IO.Compression.ZipFile]::ExtractToDirectory($resolved, $temp)

        $packageFolder = Join-Path $temp 'Package'
        $installScript = Join-Path $packageFolder 'Install.ps1'
        $packageFolderExists = Test-Path -LiteralPath $packageFolder -PathType Container
        $installScriptExists = Test-Path -LiteralPath $installScript -PathType Leaf
        $fontFiles = @(
            if ($packageFolderExists) {
                Get-ChildItem -LiteralPath $packageFolder -File -Recurse -ErrorAction SilentlyContinue |
                    Where-Object { $_.Extension.ToLowerInvariant() -in @('.ttf','.otf') }
            }
        )
        $driverCount=0
        $certificateCount=0
        $validationError=$null
        $valid = if ($PackageType -eq 'Driver') {
            try {
                if (-not $packageFolderExists -or @(Get-ChildItem -LiteralPath $temp -Force).Count -ne 1) { throw 'Driver ZIP must contain only the Package directory.' }
                $driverCount=@(Get-OSDStageDriverInfFiles -PayloadRoot $packageFolder).Count
                $true
            }
            catch { $validationError=$_.Exception.Message; $false }
        }
        elseif ($PackageType -eq 'Certificate') {
            try {
                if (-not $packageFolderExists -or @(Get-ChildItem -LiteralPath $temp -Force).Count -ne 1) { throw 'Certificate ZIP must contain only the Package directory.' }
                $store=if($CertificateStore){$CertificateStore}else{'CA'}
                $operations=@(Get-OSDStageCertificatePackageOperations -PayloadRoot $packageFolder -Store $store)
                $certificateCount=$operations.Count
                $true
            }
            catch { $validationError=$_.Exception.Message;$false }
        }
        elseif ($PackageType -eq 'Font') {
            ($packageFolderExists -and $fontFiles.Count -gt 0)
        }
        else {
            ($packageFolderExists -and $installScriptExists)
        }

        [pscustomobject]@{
            PSTypeName          = 'OSDStage.PackageValidation'
            PackagePath         = $resolved
            PackageFolderExists = $packageFolderExists
            PackageType         = $PackageType
            InstallPs1Exists    = $installScriptExists
            FontCount           = $fontFiles.Count
            CertificateCount    = $certificateCount
            DriverInfCount      = $driverCount
            Error               = $validationError
            Sha256              = (Get-FileHash -LiteralPath $resolved -Algorithm SHA256).Hash
            Valid               = $valid
        }
    }
    finally {
        Remove-Item -LiteralPath $temp -Recurse -Force -ErrorAction SilentlyContinue
    }
}
