BeforeAll {
    # Text assertions must behave identically in interactive terminals and CI.
    $previousNoColor = $env:NO_COLOR
    $env:NO_COLOR = '1'
    $root = Split-Path $PSScriptRoot -Parent
    Import-Module (Join-Path $root 'OSDStage.psd1') -Force -ErrorAction Stop
    function Format-Summary($value) {
        (($value | Out-String -Width 240).Trim() -replace '^\[\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\] ', '')
    }
    function New-Result([string]$type, [hashtable]$fields) {
        $result = [pscustomobject]$fields
        $result.PSObject.TypeNames.Insert(0, ('OSDStage.' + $type))
        $result
    }
}

AfterAll { $env:NO_COLOR = $previousNoColor }

Describe 'Compact default console output' {
    It 'keeps typed objects, JSON and explicit detail views unchanged' {
        $result = New-Result StagedApp @{ Name='FileSystem'; OperationCount=9; WindowsPath='C:\'; StagedPath='C:\stage'; Paths=@('a','b') }
        $before = $result | ConvertTo-Json -Depth 8 -Compress
        Format-Summary $result | Should -Be '[INFO] Staged FileSystem: 9 operations queued on C:\'
        ($result | ConvertTo-Json -Depth 8 -Compress) | Should -Be $before
        ($result | Format-List * | Out-String) | Should -Match 'StagedPath\s+: C:\\stage'
        $result.Paths.Count | Should -Be 2
        $result.PSObject.TypeNames | Should -Contain 'OSDStage.StagedApp'
    }

    It 'formats mixed result types as separate status lines without tables' {
        $values = @(
            New-Result StagedApp @{Name='7Zip'; WindowsPath='C:\'}
            New-Result BuiltInCache @{Id='7Zip'; Version='26.05'; Architecture='x64'; Updated=$false}
            New-Result DeploymentValidation @{Valid=$true; PackageCount=1; OfflineReady=$true; NetworkRequired=$false}
        )
        $text = ($values | Out-String -Width 240).Trim()
        $text | Should -Not -Match '\r?\n\s*\r?\n'
        $lines = @($text -split '\r?\n')
        $lines.Count | Should -Be 3
        $lines[0] | Should -Match '^\[\d{4}-.*\] \[INFO\] Staged 7Zip'
        $lines[1] | Should -Match '\[INFO\] Reused cache: 7Zip \(26\.05, x64\)$'
        $lines[2] | Should -Match '\[INFO\] Deployment ready: 1 packages; offline ready, network not required\.$'
    }

    It 'describes acquisition evidence without changing the source object' {
        $app = New-Result StagedApp @{Name='7Zip';Source='BuiltIn';CacheAvailable=$true;WindowsPath='C:\'}
        $before = $app | ConvertTo-Json -Compress
        Format-Summary $app | Should -Match '\| USB cache \(local fallback\)$'
        ($app | ConvertTo-Json -Compress) | Should -Be $before
        Format-Summary (New-Result StagedApp @{Name='MicrosoftTeams';Source='BuiltIn';CacheAvailable=$true;WindowsPath='C:\'}) | Should -Match '\| USB cache candidate$'
        Format-Summary (New-Result StagedApp @{Name='MicrosoftCompanyPortal';Source='BuiltIn';CacheAvailable=$true;WindowsPath='C:\'}) | Should -Match '\| Local payload \(USB cache\)$'
        Format-Summary (New-Result StagedApp @{Name='7Zip';Source='BuiltIn';CacheAvailable=$false;CachePath='D:\OSDStage';WindowsPath='C:\'}) | Should -Match '\| Online \(pending\)$'
        Format-Summary (New-Result StagedApp @{Name='Example';Source='Repository';PackageType='App';WindowsPath='C:\'}) | Should -Match '\| Local payload$'
        Format-Summary (New-Result StagedApp @{Name='RegistrySettings';Source='BuiltIn';OperationCount=3;WindowsPath='C:\'}) | Should -Not -Match '\|'
    }

    It 'warns once after app-specific USB cache evidence, not media detection' {
        $module = Get-Module OSDStage
        $records = & $module {
            $script:OSDStageCacheMediaWarningShown = $false
            try {
                Write-OSDStageCacheMediaWarning -Result ([pscustomobject]@{CacheAvailable=$false}) -CachePath 'D:\OSDStage' 3>&1
                Write-OSDStageCacheMediaWarning -Result ([pscustomobject]@{CacheAvailable=$true}) -CachePath $null 3>&1
                Write-OSDStageCacheMediaWarning -Result ([pscustomobject]@{CacheAvailable=$true}) -CachePath 'D:\OSDStage' 3>&1
                Write-OSDStageCacheMediaWarning -Result ([pscustomobject]@{CacheAvailable=$true}) -CachePath 'D:\OSDStage' 3>&1
            }
            finally { $script:OSDStageCacheMediaWarningShown = $false }
        }
        @($records).Count | Should -Be 1
        $records[0] | Should -BeOfType ([System.Management.Automation.WarningRecord])
        [string]$records[0] | Should -Match '^\[\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\] \[WARN\] Keep the USB flash drive connected'
        [string]$records[0] | Should -Not -Match '\x1b'
    }

    It 'keeps the first visible USB warning after suppressed calls during staging' {
        InModuleScope OSDStage {
            $script:OSDStageCacheMediaWarningShown = $false
            Mock Get-OSDStageCachePath { Join-Path $TestDrive 'UsbCache' }
            $target = Join-Path $TestDrive 'WindowsVolume'
            $cache = Join-Path $TestDrive 'UsbCache/BuiltIn/7Zip/x64'
            New-Item -ItemType Directory -Path $target,$cache -Force | Out-Null
            $options = @{ WindowsPath=$target; Architecture='x64'; Confirm=$false }
            try {
                $pending = @(Add-OSDStage7Zip @options 3>&1)
                $pending.Count | Should -Be 1
                $pending[0].CacheAvailable | Should -BeFalse
                $file = Join-Path $cache '7z2604-x64.exe'
                Set-Content -LiteralPath $file -Value 'offline fixture' -Encoding ASCII
                $payload = Get-Item -LiteralPath $file
                @{
                    Id='7Zip'; Architecture='x64'; PayloadFileName=$payload.Name
                    Size=$payload.Length; Sha256=(Get-FileHash -LiteralPath $file).Hash
                } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $cache 'CacheInfo.json') -Encoding UTF8

                foreach ($action in 'Ignore','SilentlyContinue') {
                    $quiet = @(Add-OSDStage7Zip @options -WarningAction $action -WarningVariable captured 3>&1)
                    $quiet.Count | Should -Be 1
                    $quiet[0].CacheAvailable | Should -BeTrue
                    $captured.Count | Should -Be 1
                    [string]$captured[0] | Should -Match 'Keep the USB flash drive connected'
                    $script:OSDStageCacheMediaWarningShown | Should -BeFalse
                }
                $first = @(Add-OSDStage7Zip @options -WarningAction Continue 3>&1)
                $first.Count | Should -Be 2
                $first[0] | Should -BeOfType ([System.Management.Automation.WarningRecord])
                $first[1].PSObject.TypeNames | Should -Contain 'OSDStage.StagedApp'
                $first[1].CacheAvailable | Should -BeTrue
                Test-Path -LiteralPath (Join-Path $first[1].StagedPath $payload.Name) | Should -BeTrue
                $next = @(Add-OSDStage7Zip @options -WarningAction Continue 3>&1)
                $next.Count | Should -Be 1
                $next[0].PSObject.TypeNames | Should -Contain 'OSDStage.StagedApp'
            }
            finally { $script:OSDStageCacheMediaWarningShown = $false }
        }
    }

    It 'respects NO_COLOR, propagates WarningAction Stop and restores the host warning style' {
        InModuleScope OSDStage {
            Get-OSDStageCacheWarningStyle | Should -BeNullOrEmpty
            $script:OSDStageCacheMediaWarningShown = $false
            $cached = [pscustomobject]@{CacheAvailable=$true}
            $hasStyle = $PSVersionTable.PSVersion -ge [version]'7.2'
            if ($hasStyle) {
                $saved = $PSStyle.Formatting.Warning
                Mock Get-OSDStageCacheWarningStyle { $PSStyle }
            }
            try {
                { Write-OSDStageCacheMediaWarning $cached 'D:\OSDStage' -WarningAction Stop 3>$null } | Should -Throw '*Keep the USB flash drive connected*'
                if ($hasStyle) { $PSStyle.Formatting.Warning | Should -BeExactly $saved }
                $script:OSDStageCacheMediaWarningShown = $false
                $record = Write-OSDStageCacheMediaWarning $cached 'D:\OSDStage' -WarningAction Continue 3>&1
                $record | Should -BeOfType ([System.Management.Automation.WarningRecord])
                [string]$record | Should -Not -Match '\x1b'
                if ($hasStyle) { $PSStyle.Formatting.Warning | Should -BeExactly $saved }
            }
            finally {
                if ($hasStyle) { $PSStyle.Formatting.Warning = $saved }
                $script:OSDStageCacheMediaWarningShown = $false
            }
        }
    }

    It 'includes manifest counts and the selected final action only when present' {
        $item = New-Result DeploymentValidation @{Valid=$true;PackageCount=5;OfflineReady=$false;NetworkRequired=$true;AppCount=2;ConfigurationCount=1;WindowsUpdateCount=1;OtherPackageCount=1;FinalAction='Reboot'}
        Format-Summary $item | Should -Be '[INFO] Deployment ready: 5 packages; offline not ready, network required; apps 2, configuration 1, Windows Update 1, other 1; final action Reboot.'
    }

    It 'shows repository availability without implying downloads have been tested' {
        $package = [pscustomobject]@{Name='Example';Available=$true;CatalogDetail='sensitive'}
        Format-Summary (New-Result RepositoryAvailability @{Valid=$true;UsesCacheFallback=$false;Packages=@($package)}) | Should -Match 'compatible catalog metadata; downloads not tested'
        Format-Summary (New-Result RepositoryAvailability @{Valid=$true;UsesCacheFallback=$true;Packages=@($package)}) | Should -Match '^\[WARN\].*validated cache'
        $package.Available=$false
        $summary = Format-Summary (New-Result RepositoryAvailability @{Valid=$false;Packages=@($package)})
        $summary | Should -Match '^\[ERROR\].*Example'
        $summary | Should -Not -Match 'sensitive'
    }

    It 'uses local display timestamps and dense lines for consecutive commands' {
        $before = (Get-Date).AddSeconds(-1)
        $text = (& { Get-OSDStageConfiguration; Get-OSDStageConfiguration } | Out-String -Width 240).Trim()
        $after = (Get-Date).AddSeconds(1)
        $lines = @($text -split '\r?\n')
        $lines.Count | Should -Be 2
        foreach ($line in $lines) {
            $line | Should -Match '^\[\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\] \[INFO\] '
            $timestamp = [datetime]::ParseExact($line.Substring(1,19), 'yyyy-MM-ddTHH:mm:ss', [cultureinfo]::InvariantCulture)
            $timestamp | Should -BeGreaterOrEqual $before
            $timestamp | Should -BeLessOrEqual $after
        }
    }

    It 'respects NO_COLOR without changing the host foreground or background' {
        $previous = $env:NO_COLOR
        $foreground = $Host.UI.RawUI.ForegroundColor
        $background = $Host.UI.RawUI.BackgroundColor
        try {
            $env:NO_COLOR = '1'
            $text = New-Result StagedApp @{Name='Example';WindowsPath='C:\'} | Out-String -Width 240
            $text | Should -Not -Match ([string][char]27)
            $text | Should -Match '\[INFO\] Staged Example'
            $Host.UI.RawUI.ForegroundColor | Should -Be $foreground
            $Host.UI.RawUI.BackgroundColor | Should -Be $background
        }
        finally { $env:NO_COLOR = $previous }
    }

    It 'does not claim reuse without explicit evidence' {
        Format-Summary (New-Result BuiltInCache @{Id='Microsoft365Apps'; Cached=$true}) | Should -Match '^\[INFO\] Synchronized cache:'
        Format-Summary (New-Result BuiltInCache @{Id='7Zip'; Updated=$true}) | Should -Match '^\[INFO\] Updated cache:'
        Format-Summary (New-Result BuiltInCache @{Id='MicrosoftCompanyPortal'; Updated=$false; CacheReused=$true}) | Should -Match 'validated cache fallback'
    }

    It 'shows invalid and unavailable results rather than green success' {
        Format-Summary (New-Result CacheValidation @{CacheAvailable=$false; Valid=$false}) | Should -Be '[ERROR] Cache not found.'
        Format-Summary (New-Result CacheValidation @{CacheAvailable=$true; Valid=$false; EntryCount=2; ValidEntryCount=1; InvalidEntryCount=1; SignatureChecksRequested=$true; SignatureChecksComplete=$false}) | Should -Be '[ERROR] Cache invalid: 1/2 valid, 1 invalid; signatures incomplete.'
        Format-Summary (New-Result CacheEntry @{Id='Broken'; Valid=$null}) | Should -Match '^\[WARN\].*UNKNOWN'
        Format-Summary (New-Result CacheEntry @{Id='Unsigned'; Valid=$true; SignatureStatus='NotTrusted'}) | Should -Match '^\[WARN\].*signature NotTrusted'
        Format-Summary (New-Result DeploymentValidation @{Valid=$false; PackageCount=1; Checks=@([pscustomobject]@{Name='PayloadIntegrity';Required=$true;Passed=$false;Message='sensitive error'})}) | Should -Match 'failed checks: PayloadIntegrity'
        Format-Summary (New-Result RepositoryValidation @{Id='Broken';Valid=$false;HashValid=$false;Orphaned=$true}) | Should -Match 'failed: HashValid, Orphaned'
        Format-Summary (New-Result PackageValidation @{PackagePath='Package.zip';PackageType='Script';Valid=$false;PackageFolderExists=$true;InstallPs1Exists=$false}) | Should -Match 'Install.ps1 missing'
    }

    It 'omits configuration values, content, raw errors and credentials from summaries' {
        $secret = 'DO-NOT-DISPLAY'
        $objects = @(
            New-Result Configuration @{CatalogUri="https://user:$secret@example.test/catalog?sig=$secret";LogPath=$secret; ResultPath=$secret; EnableBuiltIns=$true;EnableRepository=$true;CleanupMode='Never'}
            New-Result CatalogStatus @{Uri="https://example.test/?sig=$secret";Available=$true;Enabled=$true;PackageCount=2;SchemaVersion=2}
            New-Result StagedApp @{Name='WiFiProfiles';WindowsPath='C:\';Content=$secret;Operations=@(@{Value=$secret})}
            New-Result PackageValidation @{PackagePath='Package.zip';PackageType='Driver';Valid=$false;Error=$secret}
            New-Result CacheHealth @{CacheAvailable=$true;Healthy=$false;CatalogError=$secret;CacheCatalogError=$secret}
        )
        ($objects | Out-String -Width 240) | Should -Not -Match $secret
    }

    It 'removes metadata newlines and ANSI escapes' {
        $result = New-Result StagedApp @{Name="Test`nInjected$([char]27)[31m";WindowsPath='C:\'}
        Format-Summary $result | Should -Be '[INFO] Staged Test Injected: queued for SetupComplete on C:\'
    }

    It 'preserves normal FileInfo formatting and only formats repository sync results' {
        $path = Join-Path $TestDrive 'CacheCatalog.json'
        '{}' | Set-Content $path
        $file = Get-Item $path
        Format-Summary $file | Should -Not -Match 'Repository cache synchronized'
        $file.PSObject.TypeNames.Insert(0, 'OSDStage.RepositorySync')
        Format-Summary $file | Should -Match '^\[INFO\] Repository cache synchronized'
        $file | Should -BeOfType ([IO.FileInfo])
        $file.FullName | Should -Be $path
    }

    It 'preserves configuration success stream and suppressible information output' {
        $information = @()
        $result = @(Set-OSDStageConfiguration -CleanupMode Never -InformationVariable information -InformationAction SilentlyContinue)
        $result.Count | Should -Be 0
        @($information).Count | Should -Be 1
        [string]$information[0] | Should -Match '^\[\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\] \[INFO\] Session configuration updated\.$'
        @(Set-OSDStageConfiguration -InformationAction Ignore 6>&1).Count | Should -Be 0
        $information = @()
        $result = @(Set-OSDStageConfiguration -CleanupMode OnSuccess -PassThru -InformationVariable information)
        $result.Count | Should -Be 1
        @($information).Count | Should -Be 0
        $result[0].CleanupMode | Should -Be 'OnSuccess'
        $result[0].PSObject.TypeNames | Should -Contain 'OSDStage.Configuration'
        Format-Summary $result[0] | Should -Be '[INFO] Session configuration updated.'
    }

    It 'does not create a repository or claim success for WhatIf' {
        $path = Join-Path $TestDrive 'planned'
        $result = New-OSDStageRepository -Path $path -WhatIf
        Test-Path $path | Should -BeFalse
        $result.Path | Should -Be $path
        Format-Summary $result | Should -Match '^\[INFO\].*[Nn]ot applied'
        $actual = New-OSDStageRepository -Path $path -Confirm:$false
        Format-Summary $actual | Should -Match '^\[INFO\] Repository ready:'
    }

    It 'reports actual removals and review counts, including a zero-removal run' {
        Format-Summary (New-Result CacheClearResult @{Removed=@();Review=@()}) | Should -Be '[INFO] Cache cleanup: 0 items removed, 0 preserved for review.'
        Format-Summary (New-Result CacheClearResult @{Removed=@('a','b');Review=@('c')}) | Should -Be '[WARN] Cache cleanup: 2 items removed, 1 preserved for review.'
        Format-Summary (New-Result CacheClearPlan @{Scope='All';Removed=@()}) | Should -Match '^\[INFO\].*[Nn]ot applied'
        Format-Summary (New-Result UnstagedApps @{Changed=$false;Removed=@();Remaining=@('a')}) | Should -Be '[INFO] Queue unchanged: 0 removed, 1 remaining.'
    }

    It 'formats all declared result types without requiring module functions' {
        [xml]$format = Get-Content (Join-Path $root 'OSDStage.format.ps1xml') -Raw
        $types = @($format.Configuration.ViewDefinitions.View.ViewSelectedBy.TypeName)
        Remove-Module OSDStage -Force
        # Load only the view, proving it needs no public/private helper functions.
        Update-FormatData -PrependPath (Join-Path $root 'OSDStage.format.ps1xml')
        try {
            foreach ($type in $types) {
                $result = New-Result ($type -replace '^OSDStage\.','') @{Name='Example';Id='Example'}
                $text = $result | Format-Custom -View OSDStage.Summary -DisplayError -ShowError | Out-String -Width 240
                $text.Trim() | Should -Match '^\[' -Because $type
                $text | Should -Not -Match '#ERR|Error formatting|PropertyNotFound|InvalidOperation' -Because $type
            }
        }
        finally { Import-Module (Join-Path $root 'OSDStage.psd1') -Force }
    }

    It 'ships the format data in the built module' {
        $build = & (Join-Path $root 'build/Build-Module.ps1') -OutputPath (Join-Path $TestDrive 'package')
        Test-Path (Join-Path $build.Path 'OSDStage.format.ps1xml') | Should -BeTrue
        try {
            Format-Summary (Get-OSDStageConfiguration) | Should -Match '^\[INFO\] Session configuration:'
            (Get-Module OSDStage).Path | Should -Be (Join-Path $build.Path 'OSDStage.psm1')
        }
        finally {
            Remove-Module OSDStage -Force
            Import-Module (Join-Path $root 'OSDStage.psd1') -Force
        }
    }
}
