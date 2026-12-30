# Shared cache resolution for ordinary repository packages and typed image commands.
function Save-OSDStageRepositorySelection {
    [CmdletBinding(SupportsShouldProcess)]
    param(
        [Parameter(Mandatory)][string[]]$Apps,
        [string]$WindowsPath,
        [switch]$SkipCacheRefresh,
        [AllowNull()]$ImageSelection
    )
    Assert-OSDStageRepositorySelection -Name $apps

    # USB cache is optional. When absent, stage repository archives in
    # a temporary cache on the offline Windows disk instead.
    $cachePath = $null
    try {
        $cachePath = Get-OSDStageCachePath
    }
    catch {
        Write-Verbose 'OSDCloud cache not available; using the offline Windows disk.'
    }

    $resolvedWindowsPath = Resolve-OSDStageStagingTarget -WindowsPath $WindowsPath
    if (-not $cachePath) {
        $cachePath = Join-Path $resolvedWindowsPath 'Windows\Temp\OSDStage\RepositoryCache'
        Write-Verbose ("Local repository cache: {0}" -f $cachePath)
    }

    # WhatIf must not download, create a local cache, modify the manifest,
    # or update SetupComplete.cmd.
    if (-not $PSCmdlet.ShouldProcess(($apps -join ', '), "Stage repository packages for SetupComplete on $resolvedWindowsPath")) {
        return
    }

    $configuration = Get-OSDStageConfiguration
    $sourceUri = $configuration.CatalogUri
    $plan = $null
    $skips = @()
    $targetArchitecture = Get-OSDStageHostArchitecture
    if ($null -eq $ImageSelection -and $configuration.PSObject.Properties['RepositoryArchitectureMismatchAction'] -and
        $configuration.RepositoryArchitectureMismatchAction -eq 'Skip') {
        # Direct Add calls and Builder preflight must apply the same policy.
        $plan = Test-OSDStageRepositoryAvailability -Name $apps -WindowsPath $resolvedWindowsPath -SkipCacheRefresh:$SkipCacheRefresh -ThrowOnFailure
        $targetArchitecture = $plan.Architecture
        $skips = @($plan.SkippedRepositoryPackages)
        $apps = @($plan.Packages | Where-Object Available | Select-Object -ExpandProperty Id -Unique)
        if ($plan.UsesCacheFallback) { $SkipCacheRefresh = $true }
    }
    $cacheCatalogPath = Join-Path $cachePath 'CacheCatalog.json'

    if ($apps.Count -eq 0) {
        # An empty sync filter means "all packages". Only stage report metadata.
        if (-not $skips.Count) { throw 'Empty repository selection.' }
    }
    elseif ($sourceUri -and -not $SkipCacheRefresh) {
        if ($VerbosePreference -ne 'SilentlyContinue') {
            Write-OSDStageConsole -Level Info -Component 'Repository' -Message ("Synchronizing requested repository app(s): {0}" -f ($apps -join ', '))
        }

        try {
            Sync-OSDStageCache -CatalogUri $sourceUri -CachePath $cachePath -Name $apps -Confirm:$false -ErrorAction Stop | Out-Null
            $apps = @(Resolve-OSDStageCachedPackageId -CachePath $cachePath -Name $apps)
        }
        catch {
            if ($plan -or $_.Exception.Data.Contains('OSDStageCacheLockFailure')) { throw }
            $syncError = $_.Exception.Message

            if (Test-Path -LiteralPath $cacheCatalogPath -PathType Leaf) {
                try {
                    $apps = @(Resolve-OSDStageCachedPackageId -CachePath $cachePath -Name $apps)
                }
                catch {
                    throw "Repository synchronization failed ($syncError). Cached repository identities cannot be resolved safely: $($_.Exception.Message)"
                }
            }

            # Only fall back when *every* requested archive is present and
            # matches the SHA-256 recorded in the local cache catalog.
            # A partial or corrupted cache must never be staged.
            $validCache = @()
            if (Test-Path -LiteralPath $cacheCatalogPath -PathType Leaf) {
                try {
                    $validCache = @(Test-OSDStageRepositoryCache -CachePath $cachePath -Name $apps -ErrorAction Stop)
                }
                catch {
                    Write-Verbose "Offline cache validation failed: $($_.Exception.Message)"
                }
            }

            $unavailable = @($apps | Where-Object {
                $requestedName = $_
                @($validCache | Where-Object { $_.Id -ieq $requestedName -and $_.Valid }).Count -ne 1
            })

            if ($unavailable.Count -gt 0) {
                throw "Repository synchronization failed ($syncError). No valid offline cache for: $($unavailable -join ', ')."
            }

            Write-Warning "Repository synchronization failed ($syncError). Using SHA-256 validated offline cache for: $($apps -join ', ')."
        }

        if ($VerbosePreference -ne 'SilentlyContinue') {
            Write-OSDStageConsole -Level Success -Component 'Repository' -Message 'Requested repository app cache is available'
        }
    }
    else {
        if (-not (Test-Path -LiteralPath $cacheCatalogPath -PathType Leaf)) {
            throw 'No cached repository catalog is available. Configure CatalogUri and synchronize first, or attach a USB flash drive with a populated OSDStage cache.'
        }

        $apps = @(Resolve-OSDStageCachedPackageId -CachePath $cachePath -Name $apps)
        $cachedPackages = @(Test-OSDStageRepositoryCache -CachePath $cachePath -Name $apps)
        $unavailable = @($apps | Where-Object {
            $requestedName = $_
            @($cachedPackages | Where-Object { $_.Id -ieq $requestedName -and $_.Valid }).Count -ne 1
        })
        if ($unavailable.Count -gt 0) {
            throw "No valid offline cache for: $($unavailable -join ', ')."
        }

        Write-Verbose 'Using SHA-256 validated offline repository cache without synchronization.'
    }

    if ($apps.Count) { Assert-OSDStageRepositorySelection -Name $apps }
    $stagedRelativePath='Windows\Temp\OSDStage'

    Copy-OSDStageContent -Name $apps -SkippedRepositoryPackages $skips -TargetArchitecture $targetArchitecture -ImageSelection $ImageSelection -CachePath $cachePath -WindowsPath $resolvedWindowsPath -DestinationRelativePath $stagedRelativePath -Confirm:$false -ErrorAction Stop | Out-Null
    $manifestPath=Join-Path (Join-Path $resolvedWindowsPath $stagedRelativePath) 'DeviceManifest.json'
    $manifest=Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
    Add-OSDStageSetupComplete -WindowsPath $resolvedWindowsPath -StagedRelativePath $stagedRelativePath -Confirm:$false -ErrorAction Stop | Out-Null

    foreach ($skip in $skips) {
        Write-Warning "Skipped repository package '$($skip.Id)': unsupported architecture '$targetArchitecture'. Available: $($skip.AvailableArchitectures -join ', ')."
    }
    foreach($app in $apps){
        $stagedEntry = @($manifest.Packages | Where-Object { $_.Id -ieq $app } | Select-Object -First 1)
        [pscustomobject]@{
            PSTypeName='OSDStage.StagedApp'
            Name=$app
            PackageType=if($stagedEntry.Count -gt 0 -and $stagedEntry[0].PackageType){[string]$stagedEntry[0].PackageType}else{'App'}
            CachePath=$cachePath
            WindowsPath=$resolvedWindowsPath
            StagedPath=(Join-Path $resolvedWindowsPath $stagedRelativePath)
            Source='Repository'
        }
    }
}
