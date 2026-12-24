Describe 'Manual recovery snapshots' {
    BeforeAll {
        $root = Split-Path $PSScriptRoot -Parent
        . (Join-Path $root 'Runtime/OSDStageRecovery.ps1')
        $retry = Join-Path $root 'Runtime/Retry-OSDStage.ps1'
        $ast = [Management.Automation.Language.Parser]::ParseFile($retry,[ref]$null,[ref]$null)
        $fn = $ast.Find({param($n) $n -is [Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq 'Get-RecoveryPlanDigest'}, $true)
        . ([scriptblock]::Create($fn.Extent.Text))
    }
    BeforeEach {
        $id = [guid]::NewGuid().ToString()
        $base = Join-Path $TestDrive $id
        $results = Join-Path $base 'Team results'
        $attempt = Join-Path $results 'Recovery/Attempt-20261220T180000Z-0a0a0a0a'
        $null = New-Item -ItemType Directory -Path $attempt -Force
        $manifest = [pscustomobject]@{
            DeploymentId = $id
            Runtime = @{ ManualRecovery=$true; ResultPath=(Join-Path $results 'Custom result.json'); LogPath=(Join-Path $base 'Custom log.log') }
            Packages = @(
                @{Source='BuiltIn';Id='WindowsUpdate';Type='WindowsUpdateScript'}
                @{Source='BuiltIn';Id='Services';Type='ServiceScript'}
                @{Source='Repository';Id='MyFonts';PackageType='Font'}
                @{Source='Repository';Id='Logo';PackageType='Wallpaper'}
                @{Source='Repository';Id='RegistrySettings';RegistryStageSchema=1}
            )
        }
        $manifestPath = Join-Path $base 'DeviceManifest.json'
        $manifest | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $manifestPath -Encoding UTF8
        $prePath = Join-Path $results 'PreInstall.json'
        $previousRunner = Join-Path $attempt 'PreviousRunner.json'
        $previousPre = Join-Path $attempt 'PreInstall.json'
    }

    It 'keeps the approved runner and preparation bytes and the custom log without enumerating the folder' {
        $record = @{DeploymentId=$id;SchemaVersion='2.0';Status='Failed';StartedAtUtc='2026-12-20T14:00:00Z';CompletedAtUtc='2026-12-20T14:01:00Z';Packages=@()}
        $record | ConvertTo-Json | Set-Content -LiteralPath $prePath -Encoding UTF8
        $record.ExpectedPackageCount = $manifest.Packages.Count
        $record | ConvertTo-Json | Set-Content -LiteralPath $manifest.Runtime.ResultPath -Encoding UTF8
        'runtime' | Set-Content -LiteralPath $manifest.Runtime.LogPath
        $null = New-Item -ItemType Directory -Path (Join-Path $results 'unrelated')
        foreach ($name in 'personal.doc','Latest.json','Runtime.log','Recovery.lock','PreviousRunner.json','unrelated/file.txt','Other-Result.json') {
            'unrelated' | Set-Content -LiteralPath (Join-Path $results $name)
        }
        $digest = Get-RecoveryPlanDigest @($manifestPath,$manifest.Runtime.ResultPath,$prePath)
        Copy-OSDStageRecoveryEvidence -Manifest $manifest -AttemptPath $attempt

        (Get-RecoveryPlanDigest @($manifestPath,$previousRunner,$previousPre)) | Should -Be $digest
        (Get-Content -LiteralPath (Join-Path $attempt 'PreviousRuntime.log')) | Should -Be 'runtime'
        @(Get-ChildItem -LiteralPath $attempt -Force).Count | Should -Be 3
        (Get-Content -LiteralPath (Join-Path $results 'personal.doc')) | Should -Be 'unrelated'
        (Get-FileHash -LiteralPath $manifestPath -Algorithm SHA256).Hash |
            Set-Content -LiteralPath (Join-Path $attempt 'Manifest.sha256') -Encoding ASCII
        Mock Assert-OSDStageRecoveryContext {}
        $plan = Get-OSDStageRecoverySnapshotPlan -StagedPath $base -AttemptPath $attempt
        $plan.PendingIds.Count | Should -Be $manifest.Packages.Count
    }

    It 'preserves a fatal preparation failure without requiring a runner, log or report' {
        @{DeploymentId=$id;SchemaVersion='2.0';Status='Failed';StartedAtUtc='2026-12-20T14:00:00Z';CompletedAtUtc='2026-12-20T14:01:00Z';Packages=@()} |
            ConvertTo-Json | Set-Content -LiteralPath $prePath -Encoding UTF8
        Copy-OSDStageRecoveryEvidence -Manifest $manifest -AttemptPath $attempt
        @(Get-ChildItem -LiteralPath $attempt).Count | Should -Be 1
        $plan = Get-OSDStageRecoveryPlan $manifest (Read-OSDStageRecoveryJson $previousRunner) (Read-OSDStageRecoveryJson $previousPre)
        $plan.InitialStatus | Should -Be 'PreInstallFailed'
    }

    It 'archives a matching report pair and only the component files of the staged packages' {
        $reportId = [guid]::NewGuid().ToString()
        $wuLog = Join-Path $results 'WindowsUpdate-Result.log'
        $record = @{DeploymentId=$id;SchemaVersion=2;LogPath=$wuLog;Id='MyFonts';PackageId='Logo';ReportId=$reportId}
        $expected = @('WindowsUpdate-Result.json','Services-Result.json','Font-MyFonts-Result.json','Wallpaper-Logo-Result.json','Registry-Result.json','DeliveryReport.json')
        foreach ($name in $expected + @('DesktopSettings-Result.json','Font-MyFonts-Copy-Result.json','LockScreen-Logo-Result.json')) {
            $record | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $results $name) -Encoding UTF8
        }
        "Deployment $id Report $reportId" | Set-Content -LiteralPath (Join-Path $results 'DeliveryReport.html')
        'Windows Update' | Set-Content -LiteralPath $wuLog
        Copy-OSDStageRecoveryEvidence -Manifest $manifest -AttemptPath $attempt
        Compare-Object ($expected + @('DeliveryReport.html','WindowsUpdate-Result.log')) @(Get-ChildItem -LiteralPath $attempt -Name) | Should -BeNullOrEmpty
    }

    It 'leaves stale, malformed or misdirected evidence out of the archive' {
        $other = Join-Path $results 'personal.txt'
        'unrelated' | Set-Content -LiteralPath $other
        $manifest.Packages[0].ResultPath = $other
        @{DeploymentId=$id;SchemaVersion=2;LogPath=$other} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $results 'WindowsUpdate-Result.json')
        'other log' | Set-Content -LiteralPath (Join-Path $results 'WindowsUpdate-Result.log')
        @{DeploymentId=$id;ReportId=[guid]::NewGuid()} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $results 'DeliveryReport.json')
        "stale report for $id" | Set-Content -LiteralPath (Join-Path $results 'DeliveryReport.html')
        @{DeploymentId=[guid]::NewGuid()} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $results 'Services-Result.json')
        @{DeploymentId=$id;Id='Other';SchemaVersion=2} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $results 'Font-MyFonts-Result.json')
        'invalid' | Set-Content -LiteralPath (Join-Path $results 'Registry-Result.json')
        Copy-OSDStageRecoveryEvidence -Manifest $manifest -AttemptPath $attempt
        Compare-Object @('WindowsUpdate-Result.json','DeliveryReport.json') @(Get-ChildItem -LiteralPath $attempt -Name) | Should -BeNullOrEmpty
    }

    It 'rejects a linked evidence directory before reading any file in it' {
        $link = Join-Path $base 'link'
        $kind = if ([Environment]::OSVersion.Platform -eq [PlatformID]::Win32NT) { 'Junction' } else { 'SymbolicLink' }
        $null = New-Item -ItemType $kind -Path $link -Target $results -ErrorAction Stop
        try {
            'unrelated' | Set-Content -LiteralPath (Join-Path $results 'private.log')
            $manifest.Runtime.LogPath = Join-Path $link 'private.log'
            { Copy-OSDStageRecoveryEvidence -Manifest $manifest -AttemptPath $attempt } | Should -Throw '*reparse point*'
            Test-Path -LiteralPath (Join-Path $attempt 'PreviousRuntime.log') | Should -BeFalse
        }
        finally { [IO.Directory]::Delete($link) }
    }
}
