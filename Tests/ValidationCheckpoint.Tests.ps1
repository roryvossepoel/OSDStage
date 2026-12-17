Describe 'Validation checkpoint regressions' {
    BeforeAll {
        $root = Split-Path $PSScriptRoot -Parent
        $validationAst = [Management.Automation.Language.Parser]::ParseFile((Join-Path $root 'Public/Test-OSDStageDeployment.ps1'),[ref]$null,[ref]$null)
        $fn = $validationAst.Find({param($n) $n -is [Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq 'Complete-DeploymentValidation'},$true)
        . ([scriptblock]::Create($fn.Extent.Text))
        $projection = $validationAst.Find({param($n) $n -is [Management.Automation.Language.InvokeMemberExpressionAst] -and $n.Extent.Text -like '$appStates.Add(*'},$true)
        $project = [scriptblock]::Create($projection.Extent.Text)
        $runnerAst = [Management.Automation.Language.Parser]::ParseFile((Join-Path $root 'Runtime/Invoke-OSDStageRunner.ps1'),[ref]$null,[ref]$null)
        foreach ($name in @('Read-RunnerWindowsUpdateEvidence','Get-RunnerWindowsUpdateProgress','Wait-RunnerWindowsUpdateProcess','Write-RunnerLog')) {
            $fn = $runnerAst.Find({param($n) $n -is [Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq $name},$true)
            . ([scriptblock]::Create($fn.Extent.Text))
        }
        $prerequisiteAst = [Management.Automation.Language.Parser]::ParseFile((Join-Path $root 'Runtime/OSDStagePrerequisite.ps1'),[ref]$null,[ref]$null)
        foreach ($name in @('Get-OSDStagePrerequisiteSpec','Assert-OSDStageDotNetChannelSupport')) {
            $fn = $prerequisiteAst.Find({param($n) $n -is [Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq $name},$true)
            . ([scriptblock]::Create($fn.Extent.Text))
        }
    }
    It 'preserves manifest package classification through the public validation projection' {
        $appStates = [Collections.Generic.List[object]]::new()
        $checks = @()
        $definitions = @(
            [pscustomobject]@{Id='LegacyApp';Source='BuiltIn';Type='VendorMsi'},
            [pscustomobject]@{Id='RepositoryApp';Source='Repository';Type='RepositoryPackage';PackageType='App'},
            [pscustomobject]@{Id='FileSystem';Source='BuiltIn';Type='FileSystemScript';PackageType='Script'},
            [pscustomobject]@{Id='RegistrySettings';Source='Repository';Type='RepositoryPackage';PackageType='Script';RegistryStageSchema=1},
            [pscustomobject]@{Id='WindowsUpdate';Source='BuiltIn';Type='WindowsUpdateScript';PackageType='Script'},
            [pscustomobject]@{Id='CustomScript';Source='Repository';Type='RepositoryPackage';PackageType='Script'}
        )
        foreach ($app in $definitions) {
            $id = $app.Id
            $source = $app.Source
            & $project
        }
        $summary = Complete-DeploymentValidation -Manifest ([pscustomobject]@{Packages=$definitions}) -Apps $appStates.ToArray() -OfflineReady $false -NetworkRequired $true
        $summary.PackageCount | Should -Be 6
        $summary.AppCount | Should -Be 2
        $summary.ConfigurationCount | Should -Be 2
        $summary.WindowsUpdateCount | Should -Be 1
        $summary.OtherPackageCount | Should -Be 1
    }
    It 'labels runtime variants without repeating Runtime' {
        (Get-OSDStagePrerequisiteSpec -Family DotNetRuntime -Architecture x64 -RuntimeType Runtime -Channel 11.0).DisplayName | Should -Be '.NET Runtime 11.0 (x64)'
        (Get-OSDStagePrerequisiteSpec -Family DotNetRuntime -Architecture x86 -RuntimeType Desktop -Channel 11.0).DisplayName | Should -Be '.NET Desktop Runtime 11.0 (x86)'
    }
    It 'reads only correlated progress and requires a fresh terminal update record' {
        $path = Join-Path $TestDrive 'WindowsUpdate-Result.json'
        $workerStart = [datetime]::UtcNow.AddMinutes(-1)
        $record = [ordered]@{
            SchemaVersion=2;DeploymentId='synthetic-deployment';Phase='LastWithinSetupComplete'
            Status='Running';StartedAtUtc=$workerStart.AddSeconds(1).ToString('o');CompletedAtUtc=$null
            SearchResultCode=$null;FoundCount=0;SelectedCount=0;InstalledCount=0;Items=@()
        }
        $record | ConvertTo-Json -Depth 5 | Set-Content $path
        $read = Read-RunnerWindowsUpdateEvidence -ResultPath $path -DeploymentId 'synthetic-deployment' -StartedAtUtc $workerStart
        (Get-RunnerWindowsUpdateProgress $read).Phase | Should -Be 'Searching'
        Read-RunnerWindowsUpdateEvidence -ResultPath $path -DeploymentId 'different' -StartedAtUtc $workerStart | Should -BeNullOrEmpty
        Read-RunnerWindowsUpdateEvidence -ResultPath $path -DeploymentId 'synthetic-deployment' -StartedAtUtc $workerStart.AddSeconds(2) | Should -BeNullOrEmpty
        Read-RunnerWindowsUpdateEvidence -ResultPath $path -DeploymentId 'synthetic-deployment' -StartedAtUtc $workerStart -RequireTerminal | Should -BeNullOrEmpty
        $record.SearchResultCode=2; $record.FoundCount=2; $record.SelectedCount=2
        $record.Items=@(@{Status='Installing'},@{Status='Installed'});$record.InstalledCount=1
        $record | ConvertTo-Json -Depth 5 | Set-Content $path
        $read = Read-RunnerWindowsUpdateEvidence -ResultPath $path -DeploymentId 'synthetic-deployment' -StartedAtUtc $workerStart
        (Get-RunnerWindowsUpdateProgress $read).Phase | Should -Be 'Installing'
        (Get-RunnerWindowsUpdateProgress $read).InstalledCount | Should -Be 1
        $process = [pscustomobject]@{Id=42;ExitCode=3010;Calls=0}
        $process | Add-Member ScriptMethod WaitForExit { param($ms) $this.Calls++; if ($ms -ne 15000) { throw 'Unexpected poll interval' }; return ($this.Calls -ge 2) }
        $log = Join-Path $TestDrive 'Runtime.log'
        (Wait-RunnerWindowsUpdateProcess -Process $process -ResultPath $path -DeploymentId 'synthetic-deployment' -StartedAtUtc $workerStart -LogPath $log) | Should -Be 3010
        Get-Content $log -Raw | Should -Match 'WindowsUpdateProgress'
        Get-Content $log -Raw | Should -Match 'InstalledCount=1'
        $record.Status='Succeeded';$record.CompletedAtUtc=[datetime]::UtcNow.ToString('o')
        $record | ConvertTo-Json -Depth 5 | Set-Content $path
        (Read-RunnerWindowsUpdateEvidence -ResultPath $path -DeploymentId 'synthetic-deployment' -StartedAtUtc $workerStart -RequireTerminal).Status | Should -Be 'Succeeded'
        $record.Phase='ManualOobeTest'
        $record | ConvertTo-Json -Depth 5 | Set-Content $path
        Read-RunnerWindowsUpdateEvidence -ResultPath $path -DeploymentId 'synthetic-deployment' -StartedAtUtc $workerStart -RequireTerminal | Should -BeNullOrEmpty
    }
}
