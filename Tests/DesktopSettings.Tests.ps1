Describe 'Windows desktop configuration' {
    BeforeAll {
        $script:root=Split-Path $PSScriptRoot -Parent
        Import-Module (Join-Path $script:root 'OSDStage.psd1') -Force
        . (Join-Path $script:root 'Runtime\Invoke-OSDStageDesktopSettings.ps1')
    }
    BeforeEach { Set-OSDStageConfiguration -EnableBuiltIns $true -EnableRepository $true -CleanupMode Never }

    It 'preserves mixed pin order, Unicode and literal target environment variables' {
        $pins=@(ConvertTo-OSDStageDesktopPins -Pins @(
            @{desktopAppId='MSEdge'},@{packagedAppId='Contoso_123!App'},@{desktopAppLink='%ProgramData%\Tools\Café & Tools.lnk'}
        ))
        $pins.Count | Should -Be 3
        $pins[0].desktopAppId | Should -Be MSEdge
        $pins[2].desktopAppLink | Should -Be '%ProgramData%\Tools\Café & Tools.lnk'
        [xml]$xml=ConvertTo-OSDStageTaskbarXml -Pins $pins
        $nodes=$xml.SelectNodes("//*[local-name()='TaskbarPinList']/*")
        $nodes.Count | Should -Be 3
        $xml.SelectSingleNode("//*[local-name()='CustomTaskbarLayoutCollection']").GetAttribute('PinListPlacement') | Should -Be Replace
        foreach ($node in $nodes) { $node.GetAttribute('PinGeneration') | Should -Be '1' }
        $nodes[0].GetAttribute('DesktopApplicationID') | Should -Be MSEdge
        $nodes[1].GetAttribute('AppUserModelID') | Should -Be 'Contoso_123!App'
        $nodes[2].GetAttribute('DesktopApplicationLinkPath') | Should -Be '%ProgramData%\Tools\Café & Tools.lnk'
    }
    It 'allows an explicitly empty replacement layout' {
        @(ConvertTo-OSDStageDesktopPins -Pins @()).Count | Should -Be 0
        [xml]$xml=ConvertTo-OSDStageTaskbarXml -Pins @()
        $xml.SelectSingleNode("//*[local-name()='CustomTaskbarLayoutCollection']").GetAttribute('PinListPlacement') | Should -Be Replace
        $xml.SelectNodes("//*[local-name()='TaskbarPinList']/*").Count | Should -Be 1
        $xml.SelectSingleNode("//*[local-name()='TaskbarPinList']/*").GetAttribute('DesktopApplicationLinkPath') | Should -Be '#leaveempty'
    }
    It 'keeps the existing initial XML and rejects layouts that would omit PinGeneration' {
        $pins=@(@{desktopAppId='MSEdge'},@{packagedAppId='Contoso_123!App'},@{desktopAppLink='%ProgramData%\Tools\Sample.lnk'})
        $initial=ConvertTo-OSDStageTaskbarXml -Pins $pins -PinMode Initial
        $initial | Should -BeExactly (ConvertTo-OSDStageTaskbarXml -Pins $pins)
        { ConvertTo-OSDStageTaskbarXml -Pins $pins -PinMode Enforced } | Should -Throw '*Initial*'
        { ConvertTo-OSDStageTaskbarXml -Pins @() -PinMode Enforced } | Should -Throw '*Initial*'
    }
    It 'rejects ambiguous, unsafe, unsupported and duplicate pin inputs' {
        foreach ($pins in @(
            @(@{desktopAppId='MSEdge';packagedAppId='Other!App'}),
            @(@{secondaryTile='unsupported'}),@(@{desktopAppId='Microsoft Edge'}),
            @(@{desktopAppLink='\\server\share\tool.lnk'}),@(@{desktopAppLink='C:\Tools\run.exe'}),
            @(@{desktopAppLink='%Unknown%\Tools.lnk'}),@(@{desktopAppLink='C:\Tools\..\run.lnk'}),
            @(@{desktopAppId='MSEdge'},@{desktopAppId='msedge'}),@(@{desktopAppId=42}),@('MSEdge')
        )) { { ConvertTo-OSDStageDesktopPins -Pins $pins } | Should -Throw }
    }
    It 'rejects older builds, Home and Server instead of enforcing a recurring layout' {
        foreach ($platform in @(
            @{Build=22631;Revision=9999;InstallationType='Client';EditionId='Enterprise'},
            @{Build=26100;Revision=4769;InstallationType='Client';EditionId='Professional'},
            @{Build=26100;Revision=5000;InstallationType='Server';EditionId='ServerStandard'},
            @{Build=26100;Revision=5000;InstallationType='Client';EditionId='Core'}
        )) {
            { Assert-OSDStageStartPinsPlatform @platform } | Should -Throw
            { Assert-OSDStageTaskbarPinsPlatform @platform } | Should -Throw
        }
        { Assert-OSDStageStartPinsPlatform -Build 26100 -Revision 4770 -InstallationType Client -EditionId Professional } | Should -Not -Throw
        { Assert-OSDStageTaskbarPinsPlatform -Build 26100 -Revision 4770 -InstallationType Client -EditionId Professional } | Should -Not -Throw
        { Assert-OSDStageStartPinsPlatform -Build 26200 -Revision 1 -InstallationType Client -EditionId Enterprise } | Should -Not -Throw
    }
    It 'requires the file-based native ADMX mapping and rejects DTD content' {
        $dir=Join-Path $TestDrive 'Windows\PolicyDefinitions'
        New-Item -ItemType Directory -Path $dir -Force | Out-Null
        $file=Join-Path $dir 'StartMenu.admx'
        '<policyDefinitions><policies><policy name="ConfigureStartPins" class="Both" key="Software\Policies\Microsoft\Windows\Explorer" valueName="ConfigureStartPins"><enabledValue><decimal value="1" /></enabledValue><elements><text id="ConfigureStartPins_Name" valueName="ConfigureStartPinsJSON" /></elements></policy></policies></policyDefinitions>' | Set-Content $file
        $mapping=Get-OSDStageStartPinsPolicy -WindowsDirectory (Split-Path $dir -Parent)
        $mapping.EnabledName | Should -Be ConfigureStartPins
        $mapping.FileName | Should -Be ConfigureStartPinsJSON
        '<policyDefinitions />' | Set-Content $file
        { Get-OSDStageStartPinsPolicy -WindowsDirectory (Split-Path $dir -Parent) } | Should -Throw
        '<!DOCTYPE test [<!ENTITY x SYSTEM "file:///missing">]><test>&x;</test>' | Set-Content $file
        { Get-OSDStageStartPinsPolicy -WindowsDirectory (Split-Path $dir -Parent) } | Should -Throw
    }
    It 'verifies the native Start Layout ADMX mapping used for taskbar replacement' {
        $dir=Join-Path $TestDrive 'TaskbarWindows\PolicyDefinitions'
        New-Item -ItemType Directory -Path $dir -Force | Out-Null
        $file=Join-Path $dir 'StartMenu.admx'
        $valid='<policyDefinitions><policies><policy name="LockedStartLayout" class="Both" key="Software\Policies\Microsoft\Windows\Explorer" valueName="LockedStartLayout"><enabledValue><decimal value="1" /></enabledValue><elements><text id="StartLayout_Name" valueName="StartLayoutFile" expandable="true" /></elements></policy></policies></policyDefinitions>'
        $valid | Set-Content $file
        $mapping=Get-OSDStageTaskbarPinsPolicy -WindowsDirectory (Split-Path $dir -Parent)
        $mapping.Key | Should -Be 'Policies\Microsoft\Windows\Explorer'
        $mapping.FileName | Should -Be StartLayoutFile
        $mapping.EnabledName | Should -Be LockedStartLayout
        $mapping.FileKind | Should -Be ([Microsoft.Win32.RegistryValueKind]::ExpandString)
        $valid.Replace('<enabledValue><decimal value="1" /></enabledValue>','') | Set-Content $file
        (Get-OSDStageTaskbarPinsPolicy -WindowsDirectory (Split-Path $dir -Parent)).FileKind | Should -Be ([Microsoft.Win32.RegistryValueKind]::ExpandString)
        foreach ($invalid in @($valid.Replace('StartLayoutFile','WrongFile'),$valid.Replace('value="1"','value="0"'),$valid.Replace('class="Both"','class="User"'),'<!DOCTYPE test [<!ENTITY x SYSTEM "file:///missing">]><test>&x;</test>')) {
            $invalid | Set-Content $file
            { Get-OSDStageTaskbarPinsPolicy -WindowsDirectory (Split-Path $dir -Parent) } | Should -Throw
        }
    }
    It 'accepts the Start Layout mapping from the installed Windows ADMX' {
        $mapping=Get-OSDStageTaskbarPinsPolicy -WindowsDirectory $env:SystemRoot
        $mapping.EnabledName | Should -Be LockedStartLayout
        $mapping.FileName | Should -Be StartLayoutFile
        $mapping.FileKind | Should -Be ([Microsoft.Win32.RegistryValueKind]::ExpandString)
    }
    It 'records each result independently without retrying failed settings' {
        Mock Set-OSDStageStartPinsConfiguration { throw 'Start policy failure fixture' }
        $config=[pscustomobject]@{SchemaVersion=2;DeploymentId=[guid]::NewGuid().Guid;ResultPath='C:\result.json';Operations=@(
            [pscustomobject]@{Kind='StartPins';Pins=@()},[pscustomobject]@{Kind='TaskbarPins';Pins=@()}
        )}
        $result=Invoke-OSDStageDesktopConfiguration -Configuration $config
        $result.Status | Should -Be Failed
        $result.SuccessfulOperationCount | Should -Be 1
        $result.Items[1].Detail.Outcome | Should -Be PreparedOffline
        $result.Items[1].Detail.PinMode | Should -Be Initial
        $result.Items[1].Detail.PinGeneration | Should -BeNullOrEmpty
        $result.RebootRequested | Should -BeFalse
        Should -Invoke Set-OSDStageStartPinsConfiguration -Exactly 1
    }
    It 'stages both pin settings as one offline-ready queue entry and replaces only the requested list' {
        InModuleScope OSDStage {
            Mock Test-OSDStageWinPE { $true }
            Mock Assert-OSDStageOfflineStartPins { }
            Mock Set-OSDStageOfflineTaskbar {
                param($WindowsPath,$Pins,$Commit,$PinMode)
                $file=Join-Path $WindowsPath 'Windows\OEM\OSDStage\TaskbarLayoutModification.xml'
                New-Item -ItemType Directory -Path (Split-Path $file -Parent) -Force | Out-Null
                [IO.File]::WriteAllText($file,(ConvertTo-OSDStageTaskbarXml -Pins $Pins -PinMode $PinMode))
                & $Commit
            }
            $target=Join-Path $TestDrive 'Offline Windows'
            New-Item -ItemType Directory -Path $target | Out-Null
            Add-OSDStageStartPins -Pins @(@{desktopAppId='MSEdge'}) -WindowsPath $target -WhatIf
            Test-Path (Join-Path $target 'Windows\Temp\OSDStage') | Should -BeFalse
            Should -Invoke Assert-OSDStageOfflineStartPins -Exactly 0
            Add-OSDStageStartPins -Pins @(@{desktopAppId='MSEdge'}) -WindowsPath $target | Out-Null
            Add-OSDStageTaskbarPins -Pins @(@{desktopAppId='Microsoft.Windows.Explorer'}) -WindowsPath $target | Out-Null
            Add-OSDStageStartPins -Pins @(@{packagedAppId='windows.immersivecontrolpanel_cw5n1h2txyewy!microsoft.windows.immersivecontrolpanel'}) -WindowsPath $target | Out-Null
            $ready=Test-OSDStageDeployment -WindowsPath $target -RequireOfflineReady -ThrowOnFailure
            $ready.PackageCount | Should -Be 1
            $ready.OfflineReady | Should -BeTrue
            $ready.NetworkRequired | Should -BeFalse
            $configPath=Join-Path $target 'Windows\Temp\OSDStage\BuiltIn\DesktopSettings\config.json'
            $config=Get-Content $configPath -Raw | ConvertFrom-Json
            $config.Operations.Count | Should -Be 2
            ($config.Operations | Where-Object Kind -eq 'StartPins').Pins.Count | Should -Be 1
            ($config.Operations | Where-Object Kind -eq 'TaskbarPins').PinMode | Should -Be Initial
            $layout=Join-Path $target 'Windows\OEM\OSDStage\TaskbarLayoutModification.xml'
            $initialXml=[IO.File]::ReadAllText($layout)
            $initialConfigHash=(Get-FileHash $configPath).Hash
            { Add-OSDStageTaskbarPins -Pins @(@{desktopAppId='MSEdge'}) -Mode Enforced -WindowsPath $target } | Should -Throw '*Initial*'
            (Get-FileHash $configPath).Hash | Should -Be $initialConfigHash
            [IO.File]::ReadAllText($layout) | Should -BeExactly $initialXml
            (Test-OSDStageDeployment -WindowsPath $target -RequireOfflineReady -ThrowOnFailure).OfflineReady | Should -BeTrue
            [IO.File]::WriteAllText($layout,$initialXml.Replace(' PinGeneration="1"',''))
            { Test-OSDStageDeployment -WindowsPath $target -RequireOfflineReady -ThrowOnFailure } | Should -Throw
            [IO.File]::WriteAllText($layout,$initialXml)
            { Remove-OSDStageStaging -Name DesktopSettings -WindowsPath $target -Confirm:$false } | Should -Throw '*already prepared*'
            $hash=(Get-FileHash $configPath).Hash
            Mock Add-OSDStageSetupComplete { throw 'fixture staging failure' }
            { Add-OSDStageStartPins -Pins @() -WindowsPath $target } | Should -Throw '*fixture*'
            (Get-FileHash $configPath).Hash | Should -Be $hash
            Add-Content $configPath 'tampered'
            { Test-OSDStageDeployment -WindowsPath $target -RequireOfflineReady -ThrowOnFailure } | Should -Throw
            { Add-OSDStageStartPins -Pins @() -WindowsPath $target } | Should -Throw '*not an intact*'
        }
    }
    It 'supports explicit recurring Start pins and rejects conflicting or invalid JSON' {
        InModuleScope OSDStage {
            Mock Test-OSDStageWinPE { $true }
            Mock Save-OSDStageDesktopStaging { param($Operation) $Operation }
            $file=Join-Path $TestDrive 'pins.json'
            '{"pinnedList":[]}' | Set-Content $file
            $op=Add-OSDStageStartPins -JsonPath $file
            $op.Kind | Should -Be StartPins
            @($op.Pins).Count | Should -Be 0
            $op.ApplyOnce | Should -BeTrue
            (Add-OSDStageStartPins -Pins @() -ApplyOnce:$false).ApplyOnce | Should -BeFalse
            (Add-OSDStageStartPins -JsonPath $file -ApplyOnce:$false).ApplyOnce | Should -BeFalse
            '{"applyOnce":false,"pinnedList":[]}' | Set-Content $file
            (Add-OSDStageStartPins -JsonPath $file).ApplyOnce | Should -BeFalse
            { Add-OSDStageStartPins -JsonPath $file -ApplyOnce:$true } | Should -Throw '*conflicts*'
            foreach ($json in @('[{"pinnedList":[]}]','{"applyOnce":"false","pinnedList":[]}','{"applyOnce":true,"applyOnce":false,"pinnedList":[]}','{"applyOnce":true,"apply\u004Fnce":false,"pinnedList":[]}','{"pinnedList":{}}','{"applyOnce":true}','{"pinnedList":[],"extra":1}')) {
                $json | Set-Content $file
                { Add-OSDStageStartPins -JsonPath $file } | Should -Throw
            }
        }
    }
    It 'validates the Start mode without changing legacy or Taskbar contracts' {
        { Assert-OSDStageDesktopOperation ([pscustomobject]@{Kind='StartPins';Pins=@()}) } | Should -Not -Throw
        { Assert-OSDStageDesktopOperation ([pscustomobject]@{Kind='StartPins';Pins=@();ApplyOnce=$false}) } | Should -Not -Throw
        { Assert-OSDStageDesktopOperation ([pscustomobject]@{Kind='StartPins';Pins=@();ApplyOnce='false'}) } | Should -Throw
        { Assert-OSDStageDesktopOperation ([pscustomobject]@{Kind='StartPins';Pins=@();ApplyOnce=$null}) } | Should -Throw
        { Assert-OSDStageDesktopOperation ([pscustomobject]@{Kind='TaskbarPins';Pins=@();ApplyOnce=$false}) } | Should -Throw
        Mock Set-OSDStageStartPinsConfiguration { [pscustomobject]@{ApplyOnce=$ApplyOnce} }
        $config=[pscustomobject]@{SchemaVersion=2;DeploymentId=[guid]::NewGuid().Guid;ResultPath='C:\result.json';Operations=@([pscustomobject]@{Kind='StartPins';Pins=@()})}
        (Invoke-OSDStageDesktopConfiguration $config).Items[0].Detail.ApplyOnce | Should -BeTrue
        $config.Operations[0] | Add-Member NoteProperty ApplyOnce $false
        (Invoke-OSDStageDesktopConfiguration $config).Items[0].Detail.ApplyOnce | Should -BeFalse
    }
    It 'accepts only Initial, preserves WindowsPath and rejects unsupported modes before staging' {
        InModuleScope OSDStage {
            Mock Test-OSDStageWinPE { $true }
            Mock Save-OSDStageDesktopStaging { param($Operation,$WindowsPath) [pscustomobject]@{PinMode=$Operation.PinMode;Path=$WindowsPath} }
            $pins=@(@{desktopAppId='MSEdge'})
            $initial=Add-OSDStageTaskbarPins -Pins $pins -WindowsPath 'D:\'
            $initial.Path | Should -Be 'D:\'
            $initial.PinMode | Should -BeExactly 'Initial'
            (Add-OSDStageTaskbarPins -Pins @() -Mode Initial).PinMode | Should -BeExactly 'Initial'
            (Add-OSDStageTaskbarPins -Pins $pins -Mode initial).PinMode | Should -BeExactly 'Initial'
            { Add-OSDStageTaskbarPins -Pins $pins -Mode Enforced } | Should -Throw '*Initial*'
            { Add-OSDStageTaskbarPins -Pins $pins -Mode Unknown } | Should -Throw
            { Add-OSDStageTaskbarPins -Pins @() -Mode Enforced } | Should -Throw '*Initial*'
            Add-OSDStageTaskbarPins -Pins $pins -Mode Initial -WhatIf
            Should -Invoke Save-OSDStageDesktopStaging -Exactly 3
        }
    }
    It 'rejects malformed or misplaced taskbar modes and reports initial generation and placement' {
        $op=[pscustomobject]@{Kind='TaskbarPins';Pins=@(@{desktopAppId='MSEdge'});PinMode='Initial'}
        $config=[pscustomobject]@{SchemaVersion=2;DeploymentId=[guid]::NewGuid().Guid;ResultPath='C:\result.json';Operations=@($op)}
        $detail=(Invoke-OSDStageDesktopConfiguration $config).Items[0].Detail
        $detail.Outcome | Should -Be PreparedOffline
        $detail.Mode | Should -Be Replace
        $detail.PinMode | Should -Be Initial
        $detail.PinGeneration | Should -Be 1
        foreach ($invalid in @($null,$false,1,'','Forced','Enforced',@('Initial'))) {
            $op.PinMode=$invalid
            { Assert-OSDStageDesktopConfiguration $config } | Should -Throw '*PinMode*'
        }
        { Assert-OSDStageDesktopOperation @{Kind='StartPins';Pins=@();PinMode='Initial'} } | Should -Throw '*PinMode*'
        { Assert-OSDStageDesktopOperation @{Kind='TaskbarPins';Pins=@();PinMode='Enforced'} } | Should -Throw '*Initial*'
    }
    It 'rejects an obsolete staged taskbar mode before applying any Start policy' {
        Mock Set-OSDStageStartPinsConfiguration { }
        $config=[pscustomobject]@{SchemaVersion=2;DeploymentId=[guid]::NewGuid().Guid;ResultPath='C:\result.json';Operations=@(
            [pscustomobject]@{Kind='StartPins';Pins=@();ApplyOnce=$false}
            [pscustomobject]@{Kind='TaskbarPins';Pins=@(@{desktopAppId='MSEdge'});PinMode='Enforced'}
        )}
        { Invoke-OSDStageDesktopConfiguration $config } | Should -Throw '*Initial*'
        Should -Invoke Set-OSDStageStartPinsConfiguration -Exactly 0
    }
    It 'rejects the preparation PC and disabled built-ins' {
        InModuleScope OSDStage {
            Mock Test-OSDStageWinPE { $false }
            { Add-OSDStageStartPins -Pins @() } | Should -Throw '*WinPE*'
            { Add-OSDStageTaskbarPins -Pins @() } | Should -Throw '*WinPE*'
            Mock Test-OSDStageWinPE { $true }
            Set-OSDStageConfiguration -EnableBuiltIns $false
            { Add-OSDStageStartPins -Pins @() } | Should -Throw '*disabled*'
        }
    }
    It 'runs the staged taskbar entry through preinstall and the packaged runner and rejects payload tampering' {
        InModuleScope OSDStage {
            Mock Test-OSDStageWinPE { $true }
            $target=Join-Path $TestDrive 'Runner Windows'
            New-Item -ItemType Directory -Path $target | Out-Null
            $results=Join-Path $TestDrive 'Results'
            Set-OSDStageConfiguration -LogPath (Join-Path $TestDrive 'Runtime.log') -ResultPath (Join-Path $results 'Latest.json') -PreventSleep $false
            # Native offline policy writes are covered separately with a disposable hive.
            Mock Set-OSDStageOfflineTaskbar {
                param($WindowsPath,$Pins,$Commit,$PinMode)
                $file=Join-Path $WindowsPath 'Windows\OEM\OSDStage\TaskbarLayoutModification.xml'
                New-Item -ItemType Directory -Path (Split-Path $file -Parent) -Force | Out-Null
                [IO.File]::WriteAllText($file,(ConvertTo-OSDStageTaskbarXml -Pins $Pins -PinMode $PinMode))
                & $Commit
            }
            try {
                Add-OSDStageTaskbarPins -Pins @(@{desktopAppId='Microsoft.Windows.Explorer'}) -Mode Initial -WindowsPath $target | Out-Null
                $stage=Join-Path $target 'Windows\Temp\OSDStage'
                & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $stage 'Invoke-OSDStagePreInstall.ps1') -StagedPath $stage
                $LASTEXITCODE | Should -Be 0
                & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $stage 'Invoke-OSDStageRunner.ps1') -StagedPath $stage
                $LASTEXITCODE | Should -Be 0
                $report=Get-Content (Join-Path $results 'DesktopSettings-Result.json') -Raw | ConvertFrom-Json
                $report.Status | Should -Be Succeeded
                $report.Items[0].Detail.Outcome | Should -Be PreparedOffline
                $report.OperationCount | Should -Be 1
                $report.Items[0].Detail.PinCount | Should -Be 1
                $report.Items[0].Detail.PinMode | Should -Be Initial
                $report.Items[0].Detail.PinGeneration | Should -Be 1
                Add-Content (Join-Path $stage 'BuiltIn\DesktopSettings\Install.ps1') '# tampered'
                & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $stage 'Invoke-OSDStageRunner.ps1') -StagedPath $stage
                $LASTEXITCODE | Should -Not -Be 0
            }
            finally {
                Set-OSDStageConfiguration -LogPath '%ProgramData%\OSDStage\Logs\Runtime.log' -ResultPath '%ProgramData%\OSDStage\Results\Latest.json' -PreventSleep $true }
        }
    }
}

