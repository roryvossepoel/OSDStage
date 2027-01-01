Describe 'Repository architecture exclusions in deployment evidence' {
    BeforeAll {
        $script:runtime = Join-Path (Split-Path $PSScriptRoot -Parent) 'Runtime'
        . (Join-Path $script:runtime 'OSDStagePayloadFile.ps1')
        . (Join-Path $script:runtime 'OSDStageDeliveryReport.ps1')
        . (Join-Path $script:runtime 'OSDStageRecovery.ps1')
    }

    BeforeEach {
        $script:directory = Join-Path $TestDrive ([guid]::NewGuid().Guid)
        New-Item -ItemType Directory -Path $directory | Out-Null
        $script:manifest = [pscustomobject]@{
            DeploymentId=[guid]::NewGuid().Guid
            Runtime=[pscustomobject]@{
                ModuleVersion='test'; ManualRecovery=$true; CleanupMode='Never'; PreventSleep=$false
                CacheVolumeLabel='OSDCloud'; FinalAction='None'
                LogPath=(Join-Path $directory 'Runtime.log'); ResultPath=(Join-Path $directory 'Latest.json')
            }
            Packages=@()
            SkippedRepositoryPackages=@([pscustomobject]@{
                Id='MicrosoftCMTrace'; PackageType='App'; RequestedName='CMTrace'
                TargetArchitecture='arm64'; AvailableArchitectures=@('x64')
                Reason='UnsupportedArchitecture'; Status='Skipped'; Extra='omit-this-field'
            })
        }
        $script:result = [pscustomobject]@{
            DeploymentId=$manifest.DeploymentId; SchemaVersion='2.0'; Status='Succeeded'; RebootRequired=$false
            StartedAtUtc='2026-11-03T07:00:00Z'; CompletedAtUtc='2026-11-03T07:01:00Z'
            ExpectedPackageCount=0; Packages=@()
        }
        Mock Get-OSDStageReportDevice { [pscustomobject]@{ CollectionStatus='Available' } }
    }

    It 'completes PreInstall and Runner with no executable packages and preserves the exclusion' {
        $manifest | ConvertTo-Json -Depth 8 | Set-Content (Join-Path $directory 'DeviceManifest.json') -Encoding UTF8
        foreach ($phase in @('PreInstall','Runner')) {
            & (Get-Process -Id $PID).Path -NoProfile -NonInteractive -ExecutionPolicy Bypass -File (Join-Path $runtime "Invoke-OSDStage$phase.ps1") -StagedPath $directory
            $LASTEXITCODE | Should -Be 0
            $report = Get-Content (Join-Path $directory 'DeliveryReport.json') -Raw | ConvertFrom-Json
            $report.ExecutionStatus | Should -Be 'Succeeded'
            $report.Counts.SkippedRepository | Should -Be 1
            $report.SkippedRepositoryPackages[0].Id | Should -Be 'MicrosoftCMTrace'
        }
        $latest = Get-Content $manifest.Runtime.ResultPath -Raw | ConvertFrom-Json
        $latest.Status | Should -Be 'Succeeded'
        $latest.ExpectedPackageCount | Should -Be 0
        $latest.Packages.Count | Should -Be 0
        $latest.PreInstall.Packages.Count | Should -Be 0
        $latest.SkippedPackageCount | Should -Be 0
        $latest.UnsuccessfulPackageCount | Should -Be 0
        $latest.SkippedRepositoryPackageCount | Should -Be 1
        $latest.SkippedRepositoryPackages[0].Reason | Should -Be 'UnsupportedArchitecture'
        $latest.SkippedRepositoryPackages[0].Status | Should -Be 'Skipped'
        $latest.SkippedRepositoryPackages[0].AvailableArchitectures[0] | Should -Be 'x64'
        $latest.SkippedRepositoryPackages[0].PSObject.Properties.Name | Should -Not -Contain 'Extra'
        (New-OSDStageDeliveryReport $latest $manifest $directory).Status | Should -Be 'Succeeded'
    }

    It 'shows skipped IDs separately from successful staged packages in JSON and HTML' {
        $manifest.Packages = @([pscustomobject]@{Id='Native';PackageType='App';Source='Repository'})
        $manifest.SkippedRepositoryPackages += [pscustomobject]@{
            Id='Legacy'; PackageType='Script'; TargetArchitecture='arm64'; AvailableArchitectures=@('x64')
            Reason='UnsupportedArchitecture'; Status='Skipped'; RequestedName='Legacy'
        }
        $result.ExpectedPackageCount = 1
        $result.Packages = @([pscustomobject]@{Id='Native';PackageType='App';Source='Repository';Status='Succeeded'})
        Write-OSDStageDeliveryReport $result $manifest $directory
        $json = Get-Content (Join-Path $directory 'DeliveryReport.json') -Raw
        $report = $json | ConvertFrom-Json
        $report.Status | Should -Be 'Succeeded'
        $report.Counts.Expected | Should -Be 1
        $report.Counts.Succeeded | Should -Be 1
        $report.Counts.Skipped | Should -Be 0
        $report.Counts.SkippedRepository | Should -Be 2
        $report.SkippedRepositoryPackages[0].Reason | Should -Be 'UnsupportedArchitecture'
        $report.SkippedRepositoryPackages[0].AvailableArchitectures[0] | Should -Be 'x64'
        $json | Should -Not -Match 'omit-this-field'
        $html = Get-Content (Join-Path $directory 'DeliveryReport.html') -Raw
        $html | Should -Match 'Repository packages skipped in WinPE \(2\)'
        $html | Should -Match 'MicrosoftCMTrace.+>Skipped<.+Unsupported architecture.+arm64.+x64'
        $html | Should -Match 'Legacy.+arm64.+x64'
    }

    It 'preserves runtime failure and selects only staged packages for recovery' {
        $manifest.Packages = @([pscustomobject]@{Id='FailedApp'}, [pscustomobject]@{Id='BlockedApp'})
        $result.Status = 'Failed'
        $result.ExpectedPackageCount = 2
        $result.Packages = @([pscustomobject]@{Id='FailedApp';Status='Failed'}, [pscustomobject]@{Id='BlockedApp';Status='Skipped'})
        $report = New-OSDStageDeliveryReport $result $manifest $directory
        $report.Status | Should -Be 'Failed'
        $report.Counts.Skipped | Should -Be 1
        $report.Counts.SkippedRepository | Should -Be 1
        ((Get-OSDStageRecoveryPlan $manifest $result).PendingIds -join ',') | Should -Be 'FailedApp,BlockedApp'
    }

    It 'does not import exclusions from another deployment' {
        $result.DeploymentId = [guid]::NewGuid().Guid
        $report = New-OSDStageDeliveryReport $result $manifest $directory
        $report.PSObject.Properties.Name | Should -Not -Contain 'SkippedRepositoryPackages'
        (ConvertTo-OSDStageReportHtml $report) | Should -Not -Match 'MicrosoftCMTrace'
    }

    It 'accepts legacy manifests and a valid reverse architecture exclusion' {
        Test-OSDStageSkippedRepositoryPackages -Manifest @{Packages=@()} | Should -BeTrue
        Test-OSDStageSkippedRepositoryPackages -Manifest @{Packages=@();SkippedRepositoryPackages=@()} | Should -BeTrue
        $manifest.SkippedRepositoryPackages[0].TargetArchitecture = 'x64'
        $manifest.SkippedRepositoryPackages[0].AvailableArchitectures = @('arm64')
        Test-OSDStageSkippedRepositoryPackages -Manifest $manifest | Should -BeTrue
    }

    It 'rejects malformed or contradictory exclusions for <Field>' -TestCases @(
        @{Field='Id';Value='Unsafe..Id'}
        @{Field='RequestedName';Value='invalid/name'}
        @{Field='PackageType';Value='Driver'}
        @{Field='TargetArchitecture';Value='any'}
        @{Field='AvailableArchitectures';Value='x64'}
        @{Field='AvailableArchitectures';Value=@('arm64')}
        @{Field='AvailableArchitectures';Value=@('x64','arm64')}
        @{Field='AvailableArchitectures';Value=@('any')}
        @{Field='Status';Value='Succeeded'}
        @{Field='Reason';Value='Missing'}
    ) {
        param($Field,$Value)
        $manifest.SkippedRepositoryPackages[0].$Field = $Value
        Test-OSDStageSkippedRepositoryPackages -Manifest $manifest | Should -BeFalse
    }

    It 'rejects duplicate or staged IDs regardless of case' {
        $manifest.SkippedRepositoryPackages += $manifest.SkippedRepositoryPackages[0]
        Test-OSDStageSkippedRepositoryPackages -Manifest $manifest | Should -BeFalse
        $manifest.SkippedRepositoryPackages = @($manifest.SkippedRepositoryPackages[0])
        $manifest.Packages = @([pscustomobject]@{Id='microsoftcmtrace'})
        Test-OSDStageSkippedRepositoryPackages -Manifest $manifest | Should -BeFalse
    }

    It 'requires an explicit queue and an array of exclusions' {
        Test-OSDStageSkippedRepositoryPackages -Manifest @{SkippedRepositoryPackages=$manifest.SkippedRepositoryPackages} | Should -BeFalse
        $manifest.SkippedRepositoryPackages = $manifest.SkippedRepositoryPackages[0]
        Test-OSDStageSkippedRepositoryPackages -Manifest $manifest | Should -BeFalse
    }
}
