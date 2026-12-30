function Copy-OSDStageContent {
    [CmdletBinding(SupportsShouldProcess)]
    param(
        [Parameter(Mandatory)]
        [AllowEmptyCollection()]
        [string[]]$Name,

        [Parameter(Mandatory)]
        [string]$CachePath,

        [Parameter(Mandatory)]
        [string]$WindowsPath,

        [string]$DestinationRelativePath = 'Windows\Temp\OSDStage',
        [object[]]$SkippedRepositoryPackages = @(),
        [string]$TargetArchitecture,
        [AllowNull()]$ImageSelection
    )

    if ($Name.Count -eq 0) {
        if (-not $SkippedRepositoryPackages.Count) { throw 'Empty repository selection.' }
        $manifest = [pscustomobject]@{ SchemaVersion = 2 }
        $packages = @()
    }
    else {
        $cacheManifestPath = Join-Path $CachePath 'CacheCatalog.json'
        $manifest = Get-OSDStageManifest -Path $cacheManifestPath

        $packages = @(
            foreach ($requestedName in $Name) {
                $match = @($manifest.Packages | Where-Object { $_.Id -eq $requestedName })
                if ($match.Count -gt 1) { throw "Duplicate repository ID in the cache: $requestedName" }
                if ($match.Count -gt 0) {
                    $match[0]
                }
            }
        )
        $missing = @($Name | Where-Object { $_ -notin @($packages.Id) })
        if ($missing.Count -gt 0) {
            throw "Requested package(s) not found in cache catalog: $($missing -join ', ')"
        }

        if ($TargetArchitecture) {
            # The cache could have been replaced between preflight and copy.
            $null = Resolve-OSDStageCatalogPackageVariant -Package $packages -Architecture $TargetArchitecture -ErrorAction Stop
        }
        $invalid = @(Test-OSDStageRepositoryCache -CachePath $CachePath -Name $Name | Where-Object { -not $_.Valid })
        if ($invalid.Count -gt 0) {
            throw "Cache validation failed for: $((@($invalid.Id | Select-Object -Unique)) -join ', ')"
        }

        $clientLogPath = Join-Path $CachePath 'Logs\Client.log'
        Write-OSDStageLog -LogPath $clientLogPath -Component 'Stage' -Event 'StageStart' -Message 'Starting app staging.' -Data @{ WindowsPath = $WindowsPath; DestinationRelativePath = $DestinationRelativePath; Packages = @($packages | ForEach-Object { "$($_.Id):$($_.Architecture)" }) }
    }

    $destinationRoot = Join-Path $WindowsPath $DestinationRelativePath
    $destinationPackages = Join-Path $destinationRoot 'Packages'
    $deviceManifestPath = Join-Path $destinationRoot 'DeviceManifest.json'

    if ($PSCmdlet.ShouldProcess($destinationRoot, 'Stage OSDStage content')) {
        if (Test-Path -LiteralPath $deviceManifestPath -PathType Leaf) {
            $deviceManifest = Get-Content -LiteralPath $deviceManifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
        }
        else {
            $deviceManifest = [pscustomobject]@{
                SchemaVersion = $manifest.SchemaVersion
                StagedAt      = (Get-Date).ToUniversalTime().ToString('o')
                Packages          = @()
            }
        }

        if (-not ($deviceManifest.PSObject.Properties.Name -contains 'SchemaVersion')) {
            $deviceManifest | Add-Member -NotePropertyName SchemaVersion -NotePropertyValue $manifest.SchemaVersion
        }

        # Validate the entire selection before replacing any staged payload. Package
        # metadata can never supply an opt-in, or change which setting was requested.
        $deviceManifest = Set-OSDStageManifestRuntimeConfiguration -Manifest $deviceManifest
        if ($ImageSelection -and ($packages.Count -ne 1 -or $ImageSelection.AllowRegistryFallback -isnot [bool])) {
            throw 'An image command requires one explicit selection.'
        }
        foreach ($package in $packages) {
            $isImage = $package.PackageType -in @('Wallpaper','LockScreen')
            if ($ImageSelection) {
                if (!$isImage -or $package.PackageType -cne $ImageSelection.Setting -or $package.Id -ine $ImageSelection.PackageId) {
                    throw "Select the canonical ID of a $($ImageSelection.Setting) package."
                }
                if (@($deviceManifest.Packages | Where-Object { $_.Id -eq $package.Id -or $_.PackageType -eq $package.PackageType }).Count) {
                    throw "This image setting or package is already staged: $($package.Id)."
                }
            }
            elseif ($isImage -or @($deviceManifest.Packages | Where-Object { $_.Id -eq $package.Id -and $_.ImagePolicy }).Count) {
                throw 'Use Add-OSDStageWallpaper or Add-OSDStageLockScreen for image packages.'
            }
            $manifestApp = $package | Select-Object * -ExcludeProperty ImagePolicy,AllowRegistryFallback
            $manifestApp | Add-Member -NotePropertyName Source -NotePropertyValue 'Repository' -Force
            $manifestApp | Add-Member -NotePropertyName Type -NotePropertyValue 'RepositoryPackage' -Force
            if ($isImage) {
                $policy = [pscustomobject]@{
                    SchemaVersion=1; Setting=$ImageSelection.Setting; PackageId=$package.Id
                    DeploymentId=$deviceManifest.DeploymentId; PayloadSHA256=$package.Payload.Sha256
                    AllowRegistryFallback=$ImageSelection.AllowRegistryFallback
                }
                $manifestApp | Add-Member -NotePropertyName ImagePolicy -NotePropertyValue $policy
            }
            $deviceManifest = Set-OSDStageManifestApp -Manifest $deviceManifest -App $manifestApp
            if ($isImage) { Assert-OSDStageImageSelection -Manifest $deviceManifest -Package $manifestApp }
        }

        if (-not (Test-OSDStageSkippedRepositoryPackages -Manifest $deviceManifest)) {
            throw 'Invalid or conflicting skipped repository packages in the device manifest.'
        }
        if ($SkippedRepositoryPackages.Count) {
            # Repeated Add calls and aliases must not duplicate a skip. Never
            # report an ID as skipped if a previous Add already queued it.
            $byId = [ordered]@{}
            foreach ($entry in $deviceManifest.SkippedRepositoryPackages) { $byId[$entry.Id] = $entry }
            foreach ($entry in $SkippedRepositoryPackages) { $byId[$entry.Id] = $entry }
            $deviceManifest | Add-Member -NotePropertyName SkippedRepositoryPackages -NotePropertyValue @($byId.psbase.Values) -Force
            if (-not (Test-OSDStageSkippedRepositoryPackages -Manifest $deviceManifest)) {
                throw 'Invalid skip or conflict with an already staged package. Check the existing deployment.'
            }
        }

        New-Item -ItemType Directory -Path $destinationPackages -Force | Out-Null

        foreach ($package in $packages) {
            $source = Join-Path $CachePath (Join-Path 'Packages' $package.Id)
            $target = Join-Path $destinationPackages $package.Id

            if (Test-Path -LiteralPath $target) {
                Remove-Item -LiteralPath $target -Recurse -Force
            }
            if ($ImageSelection) {
                New-Item -Path $target -ItemType Directory -ErrorAction Stop | Out-Null
                $archive = Join-Path $target 'Package.zip'
                Copy-Item -LiteralPath (Join-Path $source 'Package.zip') -Destination $archive -ErrorAction Stop
                $null = Get-OSDStageImageEntry -PackagePath $archive -ExpectedArchiveSha256 $package.Payload.Sha256
            }
            else { Copy-Item -LiteralPath $source -Destination $target -Recurse -Force -ErrorAction Stop }
            Write-OSDStageLog -LogPath $clientLogPath -Component 'Stage' -Event 'PackageStaged' -Message 'Package copied to offline Windows volume.' -Data @{ Id = $package.Id; Version = $package.Version; Architecture = $package.Architecture; PackageType = if ($package.PackageType) { [string]$package.PackageType } else { 'App' }; Destination = $target }
        }

        $deviceManifest.StagedAt = (Get-Date).ToUniversalTime().ToString('o')
        $temp = $deviceManifestPath + '.' + [guid]::NewGuid().ToString('N') + '.tmp'
        try {
            $deviceManifest | ConvertTo-Json -Depth 20 | Set-Content -LiteralPath $temp -Encoding UTF8 -ErrorAction Stop
            if ([IO.File]::Exists($deviceManifestPath)) {
                [IO.File]::Replace($temp, $deviceManifestPath, ($temp+'.bak'))
                [IO.File]::Delete($temp+'.bak')
            }
            else { [IO.File]::Move($temp, $deviceManifestPath) }
        }
        finally { [IO.File]::Delete($temp) }

        $moduleRoot = Split-Path $PSScriptRoot -Parent
        $runtimeSource = Join-Path $moduleRoot 'Runtime\Invoke-OSDStageRunner.ps1'
        Copy-Item -LiteralPath $runtimeSource -Destination (Join-Path $destinationRoot 'Invoke-OSDStageRunner.ps1') -Force

        if ($packages.Count) {
            Write-OSDStageLog -LogPath $clientLogPath -Component 'Stage' -Event 'StageComplete' -Message 'App staging completed.' -Data @{
                Destination = $destinationRoot
                PackageCount = if ($deviceManifest.PSObject.Properties.Name -contains 'Packages') { @($deviceManifest.Packages).Count } else { 0 }
            }
        }
    }

    Get-Item -LiteralPath $destinationRoot
}