Describe 'Desktop settings native registry and transaction boundaries' {
    BeforeAll {
        $script:root=Split-Path $PSScriptRoot -Parent
        Import-Module (Join-Path $script:root 'OSDStage.psd1') -Force
        . (Join-Path $script:root 'Runtime\Invoke-OSDStageDesktopSettings.ps1')
    }
    It 'writes Start JSON and typed policy values into an isolated machine key' {
        $script:fixturePolicy='SOFTWARE\OSDStageDesktopTest_' + [guid]::NewGuid().ToString('N')
        Mock Get-ItemProperty { [pscustomobject]@{CurrentBuildNumber='26100';UBR=4770;InstallationType='Client';EditionID='Enterprise'} }
        Mock Get-OSDStageStartPinsPolicy { [pscustomobject]@{Key=$script:fixturePolicy;EnabledName='ConfigureStartPins';FileName='ConfigureStartPinsJSON'} }
        $previousProgramData=$env:ProgramData
        try {
            $env:ProgramData=Join-Path $TestDrive 'ProgramData'
            $result=Set-OSDStageStartPinsConfiguration -Pins @(@{desktopAppId='MSEdge'},@{desktopAppId='Microsoft.Windows.Explorer'})
            $result.Outcome | Should -Be ConfiguredForFirstSignIn
            $json=Get-Content $result.Path -Raw | ConvertFrom-Json
            $json.applyOnce | Should -BeTrue
            $json.pinnedList[0].desktopAppId | Should -Be MSEdge
            $base=[Microsoft.Win32.RegistryKey]::OpenBaseKey([Microsoft.Win32.RegistryHive]::LocalMachine,[Microsoft.Win32.RegistryView]::Registry64)
            $key=$base.OpenSubKey($script:fixturePolicy,$true)
            try {
                $key.GetValueKind('ConfigureStartPins').ToString() | Should -Be DWord
                $key.GetValue('ConfigureStartPins') | Should -Be 1
                $key.GetValueKind('ConfigureStartPinsJSON').ToString() | Should -Be String
                $key.GetValue('ConfigureStartPinsJSON') | Should -Be $result.Path
                $key.SetValue('Unrelated','preserved')
            }
            finally { $key.Dispose();$base.Dispose() }
            $recurring=Set-OSDStageStartPinsConfiguration -Pins @() -ApplyOnce:$false
            $recurring.Outcome | Should -Be ConfiguredForEachSignIn
            $recurring.ApplyOnce | Should -BeFalse
            $recurring.Mode | Should -Be ReapplyAtSignIn
            $persistent=Get-Content $result.Path -Raw | ConvertFrom-Json
            $persistent.applyOnce | Should -BeFalse
            @($persistent.pinnedList).Count | Should -Be 0
            Set-OSDStageStartPinsConfiguration -Pins @() | Out-Null
            (Get-Content $result.Path -Raw | ConvertFrom-Json).applyOnce | Should -BeTrue
            $base=[Microsoft.Win32.RegistryKey]::OpenBaseKey([Microsoft.Win32.RegistryHive]::LocalMachine,[Microsoft.Win32.RegistryView]::Registry64)
            $key=$base.OpenSubKey($script:fixturePolicy,$true)
            try {
                $key.GetValue('Unrelated') | Should -Be preserved
                $key.SetValue('ConfigureStartPinsJSON','C:\Other\Layout.json')
            }
            finally { $key.Dispose();$base.Dispose() }
            $hash=(Get-FileHash $result.Path).Hash
            { Set-OSDStageStartPinsConfiguration -Pins @(@{desktopAppId='MSEdge'}) } | Should -Throw '*another configuration*'
            (Get-FileHash $result.Path).Hash | Should -Be $hash
        }
        finally {
            $env:ProgramData=$previousProgramData
            $base=[Microsoft.Win32.RegistryKey]::OpenBaseKey([Microsoft.Win32.RegistryHive]::LocalMachine,[Microsoft.Win32.RegistryView]::Registry64)
            try { $base.DeleteSubKeyTree($script:fixturePolicy,$false) } finally { $base.Dispose() }
        }
    }
    It 'loads a disposable SOFTWARE hive, writes the future path and rolls back failed taskbar commits' {
        InModuleScope OSDStage {
            Mock Test-OSDStageWinPE { $true }
            $target=Join-Path $TestDrive 'Hive Windows'
            $hive=Join-Path $target 'Windows\System32\Config\SOFTWARE'
            New-Item -ItemType Directory -Path (Split-Path $hive -Parent) -Force | Out-Null
            $fixture='OSDStageHiveTest_' + [guid]::NewGuid().ToString('N')
            $key=[Microsoft.Win32.Registry]::CurrentUser.CreateSubKey($fixture)
            try {
                $cv=$key.CreateSubKey('Microsoft\Windows NT\CurrentVersion')
                try {
                    $cv.SetValue('InstallationType','Client');$cv.SetValue('CurrentBuildNumber','26100')
                    $cv.SetValue('SystemRoot','C:\Windows');$cv.SetValue('EditionID','Enterprise');$cv.SetValue('UBR',4770)
                }
                finally { $cv.Dispose() }
                $key.Flush()
                & reg.exe save ('HKCU\' + $fixture) $hive /y | Out-Null
                $LASTEXITCODE | Should -Be 0
            }
            finally { $key.Dispose();[Microsoft.Win32.Registry]::CurrentUser.DeleteSubKeyTree($fixture,$false) }
            $admxDir=Join-Path $target 'Windows\PolicyDefinitions'
            New-Item -ItemType Directory -Path $admxDir -Force | Out-Null
            '<policyDefinitions><policies><policy name="LockedStartLayout" class="Both" key="Software\Policies\Microsoft\Windows\Explorer" valueName="LockedStartLayout"><enabledValue><decimal value="1" /></enabledValue><elements><text id="StartLayout_Name" valueName="StartLayoutFile" expandable="true" /></elements></policy></policies></policyDefinitions>' | Set-Content (Join-Path $admxDir 'StartMenu.admx')
            $pins=@(@{desktopAppId='MSEdge'},@{desktopAppId='Microsoft.Windows.Explorer'})
            # Initial failure must remove both policy values and the file.
            { Set-OSDStageOfflineTaskbar -WindowsPath $target -Pins $pins -Commit { throw 'first commit failed' } } | Should -Throw '*first commit failed*'
            Invoke-OSDStageOfflineSoftware -WindowsPath $target -Action {
                param($Software)
                $key=$Software.OpenSubKey('Policies\Microsoft\Windows\Explorer')
                try {
                    $key.GetValue('StartLayoutFile') | Should -BeNullOrEmpty
                    $key.GetValue('LockedStartLayout') | Should -BeNullOrEmpty
                } finally { $key.Dispose() }
            }
            Test-Path (Join-Path $target 'Windows\OEM\OSDStage\TaskbarLayoutModification.xml') | Should -BeFalse
            Set-OSDStageOfflineTaskbar -WindowsPath $target -Pins $pins -Commit { }
            $file=Join-Path $target 'Windows\OEM\OSDStage\TaskbarLayoutModification.xml'
            [IO.File]::ReadAllText($file) | Should -Be (ConvertTo-OSDStageTaskbarXml -Pins $pins)
            { Set-OSDStageOfflineTaskbar -WindowsPath $target -Pins @() -PinMode Enforced -Commit { } } | Should -Throw '*Initial*'
            [IO.File]::ReadAllText($file) | Should -Be (ConvertTo-OSDStageTaskbarXml -Pins $pins -PinMode Initial)
            Invoke-OSDStageOfflineSoftware -WindowsPath $target -Action {
                param($Software)
                $key=$Software.OpenSubKey('Policies\Microsoft\Windows\Explorer')
                try {
                    $key.GetValue('StartLayoutFile') | Should -Be 'C:\Windows\OEM\OSDStage\TaskbarLayoutModification.xml'
                    $key.GetValueKind('StartLayoutFile').ToString() | Should -Be ExpandString
                    $key.GetValue('LockedStartLayout') | Should -Be 1
                    $key.GetValueKind('LockedStartLayout').ToString() | Should -Be DWord
                    $key.GetValue('ReapplyStartLayoutEveryLogon') | Should -BeNullOrEmpty
                } finally { $key.Dispose() }
                $Software.OpenSubKey('Microsoft\Windows\CurrentVersion\Explorer') | Should -BeNullOrEmpty
            }
            $hash=(Get-FileHash $file).Hash
            { Set-OSDStageOfflineTaskbar -WindowsPath $target -Pins @() -Commit { throw 'commit failed fixture' } } | Should -Throw '*commit failed fixture*'
            (Get-FileHash $file).Hash | Should -Be $hash
            Invoke-OSDStageOfflineSoftware -WindowsPath $target -Action {
                param($Software)
                $key=$Software.OpenSubKey('OSDStage\DesktopSettings')
                try { $key.GetValue('TaskbarSha256') | Should -Be $hash } finally { $key.Dispose() }
            }
            # A pre-existing reapply policy belongs to its administrator and must be preserved.
            Invoke-OSDStageOfflineSoftware -WindowsPath $target -Action {
                param($Software)
                $key=$Software.OpenSubKey('Policies\Microsoft\Windows\Explorer',$true)
                try { $key.SetValue('ReapplyStartLayoutEveryLogon',1,[Microsoft.Win32.RegistryValueKind]::DWord) }
                finally { $key.Dispose() }
            }
            { Set-OSDStageOfflineTaskbar -WindowsPath $target -Pins @() -Commit { } } | Should -Throw '*existing policy*'
            (Get-FileHash $file).Hash | Should -Be $hash
            # Foreign policy is refused without touching layout, ownership or unrelated Start policy.
            Invoke-OSDStageOfflineSoftware -WindowsPath $target -Action {
                param($Software)
                $key=$Software.OpenSubKey('Policies\Microsoft\Windows\Explorer',$true)
                try {
                    $key.GetValue('ReapplyStartLayoutEveryLogon') | Should -Be 1
                    $key.DeleteValue('ReapplyStartLayoutEveryLogon')
                    $key.SetValue('StartLayoutFile','C:\Other\Layout.xml')
                    $key.SetValue('ConfigureStartPins',1,[Microsoft.Win32.RegistryValueKind]::DWord)
                } finally { $key.Dispose() }
            }
            { Set-OSDStageOfflineTaskbar -WindowsPath $target -Pins @() -Commit { } } | Should -Throw '*not an intact*'
            (Get-FileHash $file).Hash | Should -Be $hash
            Invoke-OSDStageOfflineSoftware -WindowsPath $target -Action {
                param($Software)
                $key=$Software.OpenSubKey('Policies\Microsoft\Windows\Explorer',$true)
                try {
                    $key.GetValue('StartLayoutFile') | Should -Be 'C:\Other\Layout.xml'
                    $key.GetValue('ConfigureStartPins') | Should -Be 1
                    $key.SetValue('StartLayoutFile','C:\Windows\OEM\OSDStage\TaskbarLayoutModification.xml',[Microsoft.Win32.RegistryValueKind]::ExpandString)
                } finally { $key.Dispose() }
            }
            Add-Content $file 'foreign edit'
            { Set-OSDStageOfflineTaskbar -WindowsPath $target -Pins @() -Commit { } } | Should -Throw '*not an intact*'
            # An exclusive file open proves the registry hive is no longer mounted.
            $stream=[IO.File]::Open($hive,[IO.FileMode]::Open,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None)
            $stream.Dispose()
        }
    }
}
