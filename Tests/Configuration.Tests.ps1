Describe 'OSDStage configuration' {
    BeforeEach {
        $script:moduleRoot = Split-Path -Path $PSScriptRoot -Parent
        $script:manifestPath = Join-Path $script:moduleRoot 'OSDStage.psd1'
        Remove-Module OSDStage -Force -ErrorAction SilentlyContinue
        Import-Module $script:manifestPath -Force
    }

    It 'is silent by default when setting configuration' {
        @(Set-OSDStageConfiguration -CleanupMode Never).Count | Should -Be 0
    }

    It 'returns the effective configuration with PassThru' {
        $result = Set-OSDStageConfiguration -CleanupMode Never -CacheVolumeLabel TestCache -ResultPath 'C:\OSDStage\Latest.json' -PassThru
        $result.CleanupMode | Should -Be 'Never'
        $result.CacheVolumeLabel | Should -Be 'TestCache'
        $result.ResultPath | Should -Be 'C:\OSDStage\Latest.json'
    }

    It 'preserves values that were not changed' {
        Set-OSDStageConfiguration -CacheVolumeLabel TestCache
        Set-OSDStageConfiguration -CleanupMode Never
        $result = Get-OSDStageConfiguration
        $result.CacheVolumeLabel | Should -Be 'TestCache'
        $result.CleanupMode | Should -Be 'Never'
    }

    It 'requires compatible repository packages unless this session opts into skipping' {
        (Get-OSDStageConfiguration).RepositoryArchitectureMismatchAction | Should -BeExactly 'Fail'
        $result = Set-OSDStageConfiguration -RepositoryArchitectureMismatchAction skip -PassThru
        $result.RepositoryArchitectureMismatchAction | Should -BeExactly 'Skip'
        Set-OSDStageConfiguration -CleanupMode Never
        (Get-OSDStageConfiguration).RepositoryArchitectureMismatchAction | Should -BeExactly 'Skip'
        Set-OSDStageConfiguration -RepositoryArchitectureMismatchAction Fail
        (Get-OSDStageConfiguration).RepositoryArchitectureMismatchAction | Should -BeExactly 'Fail'
    }

    It 'leaves the session unchanged if the architecture action or another setting is invalid' {
        $before = Get-OSDStageConfiguration | ConvertTo-Json -Compress
        { Set-OSDStageConfiguration -RepositoryArchitectureMismatchAction Ignore -CleanupMode Never } | Should -Throw
        { Set-OSDStageConfiguration -RepositoryArchitectureMismatchAction Skip -EnableBuiltIns $false -EnableRepository $false } | Should -Throw
        (Get-OSDStageConfiguration | ConvertTo-Json -Compress) | Should -Be $before
    }

    It 'accepts target output directories without expanding environment variables' {
        $result = Set-OSDStageConfiguration -LogDirectory '%ProgramData%\Company Logs\' -ResultDirectory '%SystemDrive%/Deployment.v1/Results/' -PassThru
        $result.LogPath | Should -Be '%ProgramData%\Company Logs\Runtime.log'
        $result.ResultPath | Should -Be '%SystemDrive%\Deployment.v1\Results\Latest.json'
        (Get-OSDStageConfiguration).ResultPath | Should -Be $result.ResultPath
    }

    It 'keeps the existing default paths and supports mixed directory and explicit file settings' {
        $initial = Get-OSDStageConfiguration
        $initial.LogPath | Should -Be '%ProgramData%\OSDStage\Logs\Runtime.log'
        $initial.ResultPath | Should -Be '%ProgramData%\OSDStage\Results\Latest.json'
        $result = Set-OSDStageConfiguration -LogDirectory 'D:\' -ResultPath 'C:\Evidence\Custom.json' -PassThru
        $result.LogPath | Should -Be 'D:\Runtime.log'
        $result.ResultPath | Should -Be 'C:\Evidence\Custom.json'
        $result = Set-OSDStageConfiguration -LogPath 'C:\Evidence\Custom.log' -ResultDirectory '\\server\share\Results\' -PassThru
        $result.LogPath | Should -Be 'C:\Evidence\Custom.log'
        $result.ResultPath | Should -Be '\\server\share\Results\Latest.json'
        $result = Set-OSDStageConfiguration -ResultPath 'C:\Evidence\Other.json' -PassThru
        $result.ResultPath | Should -Be 'C:\Evidence\Other.json'
        $result.LogPath | Should -Be 'C:\Evidence\Custom.log'
    }

    It 'rejects conflicting path and directory parameters without updating other settings' {
        $before = Get-OSDStageConfiguration | ConvertTo-Json -Compress
        { Set-OSDStageConfiguration -CleanupMode Never -LogPath 'C:\Custom.log' -LogDirectory 'C:\Logs' } | Should -Throw '*either LogDirectory or LogPath*'
        { Set-OSDStageConfiguration -ResultPath 'C:\Custom.json' -ResultDirectory 'C:\Results' } | Should -Throw '*either ResultDirectory or ResultPath*'
        (Get-OSDStageConfiguration | ConvertTo-Json -Compress) | Should -Be $before
    }

    It 'rejects invalid directory syntax without committing partial updates' {
        $before = Get-OSDStageConfiguration | ConvertTo-Json -Compress
        foreach ($invalid in @(' ', 'relative\folder', 'C:relative', '\relative', 'HKLM:\Software', 'C:\Logs\*', '\\server', 'C:\Bad|Path')) {
            { Set-OSDStageConfiguration -LogDirectory 'D:\Logs' -ResultDirectory $invalid -CleanupMode Never } | Should -Throw '*fully qualified Windows output directory*'
            (Get-OSDStageConfiguration | ConvertTo-Json -Compress) | Should -Be $before
        }
    }

    It 'records effective file paths in the runtime manifest without creating target directories' {
        InModuleScope OSDStage {
            $logDirectory = Join-Path $TestDrive 'NotYetCreated\Logs'
            $resultDirectory = Join-Path $TestDrive 'NotYetCreated\Results'
            Set-OSDStageConfiguration -LogDirectory $logDirectory -ResultDirectory $resultDirectory
            $manifest = Set-OSDStageManifestRuntimeConfiguration -Manifest ([pscustomobject]@{})
            $manifest.Runtime.LogPath | Should -Be (Join-Path $logDirectory 'Runtime.log')
            $manifest.Runtime.ResultPath | Should -Be (Join-Path $resultDirectory 'Latest.json')
            $manifest.Runtime.PSObject.Properties.Name | Should -Not -Contain 'LogDirectory'
            $manifest.Runtime.PSObject.Properties.Name | Should -Not -Contain 'ResultDirectory'
            (Test-Path -LiteralPath (Join-Path $TestDrive 'NotYetCreated')) | Should -BeFalse
        }
    }

    It 'reads a deployment result using the configured result directory' {
        $directory = Join-Path $TestDrive 'Evidence'
        New-Item -ItemType Directory -Path $directory -Force | Out-Null
        $path = Join-Path $directory 'Latest.json'
        @{SchemaVersion='2.0';Status='Succeeded'} | ConvertTo-Json | Set-Content -LiteralPath $path -Encoding UTF8
        Set-OSDStageConfiguration -ResultDirectory $directory
        $result = Get-OSDStageDeploymentResult
        $result.Status | Should -Be 'Succeeded'
        $result.ResultPath | Should -Be $path
    }

    It 'rejects non-http catalog schemes' {
        { Set-OSDStageConfiguration -CatalogUri 'file:///C:/catalog.json' } | Should -Throw '*HTTP or HTTPS*'
    }

    It 'adds and preserves one deployment identity with complete runtime settings' {
        InModuleScope OSDStage {
            $manifest = Set-OSDStageManifestRuntimeConfiguration -Manifest ([pscustomobject]@{})
            $deploymentId = [guid]::Empty
            [guid]::TryParse([string]$manifest.DeploymentId, [ref]$deploymentId) | Should -BeTrue
            $manifest.Runtime.ResultPath | Should -Be '%ProgramData%\OSDStage\Results\Latest.json'
            $release = & (Join-Path $moduleRoot 'build/Get-ReleaseVersion.ps1')
            $manifest.Runtime.ModuleVersion | Should -Be $release.Version

            $second = Set-OSDStageManifestRuntimeConfiguration -Manifest $manifest
            $second.DeploymentId | Should -Be $deploymentId.Guid
        }
    }
}
