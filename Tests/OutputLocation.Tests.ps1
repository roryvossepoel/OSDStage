Describe 'OSDStage output locations' {
    BeforeEach {
        $root = Split-Path $PSScriptRoot -Parent
        Import-Module (Join-Path $root 'OSDStage.psd1') -Force
        Mock Test-OSDStageWinPE { $true } -ModuleName OSDStage
        Mock Get-OSDStageCachePath { throw 'No USB fixture' } -ModuleName OSDStage
        $target = (New-Item -ItemType Directory -Path (Join-Path $TestDrive ([guid]::NewGuid().Guid))).FullName
        $stage = Join-Path $target 'Windows/Temp/OSDStage'
        $file = Join-Path $stage 'DeviceManifest.json'
    }

    It 'rejects a cleanup collision in <Parameter> without changing the session' -ForEach @(
        @{Parameter='LogDirectory'; Value='%SystemDrive%\Windows\Temp\OSDStage'}
        @{Parameter='ResultDirectory'; Value='D:/Windows/Temp/OSDStage/Reports'}
        @{Parameter='ResultDirectory'; Value='%WINDIR%\TEMP\\.\osdstage\Reports'}
        @{Parameter='LogPath'; Value='%systemroot%\Temp\Other\..\OSDStage\Custom.log'}
        @{Parameter='ResultPath'; Value='%TEMP%\OSDStage\Example.json'}
        @{Parameter='LogDirectory'; Value='%TMP%\OSDStage\Logs'}
        @{Parameter='ResultDirectory'; Value='%ProgramData%\..\Windows\Temp\OSDStage\Files'}
    ) {
        $options = @{FinalAction='Reboot'}
        $options[$Parameter] = $Value
        $before = Get-OSDStageConfiguration | ConvertTo-Json -Compress
        { Set-OSDStageConfiguration @options } | Should -Throw '*outside*staging directory*'
        (Get-OSDStageConfiguration | ConvertTo-Json -Compress) | Should -Be $before
    }

    It 'checks effective settings when enabling cleanup and preserves distinct siblings' {
        Set-OSDStageConfiguration -CleanupMode Never -LogDirectory '%SystemRoot%\Temp\OSDStage\Logs'
        { Set-OSDStageConfiguration -CleanupMode OnSuccess } | Should -Throw '*LogPath*'
        (Get-OSDStageConfiguration).CleanupMode | Should -Be Never
        Set-OSDStageConfiguration -CleanupMode OnSuccess -LogDirectory '%windir%\Temp\OSDStage-old' -ResultDirectory '%windir%\Temp\OSDStage\..\Reports'
        (Get-OSDStageConfiguration).CleanupMode | Should -Be OnSuccess
    }

    It 'rejects a changed results folder before any app files change and can resume in the original folder' {
        Set-OSDStageConfiguration -ResultDirectory '%SystemDrive%\Evidence'
        Add-OSDStageWindowsUpdate -WindowsPath $target | Out-Null
        $sha = (Get-FileHash $file).Hash
        Set-OSDStageConfiguration -ResultDirectory '%SystemDrive%\Other'
        { Add-OSDStage7Zip -WindowsPath $target } | Should -Throw '*results directory has changed*'
        { Add-OSDStageWindowsUpdate -WindowsPath $target } | Should -Throw '*results directory has changed*'
        (Get-FileHash $file).Hash | Should -Be $sha
        Test-Path (Join-Path $stage 'BuiltIn/7Zip') | Should -BeFalse
        (Test-OSDStageDeployment -WindowsPath $target -ThrowOnFailure).Valid | Should -BeTrue
        Set-OSDStageConfiguration -ResultPath '%SystemDrive%\EVIDENCE\Custom.json'
        Add-OSDStage7Zip -WindowsPath $target | Out-Null
        Add-OSDStageGoogleChromeEnterprise -WindowsPath $target | Out-Null
        $result = Test-OSDStageDeployment -WindowsPath $target -ThrowOnFailure
        $result.PackageCount | Should -Be 3
        $result.Valid | Should -BeTrue
    }

    It 'allows separate result directories on two independent deployments' {
        Add-OSDStageWindowsUpdate -WindowsPath $target | Out-Null
        $second = (New-Item -ItemType Directory -Path (Join-Path $TestDrive 'second')).FullName
        Set-OSDStageConfiguration -ResultDirectory '%ProgramData%\Second'
        Add-OSDStageWindowsUpdate -WindowsPath $second | Out-Null
        (Test-OSDStageDeployment -WindowsPath $second -ThrowOnFailure).Valid | Should -BeTrue
    }

    It 'rejects an unsafe pre-existing manifest in the deployment check' {
        Add-OSDStage7Zip -WindowsPath $target | Out-Null
        $m = Get-Content $file -Raw | ConvertFrom-Json
        $m.Runtime.LogPath = '%SystemRoot%\Temp\OSDStage\Logs\Runtime.log'
        $m | ConvertTo-Json -Depth 20 | Set-Content $file -Encoding UTF8
        $check = Test-OSDStageDeployment -WindowsPath $target
        $check.Valid | Should -BeFalse
        $check.Checks.Name | Should -Contain 'CleanupOutputLocation'
        { Test-OSDStageDeployment -WindowsPath $target -ThrowOnFailure } | Should -Throw '*LogPath*'
    }

    It 'detects old split evidence even when the configuration hashes are intact' {
        Add-OSDStageWindowsUpdate -WindowsPath $target | Out-Null
        Add-OSDStageDirectory -Path '%ProgramData%\Company\Reports' -WindowsPath $target | Out-Null
        Add-OSDStageRegistryKey -Path 'HKLM:\SOFTWARE\Company\Example' -WindowsPath $target | Out-Null
        (Test-OSDStageDeployment -WindowsPath $target -ThrowOnFailure).Valid | Should -BeTrue
        $m = Get-Content $file -Raw | ConvertFrom-Json
        $m.Runtime.ResultPath = '%ProgramData%\Elsewhere\Latest.json'
        $m | ConvertTo-Json -Depth 20 | Set-Content $file -Encoding UTF8
        $check = Test-OSDStageDeployment -WindowsPath $target
        $check.Valid | Should -BeFalse
        $mismatches = @($check.Checks | Where-Object { !$_.Passed -and $_.Required -and $_.Message -like '*result path*' })
        $mismatches.Count | Should -Be 3
    }

    It 'does not let a junction or symbolic link redirect evidence into staging' {
        . (Join-Path $root 'Runtime/OSDStageFinalAction.ps1')
        $aliasPath = Join-Path $TestDrive 'via-alias'
        $kind = if ([Environment]::OSVersion.Platform -eq [PlatformID]::Win32NT) { 'Junction' } else { 'SymbolicLink' }
        $null = New-Item -ItemType $kind -Path $aliasPath -Target $target -ErrorAction Stop
        try {
            $viaAlias = Join-Path $aliasPath 'Nested/Latest.json'
            $log = Join-Path $TestDrive 'Runtime.log'
            { Assert-OSDStageCleanupOutput $target $log $viaAlias } | Should -Throw '*redirected output directory*'
        }
        finally { [IO.Directory]::Delete($aliasPath) }
    }

    It 'checks the expanded paths at runtime for custom target environment variables' {
        . (Join-Path $root 'Runtime/OSDStageFinalAction.ps1')
        $env:OSDStageTestLocation = $target
        try {
            $inside = Join-Path $target 'reports/Latest.json'
            $inside = $inside.Replace($target,'%OSDStageTestLocation%')
            $outside = Join-Path ($target + '-Backup') 'Runtime.log'
            { Assert-OSDStageCleanupOutput $target $inside $outside } | Should -Throw '*outside*staging directory*'
            { Assert-OSDStageCleanupOutput $target $outside $inside } | Should -Throw '*outside*staging directory*'
            Assert-OSDStageCleanupOutput $target $outside $outside
        }
        finally { Remove-Item Env:\OSDStageTestLocation -ErrorAction SilentlyContinue }
    }
}
