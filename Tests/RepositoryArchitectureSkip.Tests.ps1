BeforeDiscovery {
    Import-Module (Join-Path (Split-Path $PSScriptRoot -Parent) 'OSDStage.psd1') -Force
}

Describe 'Architecture policy for repository staging' {
    InModuleScope OSDStage {
        BeforeEach {
            $script:targetRoot = Join-Path $TestDrive ([guid]::NewGuid().Guid)
            $script:repoCache = Join-Path $TestDrive ([guid]::NewGuid().Guid)
            $script:stageRootPath = Join-Path $script:targetRoot 'Windows/Temp/OSDStage'
            New-Item -ItemType Directory -Path $script:targetRoot | Out-Null
            $script:repoCatalog = [pscustomobject]@{
                SchemaVersion = 2
                Packages = @(
                    [pscustomobject]@{
                        Id = 'Legacy'; Aliases = @('OldId')
                        Architectures = @([pscustomobject]@{Architecture='x64';Manifest='Legacy/manifest.json'})
                    }
                    [pscustomobject]@{
                        Id = 'Portable'; Architectures = @([pscustomobject]@{Architecture='any';Manifest='Portable/manifest.json'})
                    }
                )
            }
            $script:legacyMetadata = [pscustomobject]@{
                SchemaVersion=2; Id='Legacy'; Architecture='x64'; Version='1.0'; PackageType='App'
                Payload=[pscustomobject]@{ FileName='Package.zip'; Sha256=('a' * 64) }
            }
            $script:OSDStageConfiguration = $null
            Set-OSDStageConfiguration -CatalogUri 'https://example.invalid/catalog.json' -RepositoryArchitectureMismatchAction Skip
            Mock Get-OSDStageHostArchitecture { 'arm64' }
            Mock Get-OSDStageCachePath { $script:repoCache }
            Mock Get-OSDStageManifest {
                if ($Uri) {
                    if ($Uri.AbsoluteUri.EndsWith('/catalog.json')) { return $script:repoCatalog }
                    if ($Uri.AbsoluteUri.EndsWith('/Legacy/manifest.json')) { return $script:legacyMetadata }
                    return [pscustomobject]@{
                        SchemaVersion=2; Id='Portable'; Version='1.0'; Architecture='any'; PackageType='Script'
                        Payload=[pscustomobject]@{ FileName='Package.zip'; Sha256=('a' * 64) }
                    }
                }
                Get-Content -LiteralPath $Path -Raw -ErrorAction Stop | ConvertFrom-Json
            }
            Mock Sync-OSDStageCache { throw 'Unexpected sync' }
            Mock Invoke-WebRequest { throw 'Unexpected download' }

            function New-ArchitectureCache {
                param([string]$EntryPoint='Package/Install.ps1', [string]$LegacyArchitecture='x64')
                Add-Type -AssemblyName System.IO.Compression
                Add-Type -AssemblyName System.IO.Compression.FileSystem
                $items = @(foreach ($id in 'Legacy','Portable') {
                    $folder = Join-Path $script:repoCache "Packages/$id"
                    New-Item -ItemType Directory -Path $folder -Force | Out-Null
                    $path = Join-Path $folder 'Package.zip'
                    $archive = [IO.Compression.ZipFile]::Open($path, [IO.Compression.ZipArchiveMode]::Create)
                    try { $null = $archive.CreateEntry($EntryPoint) } finally { $archive.Dispose() }
                    [pscustomobject]@{
                        Id=$id; Version='1.0'
                        Aliases=@(if ($id -eq 'Legacy') { 'OldId' })
                        Architecture=if ($id -eq 'Legacy') { $LegacyArchitecture } else { 'any' }
                        PackageType=if ($id -eq 'Legacy') { 'App' } else { 'Script' }
                        Payload=@{FileName='Package.zip'; Sha256=(Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash}
                    }
                })
                @{SchemaVersion=2;Packages=$items} | ConvertTo-Json -Depth 8 | Set-Content (Join-Path $script:repoCache 'CacheCatalog.json')
            }
        }
        AfterEach { $script:OSDStageConfiguration = $null }

        It 'keeps strict online and direct offline staging when Fail is active' {
            Set-OSDStageConfiguration -RepositoryArchitectureMismatchAction Fail
            { Test-OSDStageRepositoryAvailability Legacy -ThrowOnFailure } | Should -Throw '*No compatible*'
            New-ArchitectureCache
            { Add-OSDStage Legacy -WindowsPath $script:targetRoot -SkipCacheRefresh } | Should -Throw '*No compatible*'
            Test-Path $script:stageRootPath | Should -BeFalse
        }

        It 'deduplicates aliases and preserves compatible packages' {
            $script:legacyMetadata.PackageType = 'Script'
            $plan = Test-OSDStageRepositoryAvailability OldId,Legacy,Portable -ThrowOnFailure
            $plan.Valid | Should -BeTrue
            $plan.SkippedCount | Should -Be 1
            $plan.SkippedRepositoryPackages[0].Id | Should -Be 'Legacy'
            $plan.SkippedRepositoryPackages[0].PackageType | Should -Be 'Script'
            $plan.SkippedRepositoryPackages[0].RequestedName | Should -Be 'OldId'
            $plan.Packages[0].Available | Should -BeFalse
            $plan.Packages[0].Reason | Should -Be 'UnsupportedArchitecture'
            $plan.Packages[2].Available | Should -BeTrue
            $plan.UsesCacheFallback | Should -BeFalse
            Should -Invoke Sync-OSDStageCache -Exactly 0
        }

        It 'skips only the opposite variant in the other direction' {
            Mock Get-OSDStageHostArchitecture { 'x64' }
            $script:legacyMetadata.Architecture = 'arm64'
            $script:repoCatalog.Packages[0].Architectures[0].Architecture = 'arm64'
            $plan = Test-OSDStageRepositoryAvailability Legacy -ThrowOnFailure
            $plan.SkippedRepositoryPackages[0].TargetArchitecture | Should -Be 'x64'
            $plan.SkippedRepositoryPackages[0].AvailableArchitectures[0] | Should -Be 'arm64'
        }

        It 'never skips invalid selections or typed assets for <Case>' -TestCases @(
            @{Case='Missing'}, @{Case='Hash'}, @{Case='Shape'}, @{Case='Duplicate'}, @{Case='Unknown'}, @{Case='Version'},
            @{Case='Driver'}, @{Case='Certificate'}, @{Case='Font'}, @{Case='Wallpaper'}, @{Case='LockScreen'}
        ) {
            param($Case)
            New-ArchitectureCache
            switch ($Case) {
                'Missing'   { $script:repoCatalog.Packages = @() }
                'Hash'      { $script:legacyMetadata.Payload.Sha256 = 'invalid' }
                'Shape'     { $script:legacyMetadata.Architecture = @('x64') }
                'Duplicate' { $script:repoCatalog.Packages[0].Architectures *= 2 }
                'Unknown'   {
                    $script:legacyMetadata.Architecture='unknown'
                    $script:repoCatalog.Packages[0].Architectures[0].Architecture='unknown'
                }
                'Version'   { $script:legacyMetadata.Version = '' }
                default     { $script:legacyMetadata.PackageType = $Case }
            }
            $plan = Test-OSDStageRepositoryAvailability Legacy
            $plan.Valid | Should -BeFalse
            $plan.SkippedCount | Should -Be 0
            { Add-OSDStage Legacy -WindowsPath $script:targetRoot } | Should -Throw '*availability*'
            Should -Invoke Sync-OSDStageCache -Exactly 0
            Test-Path $script:stageRootPath | Should -BeFalse
        }

        It 'stages report metadata only without a cache, and keeps repeat staging idempotent' {
            Add-OSDStage Legacy -WindowsPath $script:targetRoot -WhatIf
            Should -Invoke Get-OSDStageManifest -Exactly 0
            @(Add-OSDStage OldId,Legacy -WindowsPath $script:targetRoot -WarningAction SilentlyContinue).Count | Should -Be 0
            Add-OSDStage Legacy -WindowsPath $script:targetRoot -WarningAction SilentlyContinue
            Should -Invoke Sync-OSDStageCache -Exactly 0
            Test-Path $script:repoCache | Should -BeFalse
            $result = Test-OSDStageDeployment -WindowsPath $script:targetRoot -RequireOfflineReady -ThrowOnFailure
            $result.PackageCount | Should -Be 0
            $result.SkippedRepositoryPackageCount | Should -Be 1
            $manifestPath = Join-Path $script:stageRootPath 'DeviceManifest.json'
            $manifest = Get-Content $manifestPath -Raw | ConvertFrom-Json
            $manifest.SkippedRepositoryPackages[0].TargetArchitecture = 'x64'
            $manifest | ConvertTo-Json -Depth 10 | Set-Content $manifestPath
            (Test-OSDStageDeployment -WindowsPath $script:targetRoot).Valid | Should -BeFalse
        }

        It 'synchronizes and stages only compatible online names for direct Add' {
            New-ArchitectureCache
            Mock Sync-OSDStageCache {}
            $staged = @(Add-OSDStage Legacy,Portable -WindowsPath $script:targetRoot -WarningAction SilentlyContinue)
            Should -Invoke Sync-OSDStageCache -Exactly 1 -ParameterFilter { $Name.Count -eq 1 -and $Name[0] -eq 'Portable' }
            $staged.Count | Should -Be 1
            $staged[0].Name | Should -Be 'Portable'
            Test-Path (Join-Path $script:stageRootPath 'Packages/Legacy') | Should -BeFalse
            $result = Test-OSDStageDeployment -WindowsPath $script:targetRoot -ThrowOnFailure
            $result.PackageCount | Should -Be 1
            $result.SkippedRepositoryPackageCount | Should -Be 1
        }

        It 'does not mask failed downloads with stale cache or a skip' {
            New-ArchitectureCache
            Mock Sync-OSDStageCache { throw 'SHA-256 validation failed' }
            { Add-OSDStage Legacy,Portable -WindowsPath $script:targetRoot } | Should -Throw '*SHA-256*'
            Test-Path $script:stageRootPath | Should -BeFalse
        }

        It 'requires intact cached archives for every offline selection' {
            New-ArchitectureCache
            $plan = Test-OSDStageRepositoryAvailability OldId,Portable -SkipCacheRefresh -ThrowOnFailure
            $plan.SkippedCount | Should -Be 1
            $plan.Packages[0].Source | Should -Be 'Cache'
            $staged = @(Add-OSDStage OldId,Portable -WindowsPath $script:targetRoot -SkipCacheRefresh -WarningAction SilentlyContinue)
            $staged.Count | Should -Be 1
            $staged[0].Name | Should -Be 'Portable'
            Set-Content (Join-Path $script:repoCache 'Packages/Legacy/Package.zip') 'tampered'
            { Test-OSDStageRepositoryAvailability Legacy -SkipCacheRefresh -ThrowOnFailure } | Should -Throw '*SHA-256*'
            Should -Invoke Get-OSDStageManifest -Exactly 0 -ParameterFilter { $Uri }
            Should -Invoke Sync-OSDStageCache -Exactly 0
        }

        It 'rejects a matching hash when the excluded cache entry lacks an install script' {
            New-ArchitectureCache -EntryPoint 'Package/Install.cmd'
            { Test-OSDStageRepositoryAvailability Legacy -SkipCacheRefresh -ThrowOnFailure } | Should -Throw '*Install.ps1*'
        }

        It 'rejects a conflict with an already queued ID and clears stale skips on compatible restaging' {
            New-ArchitectureCache -LegacyArchitecture 'arm64'
            Add-OSDStage Legacy -WindowsPath $script:targetRoot -WarningAction SilentlyContinue
            $null = Add-OSDStage Legacy -WindowsPath $script:targetRoot -SkipCacheRefresh
            $result = Test-OSDStageDeployment -WindowsPath $script:targetRoot -ThrowOnFailure
            $result.PackageCount | Should -Be 1
            $result.SkippedRepositoryPackageCount | Should -Be 0
            { Add-OSDStage Legacy -WindowsPath $script:targetRoot } | Should -Throw '*already staged*'
        }
    }
}
