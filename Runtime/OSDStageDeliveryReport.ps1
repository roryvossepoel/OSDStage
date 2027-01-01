# Standalone reporting: no module import, network requests, installers or reboot actions.
function ConvertTo-OSDStageReportText {
    param([AllowNull()]$Value)
    if ($null -eq $Value) { return $null }
    $text = [string]$Value
    # Do not carry source URLs (including query tokens) or credential assignments into exports.
    $text = $text -replace '(?i)\b(?:https?|ftp)://\S+', '[URL omitted]'
    $text = $text -replace '(?i)\b(password|passwd|token|secret|apikey|api_key)\s*[:=]\s*\S+', '$1=[omitted]'
    if ($text.Length -gt 2048) { $text = $text.Substring(0, 2048) + '...' }
    return $text
}

function Select-OSDStageReportField {
    param($InputObject, [string[]]$Fields)
    $record = [ordered]@{}
    foreach ($field in $Fields) {
        $value = $null
        if ($InputObject -is [System.Collections.IDictionary]) {
            if ($InputObject.Contains($field)) { $value = $InputObject[$field] }
        } elseif ($null -ne $InputObject -and $InputObject.PSObject.Properties[$field]) {
            $value = $InputObject.$field
        }
        if ($value -is [string]) { $value = ConvertTo-OSDStageReportText $value }
        $record[$field] = $value
    }
    [pscustomobject]$record
}

function Get-OSDStageReportDevice {
    $device = [ordered]@{ ComputerName=$env:COMPUTERNAME; Manufacturer=$null; Model=$null; WindowsVersion=$null; Build=$null; Revision=$null; CollectionStatus='Unavailable' }
    try {
        $system = Get-CimInstance -ClassName Win32_ComputerSystem -OperationTimeoutSec 5 -ErrorAction Stop
        $device.Manufacturer = ConvertTo-OSDStageReportText $system.Manufacturer
        $device.Model = ConvertTo-OSDStageReportText $system.Model
        $windows = Get-ItemProperty -LiteralPath 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion' -ErrorAction Stop
        $device.WindowsVersion = $windows.DisplayVersion
        $device.Build = $windows.CurrentBuildNumber
        $device.Revision = $windows.UBR
        $device.CollectionStatus = 'Available'
    }
    catch { $device.CollectionStatus = 'Unavailable' } # Metadata is best effort.
    [pscustomobject]$device
}

function Get-OSDStageReportComponent {
    param($Package, $Definition, $Result, [string]$Directory)
    # Fixed runtime report names only. Never follow a ResultPath supplied by a package.
    $builtIns = @{
        Certificates='CertificateScript'; Services='ServiceScript'; FileSystem='FileSystemScript'
        EnvironmentVariables='EnvironmentVariableScript'; DesktopSettings='DesktopSettingsScript'
        WindowsFeatures='WindowsFeatureScript'; WindowsCapabilities='WindowsCapabilityScript'
        DefaultAssociations='DefaultAssociationScript'; WiFiProfiles='WiFiProfileScript'
    }
    $kind = $null; $fileName = $null; $identityField = $null
    if ($Definition.Source -eq 'BuiltIn' -and $builtIns.ContainsKey([string]$Definition.Id) -and
        $Definition.Type -eq $builtIns[[string]$Definition.Id]) {
        $kind = [string]$Definition.Id; $fileName = $kind + '-Result.json'
    }
    elseif ($Definition.Source -eq 'Repository' -and $Definition.PackageType -in @('Font','Certificate','Driver','Wallpaper','LockScreen')) {
        $kind = [string]$Definition.PackageType
        if ([string]$Definition.Id -notmatch '^[A-Za-z0-9][A-Za-z0-9_.-]*$') { return $null }
        $fileName = '{0}-{1}-Result.json' -f $kind, $Definition.Id
        $identityField = if ($kind -eq 'Font') { 'Id' } else { 'PackageId' }
    }
    elseif ($Definition.Id -eq 'RegistrySettings' -and $Definition.Source -eq 'Repository' -and $Definition.RegistryStageSchema -eq 1) {
        $kind = 'Registry'; $fileName = 'Registry-Result.json'
    }
    if (-not $kind) { return $null }
    $fields = switch ($kind) {
        { $_ -in @('Wallpaper','LockScreen') } {
            @('Setting','Edition','Status','Route','RouteReason','Outcome','ProviderStatus','RegistryVerified','AllowRegistryFallback','Step','ErrorCode')
        }
        'Font' { @('FileName','RegistrationName','Status','Outcome') }
        { $_ -in @('Certificate','Certificates') } { @('Subject','Thumbprint','Store','Status','Outcome') }
        'Driver' { @('Inf','Status','DriverStoreStatus','DeviceInstallStatus','DeviceBindingConfirmed','RestartNeeded') }
        'Services' { @('Name','Status','Outcome','StartupTypeRequested','StateRequested','StartupTypeBefore','StartupTypeAfter','StateBefore','StateAfter') }
        'FileSystem' { @('Kind','Action','Path','Status','Outcome') }
        'Registry' { @('Path','Name','Action','Type','ResolvedView','Status','Outcome') }
        'EnvironmentVariables' { @('Name','Action','Status','Outcome','Changed','AddedPathEntryCount') }
        'DesktopSettings' { @('Kind','Status','Outcome','PinCount','ApplyOnce','Mode','PinMode') }
        { $_ -in @('WindowsFeatures','WindowsCapabilities') } { @('Name','Action','Status','Outcome','StateBefore','StateAfter','RestartNeeded') }
        'DefaultAssociations' { @('Identifier','ProgId','AppName','Status','Outcome','UserDefaultsVerified') }
        'WiFiProfiles' { @('Name','Status','Outcome') }
    }
    $details = [pscustomobject]@{ Kind=$kind; Evidence='Unavailable'; Note='No matching component details are available for this execution.'; Fields=@($fields); Items=@() }
    if ($Package.Status -notin @('Succeeded','Failed')) {
        $details.Evidence = 'NotRun'; $details.Note = 'No component details imported for a package that did not run.'
        return $details
    }
    try {
        $file = Get-Item -LiteralPath (Join-Path $Directory $fileName) -ErrorAction Stop
        if ($file.PSIsContainer -or ($file.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $file.Length -gt 10MB) { throw 'Invalid detail file.' }
        $start = ([datetime]$(if ($Package.EvidenceStartedAtUtc) { $Package.EvidenceStartedAtUtc } else { $Result.StartedAtUtc })).ToUniversalTime()
        $end = ([datetime]$(if ($Package.EvidenceCompletedAtUtc) { $Package.EvidenceCompletedAtUtc } else { $Result.CompletedAtUtc })).ToUniversalTime()
        # Legacy component reports have no attempt timestamp. Require a write within this runner execution.
        if ($end -lt $start -or $file.LastWriteTimeUtc -lt $start -or $file.LastWriteTimeUtc -gt $end) { throw 'Stale detail file.' }
        $source = Get-Content -LiteralPath $file.FullName -Raw -Encoding UTF8 -ErrorAction Stop | ConvertFrom-Json -ErrorAction Stop
        if ($source.SchemaVersion -ne 2 -or [string]$source.DeploymentId -ne [string]$Result.DeploymentId -or
            $source.Status -ne $Package.Status) { throw 'Component identity or outcome mismatch.' }
        if ($identityField -and $source.$identityField -ne $Definition.Id) { throw 'Package identity mismatch.' }
        if ($kind -eq 'DefaultAssociations') {
            $rows = @($source.Associations)
            if ($source.Associations -isnot [array] -or $source.RequestedCount -ne $rows.Count) { throw 'Invalid association details.' }
        }
        else {
            $rows = @($source.Items)
            $countField = if ($kind -eq 'Font') { 'FontCount' } elseif ($kind -eq 'Driver') { 'InfCount' } else { 'OperationCount' }
            if ($source.Items -isnot [array] -or $source.$countField -ne $rows.Count) { throw 'Invalid component counts.' }
            $allowedStates = if ($kind -eq 'Font') { @('Installed','AlreadyPresent','Failed','Ignored') } else { @('Succeeded','Failed') }
            if (@($rows | Where-Object { $_.Status -notin $allowedStates }).Count -gt 0 -or
                ($source.Status -eq 'Succeeded' -and (@($rows | Where-Object Status -eq 'Failed').Count -gt 0 -or $rows.Count -eq 0))) { throw 'Invalid component outcomes.' }
        }
        if ($kind -in @('Wallpaper','LockScreen')) {
            $image = $rows[0]
            if ($rows.Count -ne 1 -or $image.Setting -cne $kind -or $image.PackageId -cne $Definition.Id -or
                $image.DeploymentId -ne $Result.DeploymentId -or $image.Status -ne $Package.Status -or
                $image.AllowRegistryFallback -isnot [bool] -or $Definition.ImagePolicy.AllowRegistryFallback -isnot [bool] -or
                $image.AllowRegistryFallback -ne $Definition.ImagePolicy.AllowRegistryFallback -or
                $image.Succeeded -isnot [bool] -or $image.Succeeded -ne ($Package.Status -eq 'Succeeded')) {
                throw 'Image evidence does not match the staged selection.'
            }
            if ($image.Succeeded -and !(($image.Route -eq 'CSP' -and $image.ProviderStatus -eq 1 -and $image.Outcome -eq 'Confirmed') -or
                ($image.Route -eq 'Registry' -and $image.AllowRegistryFallback -and $image.RegistryVerified -is [bool] -and
                 $image.RegistryVerified -and $image.Outcome -eq 'RegistryVerified'))) {
                throw 'Image confirmation is missing.'
            }
        }
        $details.Items = @(foreach ($row in $rows) {
            $values = [ordered]@{}
            foreach ($field in $fields) {
                $value = $row.$field
                if ($kind -eq 'Services' -and $field -match '^(StartupType|State)(Before|After)$') { $value = $row.($Matches[2]).($Matches[1]) }
                if ($kind -eq 'DesktopSettings' -and $field -in @('Outcome','PinCount','ApplyOnce','Mode','PinMode')) { $value = $row.Detail.$field }
                if ($kind -eq 'DefaultAssociations' -and $field -in @('Status','Outcome','UserDefaultsVerified')) { $value = $source.$field }
                # Copy scalars only; arbitrary nested properties must never leak into JSON/HTML.
                if ($value -is [string]) { $value = ConvertTo-OSDStageReportText $value }
                elseif ($null -ne $value -and $value -isnot [bool] -and $value -isnot [ValueType]) { $value = $null }
                $values[$field] = $value
            }
            [pscustomobject]$values
        })
        $details.Evidence = 'Matched'
        $details.Note = switch ($kind) {
            'DefaultAssociations' { 'Recorded import for first sign-in; current user defaults are not verified.' }
            { $_ -in @('Wallpaper','LockScreen') } { 'SetupComplete recorded the image route. Check the displayed image after sign-in.' }
            'DesktopSettings' { 'Recorded desktop settings. The rendered user layout is not verified.' }
            'Driver' { 'Driver Store and device-install outcomes are separate; successful import does not confirm an active device binding.' }
            'WiFiProfiles' { 'Profile import results; a working Wi-Fi connection is not verified.' }
            'EnvironmentVariables' { 'Machine environment changes; existing process environments are not verified.' }
            default { 'Recorded operations from this deployment execution.' }
        }
    }
    catch { $details.Evidence='Unavailable'; $details.Items=@() }
    return $details
}

function ConvertTo-OSDStageReportFinalAction {
    param($State)
    if ($null -eq $State) { return $null }
    $safe = Select-OSDStageReportField $State @('Action','Status','RequestedAtUtc')
    $reason = switch ([string]$State.Status) {
        'NotRequested' { 'No final action configured.' }
        'Pending' { 'Deployment is still running.' }
        'Waiting' { 'Waiting for Runner and Windows Setup to finish, then configured cleanup.' }
        'Requested' { 'Power request is being submitted; restart or shutdown completion is not verified.' }
        default { 'Final action was not requested. Inspect local finalization diagnostics for the reason.' }
    }
    $safe | Add-Member -NotePropertyName Reason -NotePropertyValue $reason
    return $safe
}

function Get-OSDStageReportRecoveryHistory {
    param($Result,$Manifest,[string]$Directory)
    $root=Join-Path $Directory 'Recovery'
    if (-not (Test-Path -LiteralPath $root -PathType Container)) { return $null }
    $original=$null
    $initialRows=@()
    $attempts=@(foreach ($folder in @(Get-ChildItem -LiteralPath $root -Directory -ErrorAction SilentlyContinue | Sort-Object Name)) {
        if ($folder.Name -notmatch '^Attempt-[0-9]{8}T[0-9]{6}Z-[a-f0-9]{8}$' -or
            ($folder.Attributes -band [IO.FileAttributes]::ReparsePoint)) { continue }
        try {
            $recordFile=Get-Item -LiteralPath (Join-Path $folder.FullName 'Attempt.json') -ErrorAction Stop
            if ($recordFile.PSIsContainer -or ($recordFile.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $recordFile.Length -gt 1MB) { continue }
            $record=Get-Content -LiteralPath $recordFile.FullName -Raw -Encoding UTF8 -ErrorAction Stop | ConvertFrom-Json -ErrorAction Stop
            if ($record.SchemaVersion -ne 1 -or $record.DeploymentId -ne $Result.DeploymentId -or
                $record.Attempt -ne $folder.Name -or $record.Trigger -ne 'Manual' -or
                $record.Status -notin @('Running','Succeeded','Failed') -or -not $record.StartedAtUtc) { continue }
            if ($record.Status -ne 'Running' -and (-not $record.CompletedAtUtc -or ([datetime]$record.CompletedAtUtc) -lt ([datetime]$record.StartedAtUtc))) { continue }
            if (-not $original) {
                try {
                    $previous=Get-Content -LiteralPath (Join-Path $folder.FullName 'PreviousRunner.json') -Raw -Encoding UTF8 -ErrorAction Stop | ConvertFrom-Json -ErrorAction Stop
                    if ($previous.DeploymentId -eq $Result.DeploymentId -and $previous.Status -in @('Failed','Succeeded') -and -not $previous.Recovery) {
                        $original=Select-OSDStageReportField $previous @('Status','StartedAtUtc','CompletedAtUtc','ExpectedPackageCount','SuccessfulPackageCount','FailedPackageCount','SkippedPackageCount')
                        $original | Add-Member -NotePropertyName Phase -NotePropertyValue 'SetupComplete'
                        $initialRows=@($previous.Packages)
                    }
                } catch {
                    # A confirmed fatal PreInstall failure can exist without a Runner result.
                    try {
                        $previousPre=Get-Content -LiteralPath (Join-Path $folder.FullName 'PreInstall.json') -Raw -Encoding UTF8 -ErrorAction Stop | ConvertFrom-Json -ErrorAction Stop
                        if ($previousPre.DeploymentId -eq $Result.DeploymentId -and $previousPre.Status -eq 'Failed' -and -not $previousPre.Recovery) {
                            $original=[pscustomobject]@{Phase='PreInstall';Status='Failed';StartedAtUtc=$previousPre.StartedAtUtc;CompletedAtUtc=$previousPre.CompletedAtUtc;ExpectedPackageCount=@($Manifest.Packages).Count;SuccessfulPackageCount=$null;FailedPackageCount=$null;SkippedPackageCount=$null}
                        }
                    } catch {}
                }
            }
            Select-OSDStageReportField $record @('Attempt','Trigger','Status','StartedAtUtc','CompletedAtUtc','InitialStatus','PreviousStatus','PreservedCount','RetryCount','RecoveredCount','PreInstallStatus','RunnerStatus','FailurePhase','SuccessfulPackageCount','FailedPackageCount','SkippedPackageCount','RebootRequired')
        } catch { } # Invalid or foreign records never become a successful attempt.
    })
    if ($attempts.Count -eq 0) { return $null }
    $comparison=@(foreach ($definition in @($Manifest.Packages)) {
        $old=@($initialRows | Where-Object Id -eq $definition.Id)
        $new=@($Result.Packages | Where-Object Id -eq $definition.Id)
        if ($Result.Phase -eq 'PreInstall') { $new=@() }
        [pscustomobject]@{
            Id=ConvertTo-OSDStageReportText $definition.Id
            DisplayName=ConvertTo-OSDStageReportText $definition.DisplayName
            OriginalStatus=if ($old.Count -eq 1 -and $old[0].WindowsUpdateStatus -eq 'Deferred') { 'Deferred' } elseif ($old.Count -eq 1) { ConvertTo-OSDStageReportText $old[0].Status } else { 'Not confirmed' }
            OriginalFailureType=if ($old.Count -eq 1 -and $old[0].FailureType) { ConvertTo-OSDStageReportText $old[0].FailureType } else { $null }
            CurrentStatus=if ($new.Count -eq 1 -and $new[0].WindowsUpdateStatus -eq 'Deferred') { 'Deferred' } elseif ($new.Count -eq 1) { ConvertTo-OSDStageReportText $new[0].Status } else { 'Not confirmed' }
            RecoveryDisposition=if ($new.Count -eq 1) { ConvertTo-OSDStageReportText $new[0].RecoveryDisposition } else { $null }
        }
    })
    [pscustomobject]@{Original=$original;Attempts=$attempts;Packages=$comparison}
}

function New-OSDStageDeliveryReport {
    [Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSUseShouldProcessForStateChangingFunctions', '', Justification='Builds an in-memory report object; no external state changes.')]
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Result, $Manifest, [Parameter(Mandatory)][string]$Directory,
        [ValidateSet('SetupComplete','PreInstall','ManualRecovery')][string]$Phase = 'SetupComplete')
    $checks = [Collections.Generic.List[object]]::new()
    $packages = @()
    $expected = @($Manifest.Packages | Where-Object { $null -ne $_ })
    $actual = @($Result.Packages | Where-Object { $null -ne $_ })
    $validId = [guid]::Empty
    $identityValid = [guid]::TryParse([string]$Result.DeploymentId, [ref]$validId) -and
        $validId -ne [guid]::Empty -and [string]$Result.DeploymentId -eq [string]$Manifest.DeploymentId
    $checks.Add([pscustomobject]@{ Name='DeploymentIdentity'; Passed=$identityValid; Detail='Result and staged manifest identify the same deployment.' })
    if ($Phase -eq 'PreInstall') {
        $packages = @(foreach ($app in $expected) {
            [pscustomobject]@{ Id=(ConvertTo-OSDStageReportText $app.Id); DisplayName=(ConvertTo-OSDStageReportText $app.DisplayName); Status='NotRun'; FailureType=if ($Result.Status -eq 'Failed') { 'PreInstallFailed' } else { $null } }
        })
    }
    else {
        $packages = @(foreach ($app in $actual) {
            $item = Select-OSDStageReportField $app @('Id','DisplayName','Source','Type','PackageType','Version','Architecture','Status','ExitCode','RebootRequired','DurationSeconds','AcquisitionOutcome','CacheUsed','PackageUpdated','FailureType','WindowsUpdateStatus','WindowsUpdateOutcome','RecoveryDisposition','EvidenceStartedAtUtc','EvidenceCompletedAtUtc','EvidencePhase')
            $item | Add-Member -NotePropertyName ErrorPresent -NotePropertyValue (-not [string]::IsNullOrWhiteSpace([string]$app.Error))
            $item
        })
        foreach ($app in $expected) {
            if (@($actual | Where-Object Id -eq $app.Id).Count -eq 0) {
                $packages += [pscustomobject]@{ Id=(ConvertTo-OSDStageReportText $app.Id); DisplayName=(ConvertTo-OSDStageReportText $app.DisplayName); Status='Unknown'; FailureType=if ($Result.Status -eq 'Running') { $null } else { 'MissingResult' } }
            }
        }
    }
    $complete = $Phase -in @('SetupComplete','ManualRecovery') -and $null -ne $Manifest -and
        $actual.Count -eq $expected.Count -and $Result.ExpectedPackageCount -eq $expected.Count -and
        @($expected | Where-Object { $id=$_.Id; @($actual | Where-Object Id -eq $id).Count -ne 1 }).Count -eq 0
    $checks.Add([pscustomobject]@{ Name='PackageResultsComplete'; Passed=$complete; Detail='Exactly one result is present for every staged package.' })
    # Terminal component detail validation requires a completion timestamp.
    # Checkpoints show the recorded runner outcomes, not unverified child files.
    if ($Phase -in @('SetupComplete','ManualRecovery') -and $identityValid -and $Result.Status -ne 'Running') {
        foreach ($package in $packages) {
            $definitions = @($expected | Where-Object Id -eq $package.Id)
            if ($definitions.Count -ne 1 -or @($actual | Where-Object Id -eq $package.Id).Count -ne 1) { continue }
            $component = Get-OSDStageReportComponent -Package $package -Definition $definitions[0] -Result $Result -Directory $Directory
            if ($null -ne $component) {
                $package | Add-Member -NotePropertyName Details -NotePropertyValue $component
                if ($component.Evidence -ne 'NotRun') {
                    $checks.Add([pscustomobject]@{ Name=('ComponentEvidence:' + $package.Id); Passed=($component.Evidence -eq 'Matched'); Detail=$component.Note })
                }
            }
        }
    }
    $knownStates = @($packages | Where-Object { $_.Status -notin @('Succeeded','Failed','Skipped') }).Count -eq 0
    $checks.Add([pscustomobject]@{ Name='PackageStatesKnown'; Passed=$knownStates; Detail='Every execution result has a recognized terminal state.' })
    $wu = $null
    $wuPackages = @($actual | Where-Object Id -eq 'WindowsUpdate')
    if ($Phase -in @('SetupComplete','ManualRecovery') -and $Result.Status -ne 'Running' -and @($expected | Where-Object Id -eq 'WindowsUpdate').Count -gt 0) {
        $wuValid = $false
        try {
            # Only the fixed sibling file is read, never a package-supplied path or URL.
            $wuPath = Join-Path $Directory 'WindowsUpdate-Result.json'
            $source = Get-Content -LiteralPath $wuPath -Raw -Encoding UTF8 -ErrorAction Stop | ConvertFrom-Json -ErrorAction Stop
            $wuValid = $identityValid -and $wuPackages.Count -eq 1 -and
                $source.DeploymentId -eq $Result.DeploymentId -and $source.Phase -eq $(if ($wuPackages[0].EvidencePhase) { $wuPackages[0].EvidencePhase } elseif ($Phase -eq 'ManualRecovery') { 'ManualRecovery' } else { 'LastWithinSetupComplete' }) -and
                ([datetime]$source.StartedAtUtc).ToUniversalTime() -ge ([datetime]$(if ($wuPackages[0].EvidenceStartedAtUtc) { $wuPackages[0].EvidenceStartedAtUtc } else { $Result.StartedAtUtc })).ToUniversalTime() -and
                ([datetime]$source.CompletedAtUtc).ToUniversalTime() -le ([datetime]$(if ($wuPackages[0].EvidenceCompletedAtUtc) { $wuPackages[0].EvidenceCompletedAtUtc } else { $Result.CompletedAtUtc })).ToUniversalTime() -and
                ([datetime]$source.CompletedAtUtc).ToUniversalTime() -ge ([datetime]$source.StartedAtUtc).ToUniversalTime() -and
                $wuPackages[0].WindowsUpdateStatus -eq $source.Status -and
                $wuPackages[0].WindowsUpdateOutcome -eq $source.Outcome -and
                $source.FoundCount -eq @($source.Items).Count -and
                $source.SelectedCount -eq @($source.Items | Where-Object Selected -eq $true).Count -and
                $source.InstalledCount -eq @($source.Items | Where-Object Status -eq 'Installed').Count
            if ($wuValid) {
                $wu = Select-OSDStageReportField $source @('Status','Outcome','Phase','ScanOnly','IncludeDrivers','SelectionPolicy','DriverClassMode','FoundCount','SelectedCount','InstalledCount','RebootRequired','RebootStateKnown','InstallationBlockedByReboot','RebootRequested','FurtherScanRequired','DurationSeconds','ReleaseUnchanged')
                $wu | Add-Member -NotePropertyName DriverClass -NotePropertyValue @($source.DriverClass | ForEach-Object { ConvertTo-OSDStageReportText $_ })
                $wu | Add-Member -NotePropertyName ExcludeDriverClass -NotePropertyValue @($source.ExcludeDriverClass | Where-Object { $_ -is [string] } | ForEach-Object { ConvertTo-OSDStageReportText $_ })
                $wu | Add-Member -NotePropertyName Items -NotePropertyValue @(foreach ($update in $source.Items) {
                    Select-OSDStageReportField $update @('UpdateId','Revision','Title','Type','DriverClass','Selected','SelectionReason','Status','DownloadResultCode','DownloadHResult','InstallResultCode','InstallHResult','RebootRequired')
                })
                $wu | Add-Member -NotePropertyName SkippedCount -NotePropertyValue @($wu.Items | Where-Object Status -eq 'Skipped').Count
            }
        }
        catch { $wuValid = $false }
        $checks.Add([pscustomobject]@{ Name='WindowsUpdateEvidence'; Passed=$wuValid; Detail='Windows Update details match this execution, its timestamps and package outcome; missing or stale details are not imported.' })
    }
    $failed = @($packages | Where-Object Status -eq 'Failed').Count
    $succeeded = @($packages | Where-Object Status -eq 'Succeeded').Count
    $skipped = @($packages | Where-Object Status -eq 'Skipped').Count
    $reboot = if (($Phase -eq 'PreInstall' -or $Result.Status -eq 'Running') -and $Result.RebootRequired -ne $true) { $null } else { $Result.RebootRequired }
    if ($null -ne $wu) {
        $checks.Add([pscustomobject]@{ Name='RestartEvidence'; Passed=($wu.RebootRequired -ne $true -or $Result.RebootRequired -eq $true); Detail='A restart required by Windows Update is reflected in the deployment result.' })
        if ($wu.RebootRequired -eq $true) { $reboot = $true }
    }
    $checks.Add([pscustomobject]@{ Name='ModuleMetadata'; Passed=(-not [string]::IsNullOrWhiteSpace([string]$Manifest.Runtime.ModuleVersion)); Detail='The staging module version was recorded in the manifest.' })
    $checks.Add([pscustomobject]@{ Name='CacheCurrency'; Passed=(@($packages | Where-Object { $_.AcquisitionOutcome -in @('FallbackCacheUsed','OfflineCacheUsed') }).Count -eq 0); Detail='Fallback/offline cache use requires review; successful installation alone does not confirm current content.' })
    $state = 'Attention'
    if ($Result.Status -eq 'Running') { $state = 'Attention' }
    elseif ($Result.Status -eq 'Failed' -or $failed -gt 0) { $state = 'Failed' }
    elseif ($Result.Status -eq 'Succeeded' -and $complete -and $knownStates -and $skipped -eq 0 -and
        @($checks | Where-Object Passed -eq $false).Count -eq 0 -and $reboot -eq $false -and
        ($null -eq $wu -or ($wu.FurtherScanRequired -eq $false -and $wu.ScanOnly -eq $false))) { $state = 'Succeeded' }
    $finalAction = $null
    if ($Result.PSObject.Properties['FinalAction'] -and $null -ne $Result.FinalAction) {
        $finalAction = ConvertTo-OSDStageReportFinalAction -State $Result.FinalAction
    }
    elseif ($Phase -eq 'PreInstall' -and $Manifest -and $Manifest.Runtime -and $Manifest.Runtime.PSObject.Properties['FinalAction'] -and $Manifest.Runtime.FinalAction -in @('Reboot','Shutdown')) {
        $finalAction = [pscustomobject]@{
            Action=$Manifest.Runtime.FinalAction
            Status=if ($Result.Status -eq 'Failed') { 'Skipped' } else { 'Pending' }
            Reason=if ($Result.Status -eq 'Failed') { 'PreInstall failed; no final action was armed.' } else { 'Installation is not complete; no final action was armed.' }
            RequestedAtUtc=$null
        }
    }
    if ($null -ne $finalAction -and $finalAction.Action -ne 'None' -and $finalAction.Status -in @('Skipped','Failed') -and $state -eq 'Succeeded') { $state = 'Attention' }
    $history=if ($identityValid) { Get-OSDStageReportRecoveryHistory -Result $Result -Manifest $Manifest -Directory $Directory } else { $null }
    if ($history -and @($history.Attempts).Count -gt 0) {
        $lastAttempt=$history.Attempts[-1]
        if ($lastAttempt.Status -eq 'Failed') { $state='Failed' }
        elseif ($lastAttempt.Status -eq 'Running' -and $state -eq 'Succeeded') { $state='Attention' }
    }
    $device = Get-OSDStageReportDevice
    if ($device.CollectionStatus -ne 'Available') {
        $checks.Add([pscustomobject]@{ Name='DeviceMetadata'; Passed=$false; Detail='Some device metadata could not be collected.' })
        if ($state -eq 'Succeeded') { $state = 'Attention' }
    }
    $report = [pscustomobject][ordered]@{
        SchemaVersion='1.1'; ReportId=[guid]::NewGuid().Guid; GeneratedAtUtc=[datetime]::UtcNow.ToString('o')
        DeploymentId=$Result.DeploymentId; Phase=$Phase; Status=$state; ExecutionStatus=$Result.Status; Summary=$null
        StartedAtUtc=$Result.StartedAtUtc; CompletedAtUtc=$Result.CompletedAtUtc; DurationSeconds=$Result.DurationSeconds
        Module=[pscustomobject]@{ Name='OSDStage'; Version=$Manifest.Runtime.ModuleVersion; GalleryUrl='https://www.powershellgallery.com/packages/OSDStage'; GitHubUrl='https://github.com/roryvossepoel/OSDStage'; DocumentationUrl='https://roryvossepoel.github.io/OSDStage/' }
        Device=$device
        Recovery=if ($Result.Recovery) {
            Select-OSDStageReportField $Result.Recovery @('Attempt','InitialStatus','PreviousStatus','InitialSucceededCount','PreservedCount','RetryCount','RecoveredCount')
        } else { $null }
        RecoveryHistory=$history
        RecoveryAvailable=($Result.Status -eq 'Failed' -and $identityValid -and $Manifest.Runtime.ManualRecovery -eq $true)
        Counts=[pscustomobject]@{ Expected=$expected.Count; Succeeded=$succeeded; Failed=$failed; Skipped=$skipped; UnknownOrNotRun=@($packages | Where-Object { $_.Status -notin @('Succeeded','Failed','Skipped') }).Count }
        FinalAction=$finalAction
        RebootRequired=$reboot; WindowsUpdate=$wu; Packages=@($packages); Checks=@($checks.ToArray())
        FailureType=(ConvertTo-OSDStageReportText $Result.FailureType); ErrorPresent=(-not [string]::IsNullOrWhiteSpace([string]$Result.Error))
        Scope='Execution evidence only. This report does not certify that Windows is fully patched or that Autopilot enrollment succeeded. Updates may become available after restart. Windows Update content is not cached by OSDStage.'
        Privacy='Registry/environment values, file content, Wi-Fi credentials, raw errors, command lines and source URLs are omitted. Device, component and certificate names and target paths remain; review before sharing. Consult local logs for diagnostics.'
    }
    # WinPE exclusions are not execution results. Report them separately in
    # every phase, including PreInstall, before the Runner has written Latest.
    if ($identityValid -and $Manifest.SkippedRepositoryPackages) {
        $excluded = @(foreach ($entry in $Manifest.SkippedRepositoryPackages) {
            $item = Select-OSDStageReportField $entry @('Id','PackageType','RequestedName','TargetArchitecture','Status','Reason')
            $item | Add-Member -NotePropertyName AvailableArchitectures -NotePropertyValue @($entry.AvailableArchitectures | ForEach-Object { ConvertTo-OSDStageReportText $_ })
            $item
        })
        $report | Add-Member -NotePropertyName SkippedRepositoryPackages -NotePropertyValue $excluded
        $report.Counts | Add-Member -NotePropertyName SkippedRepository -NotePropertyValue $excluded.Count
    }
    $report.Summary = Get-OSDStageReportSummary -Report $report
    return $report
}

function Get-OSDStageReportSummary {
    param([Parameter(Mandatory)]$Report)
    if ($Report.RecoveryHistory -and @($Report.RecoveryHistory.Attempts).Count -gt 0) {
        $last=$Report.RecoveryHistory.Attempts[-1]
        if ($last.Status -eq 'Failed') { return 'The latest manual recovery attempt failed. Package counts reflect the recorded installation result; review the attempt history and local logs.' }
        if ($last.Status -eq 'Running') { return 'Manual recovery checkpoint: no terminal attempt outcome is recorded. This does not establish whether the worker is still active.' }
    }
    if ($Report.ExecutionStatus -eq 'Running') { return 'Last recorded checkpoint. Deployment completion is not confirmed; this snapshot does not indicate whether execution is still active. Review the current result and runtime log.' }
    if ($Report.Phase -eq 'PreInstall' -and $Report.ExecutionStatus -eq 'Succeeded') { return 'Content preparation succeeded. Installation has not been confirmed; wait for the Runner result.' }
    if ($Report.Phase -eq 'PreInstall' -and $Report.ExecutionStatus -eq 'CompletedWithErrors') { return 'Content preparation completed with errors. Installation has not been confirmed; review the Runner result.' }
    if ($Report.Status -eq 'Failed') {
        if ($Report.RecoveryAvailable) { return 'Deployment failed. Review package results and the local runtime log. Manual recovery is available from the retained OSDStage runtime.' }
        return 'Deployment failed. Review package results and the local runtime log.'
    }
    if ($Report.Status -eq 'Succeeded') {
        if ($Report.Counts.SkippedRepository -gt 0) {
            $noun = if ($Report.Counts.SkippedRepository -eq 1) { 'package' } else { 'packages' }
            return "Deployment succeeded. WinPE skipped $($Report.Counts.SkippedRepository) repository $noun because the target architecture was unsupported."
        }
        return 'Recorded deployment execution succeeded.'
    }
    if ($Report.ExecutionStatus -ne 'Succeeded') { return 'Review the package results and evidence checks below.' }
    # Attention can have multiple independent causes. Keep the report a snapshot;
    # never infer current reboot state or claim cached payloads are current.
    $reasons = [Collections.Generic.List[string]]::new()
    $failedChecks = @($Report.Checks | Where-Object Passed -eq $false)
    if (@($failedChecks | Where-Object Name -eq 'CacheCurrency').Count -gt 0) {
        $cached = @($Report.Packages | Where-Object { $_.AcquisitionOutcome -in @('FallbackCacheUsed','OfflineCacheUsed') }).Count
        $reasons.Add($(if ($cached -gt 0) { "Content currency was not confirmed for $cached offline/fallback cache package(s)." } else { 'Cached content currency requires review.' }))
    }
    $otherChecks = @($failedChecks | Where-Object Name -ne 'CacheCurrency').Count
    if ($otherChecks -gt 0) { $reasons.Add("$otherChecks other evidence check(s) require review.") }
    if ($Report.Counts.Skipped -gt 0 -or $Report.Counts.UnknownOrNotRun -gt 0) { $reasons.Add('Some package outcomes require review.') }
    if ($Report.PSObject.Properties['FinalAction'] -and $Report.FinalAction -and $Report.FinalAction.Action -ne 'None' -and $Report.FinalAction.Status -in @('Skipped','Failed')) { $reasons.Add('The configured final action was not requested.') }
    if ($Report.RebootRequired -eq $true) { $reasons.Add('A restart was required at the recorded completion.') }
    elseif ($null -eq $Report.RebootRequired) { $reasons.Add('The restart requirement was not confirmed.') }
    if ($null -ne $Report.WindowsUpdate) {
        if ($Report.WindowsUpdate.ScanOnly -eq $true) { $reasons.Add('Windows Update was scan-only.') }
        if ($Report.WindowsUpdate.FurtherScanRequired -eq $true) { $reasons.Add('A follow-up Windows Update scan is recommended.') }
    }
    if ($reasons.Count -eq 0) { return 'Execution succeeded; review the recorded follow-up requirements below.' }
    return 'Execution succeeded. ' + ($reasons -join ' ')
}

function ConvertTo-OSDStageReportHtml {
    param([Parameter(Mandatory)]$Report)
    function Format-ReportValue {
        param($Value)
        if ($null -eq $Value -or [string]::IsNullOrWhiteSpace([string]$Value)) { return 'Unknown' }
        if ($Value -is [bool]) { if ($Value) { return 'Yes' } else { return 'No' } }
        [System.Net.WebUtility]::HtmlEncode([string]$Value)
    }
    function Format-ReportUtc {
        param($Value)
        if ($null -eq $Value -or [string]::IsNullOrWhiteSpace([string]$Value)) { return 'Unknown' }
        try {
            $culture = [Globalization.CultureInfo]::InvariantCulture
            if ($Value -is [datetime]) {
                $utc = if ($Value.Kind -eq [DateTimeKind]::Unspecified) { [datetime]::SpecifyKind($Value,[DateTimeKind]::Utc) } else { $Value.ToUniversalTime() }
            } else {
                $utc = ([datetimeoffset]::Parse([string]$Value,$culture,[Globalization.DateTimeStyles]::AssumeUniversal)).UtcDateTime
            }
            return (Format-ReportValue ($utc.ToString('yyyy-MM-dd HH:mm:ss',$culture) + ' UTC'))
        } catch { return (Format-ReportValue $Value) }
    }
    function Format-ReportTable {
        param([object[]]$Rows, [string[]]$Fields)
        $header = ($Fields | ForEach-Object {
            $label = if ($_ -eq 'Mode' -and $Fields -contains 'PinMode' -and $Fields -notcontains 'Kind') { 'Placement' }
                elseif ($_ -eq 'PinMode') { 'Pin mode' }
                elseif ($_ -eq 'DisplayName') { 'App' } elseif ($_ -eq 'DurationSeconds') { 'Duration' } elseif ($_ -eq 'AcquisitionOutcome') { 'Content acquisition' } elseif ($_ -eq 'CacheUsed') { 'USB cache available' } elseif ($_ -eq 'ApplyOnce') { 'Apply once' } elseif ($_ -eq 'RebootRequired') { 'Restart required (recorded)' } elseif ($_ -match 'AtUtc$') { $_ -creplace 'AtUtc$', 'At UTC' -creplace '([a-z])([A-Z])', '$1 $2' } else { $_ -creplace '([a-z])([A-Z])', '$1 $2' }
            '<th scope="col">' + (Format-ReportValue $label) + '</th>'
        }) -join ''
        $body = ($Rows | ForEach-Object {
            $row = $_
            '<tr>' + (($Fields | ForEach-Object {
                $value = if ($_ -eq 'DurationSeconds') { Format-ReportDuration $row.$_ }
                elseif ($_ -match 'AtUtc$') { Format-ReportUtc $row.$_ }
                elseif ($_ -eq 'DisplayName') {
                    $name = if ([string]::IsNullOrWhiteSpace([string]$row.DisplayName)) { $row.Id } else { $row.DisplayName }
                    Format-ReportValue $name
                }
                elseif ($_ -eq 'FailureType' -and [string]::IsNullOrWhiteSpace([string]$row.FailureType) -and
                    $row.Status -eq 'Succeeded' -and $row.ErrorPresent -ne $true) { 'n/a' }
                elseif ($_ -eq 'OriginalFailureType' -and $row.OriginalStatus -eq 'Succeeded' -and [string]::IsNullOrWhiteSpace([string]$row.OriginalFailureType)) { '&mdash;' }
                elseif ($_ -eq 'FailurePhase' -and $row.Status -eq 'Succeeded' -and [string]::IsNullOrWhiteSpace([string]$row.FailurePhase)) { '&mdash;' }
                elseif ($_ -eq 'RecoveryDisposition' -and $row.RecoveryDisposition -eq 'Retried' -and $row.CurrentStatus -eq 'Succeeded' -and $row.OriginalStatus -in @('Failed','Skipped','Deferred')) { 'Recovered' }
                elseif ($_ -eq 'Version' -and $row.Version -eq 'Current') { 'Unknown' }
                elseif ($_ -eq 'AcquisitionOutcome') {
                    switch ($row.AcquisitionOutcome) {
                        'CacheReused' { 'Cached payload reused' }
                        'OfflineCacheUsed' { 'Offline cache reused' }
                        'FallbackCacheUsed' { 'Fallback cache reused' }
                        'NotApplicable' { 'Not applicable' }
                        default { Format-ReportValue $row.AcquisitionOutcome }
                    }
                }
                elseif ($_ -eq 'Mode' -and $row.Mode -eq 'ReapplyAtSignIn') { 'Reapply at each sign-in' }
                elseif ($_ -eq 'Mode' -and $row.Mode -eq 'ApplyOnce') { 'Apply once' }
                elseif ($_ -eq 'Reason' -and $row.Reason -eq 'UnsupportedArchitecture') { 'Unsupported architecture' }
                elseif ($_ -eq 'AvailableArchitectures') { Format-ReportValue ($row.AvailableArchitectures -join ', ') }
                else { Format-ReportValue $row.$_ }
                $statusTone = if ($_ -in @('Status','OriginalStatus','CurrentStatus')) {
                    if ($row.$_ -in @('Succeeded','Installed','Matched','AlreadyPresent','Imported','Created','Written')) { 'good' }
                    elseif ($row.$_ -eq 'Failed') { 'bad' }
                    elseif ($row.$_ -in @('Attention','RebootRequired','Skipped','Unknown','NotRun','Deferred')) { 'warn' }
                    else { 'neutral' }
                }
                elseif ($_ -eq 'RecoveryDisposition' -and $row.RecoveryDisposition -in @('Preserved','Retried')) {
                    if ($value -eq 'Recovered') { 'good' } elseif ($row.RecoveryDisposition -eq 'Preserved') { 'neutral' } else { 'warn' }
                }
                elseif ($_ -eq 'Passed' -and $row.Passed -is [bool]) {
                    if ($row.Passed) { 'good' } elseif ($row.Name -eq 'CacheCurrency') { 'warn' } else { 'bad' }
                }
                elseif ($_ -in @('RebootRequired','FurtherScanRequired','InstallationBlockedByReboot','RestartNeeded') -and $row.$_ -is [bool] -and $row.$_) { 'warn' }
                if ($statusTone) { $value = '<span class="status ' + $statusTone + '">' + $value + '</span>' }
                $cellClass = if ($_ -eq 'Title') { ' class="title-cell"' }
                    elseif ($_ -in @('DisplayName','Name','Detail','Subject','Path','Inf','FileName','RegistrationName','Identifier','ProgId','AppName')) { ' class="text-cell"' }
                    else { '' }
                '<td' + $cellClass + '>' + $value + '</td>'
            }) -join '') + '</tr>'
        }) -join ''
        if (-not $body) { return '<p>No recorded items.</p>' }
        '<div class="scroll" tabindex="0"><table><thead><tr>' + $header + '</tr></thead><tbody>' + $body + '</tbody></table></div>'
    }
    function Format-ReportDuration {
        param($Seconds)
        if ($null -eq $Seconds -or [string]::IsNullOrWhiteSpace([string]$Seconds)) { return 'Unknown' }
        try { $number = [double]$Seconds } catch { return 'Unknown' }
        if ([double]::IsNaN($number) -or [double]::IsInfinity($number) -or $number -lt 0) { return 'Unknown' }
        $rounded = [math]::Round($number, 0, [MidpointRounding]::AwayFromZero)
        '{0:0} min {1:00} sec' -f [math]::Floor($rounded / 60), ($rounded % 60)
    }
    $repositorySection = ''
    $skippedLabel = 'Skipped'
    if ($Report.SkippedRepositoryPackages) {
        $skippedLabel = 'Skipped at runtime'
        $repositorySection = '<section class="panel"><h2>Repository packages skipped in WinPE (' + (Format-ReportValue $Report.Counts.SkippedRepository) + ')</h2>' +
            '<p class="muted">The totals above include only staged packages. WinPE excluded the following packages before installation.</p>' +
            (Format-ReportTable $Report.SkippedRepositoryPackages @('Id','PackageType','Status','Reason','TargetArchitecture','AvailableArchitectures')) + '</section>'
    }
    $recoverySection = ''
    if ($Report.Recovery -or $Report.RecoveryHistory) {
        $recoverySection='<section class="panel"><h2>Manual recovery</h2>'
        if ($Report.Recovery) {
            $recoverySection += '<p>Original execution: ' + (Format-ReportValue $Report.Recovery.InitialStatus) + ' &middot; Previous execution: ' + (Format-ReportValue $Report.Recovery.PreviousStatus) + '</p><p>Preserved: ' + (Format-ReportValue $Report.Recovery.PreservedCount) + ' &middot; Selected for retry: ' + (Format-ReportValue $Report.Recovery.RetryCount) + ' &middot; Recovered: ' + (Format-ReportValue $Report.Recovery.RecoveredCount) + ' &middot; Current execution: ' + (Format-ReportValue $Report.ExecutionStatus) + '</p>'
        }
        if ($Report.RecoveryHistory) {
            if ($Report.RecoveryHistory.Original) {
                $recoverySection += '<h3>Original deployment</h3>' + (Format-ReportTable @($Report.RecoveryHistory.Original) @('Phase','Status','CompletedAtUtc','ExpectedPackageCount','SuccessfulPackageCount','FailedPackageCount','SkippedPackageCount'))
            }
            $recoverySection += '<h3>Manual attempts</h3>' + (Format-ReportTable @($Report.RecoveryHistory.Attempts) @('Attempt','Status','StartedAtUtc','CompletedAtUtc','PreInstallStatus','RunnerStatus','PreservedCount','RetryCount','RecoveredCount','FailurePhase'))
            $recoverySection += '<details class="component-details" open><summary>Original vs current package outcomes</summary>' + (Format-ReportTable @($Report.RecoveryHistory.Packages) @('DisplayName','OriginalStatus','OriginalFailureType','CurrentStatus','RecoveryDisposition')) + '</details>'
        }
        $recoverySection += '<p class="muted">Original failures and subsequent attempts remain in the local Recovery directory. A missing terminal result is not proof of installation. Restart requirements include recorded outcomes from earlier attempts.</p></section>'
    }
    $checkTable = Format-ReportTable @($Report.Checks) @('Name','Passed','Detail')
    $deviceTable = Format-ReportTable @($Report.Device) @('ComputerName','Manufacturer','Model','WindowsVersion','Build','Revision')
    $updateContent = '<p>No correlated Windows Update details are available for this execution. See the checks below.</p>'
    if ($null -ne $Report.WindowsUpdate) {
        $filterDetail = ''
        if ($Report.WindowsUpdate.DriverClassMode -in @('Disabled','All','Include','Exclude')) {
            $filterClasses = if ($Report.WindowsUpdate.DriverClassMode -eq 'Include') { $Report.WindowsUpdate.DriverClass -join ', ' } elseif ($Report.WindowsUpdate.DriverClassMode -eq 'Exclude') { $Report.WindowsUpdate.ExcludeDriverClass -join ', ' }
            $filterDetail = '<p class="muted">Driver selection: ' + (Format-ReportValue $Report.WindowsUpdate.DriverClassMode) + $(if ($filterClasses) { ' (' + (Format-ReportValue $filterClasses) + ')' }) + '</p>'
        }
        $updateMetrics = foreach ($metric in @(
            @{Label='Found';Field='FoundCount'}, @{Label='Selected';Field='SelectedCount'},
            @{Label='Installed';Field='InstalledCount'}, @{Label='Skipped / excluded';Field='SkippedCount'}
        )) {
            '<div class="metric">' + $metric.Label + '<strong>' + (Format-ReportValue $Report.WindowsUpdate.($metric.Field)) + '</strong></div>'
        }
        $scanNote = if ($Report.WindowsUpdate.ScanOnly -eq $true) { '<p class="muted">Scan only: no update installation was requested. Selection does not mean installation.</p>' } else { '' }
        $updateContent = '<div class="update-metrics">' + ($updateMetrics -join '') + '</div>' + $scanNote + $filterDetail +
            (Format-ReportTable @($Report.WindowsUpdate) @('Status','Outcome','RebootRequired','RebootRequested','InstallationBlockedByReboot','FurtherScanRequired')) +
            (Format-ReportTable @($Report.WindowsUpdate.Items) @('Title','DriverClass','Selected','SelectionReason','Status','InstallResultCode','InstallHResult'))
    }
    $appPackages = @($Report.Packages | Where-Object { $_.PackageType -eq 'App' -and $_.Id -ne 'WindowsUpdate' -and $null -eq $_.Details })
    $appCard = if ($appPackages.Count -gt 0) {
        $appGroups = foreach ($group in @(
            @{Source='BuiltIn';Title='Built-in apps'},
            @{Source='Repository';Title='Repository apps'},
            @{Source='Unknown';Title='Apps with unknown source'}
        )) {
            $rows = @($appPackages | Where-Object {
                if ($group.Source -eq 'Unknown') { $_.Source -notin @('BuiltIn','Repository') }
                else { $_.Source -eq $group.Source }
            })
            if ($rows.Count -gt 0) {
                '<h3>' + $group.Title + '</h3>' +
                    (Format-ReportTable $rows @('DisplayName','Status','Version','ExitCode','DurationSeconds','AcquisitionOutcome','CacheUsed','RebootRequired','FailureType','ErrorPresent'))
            }
        }
        $cacheRows = @($appPackages | Where-Object { $_.Source -eq 'BuiltIn' -and $_.AcquisitionOutcome -ne 'NotApplicable' })
        $cacheNote = ''
        if ($cacheRows.Count -gt 0) {
            $available = @($cacheRows | Where-Object { $_.CacheUsed -is [bool] -and $_.CacheUsed -eq $true }).Count
            $unavailable = @($cacheRows | Where-Object { $_.CacheUsed -is [bool] -and $_.CacheUsed -eq $false }).Count
            $availability = if ($available -eq $cacheRows.Count) { 'Detected' } elseif ($unavailable -eq $cacheRows.Count) { 'Not detected' } elseif ($available -gt 0 -and $unavailable -gt 0) { 'Mixed recorded availability' } else { 'Unknown or incomplete' }
            $cacheNote = '<p class="cache-note"><strong>USB cache during PreInstall: ' + $availability + '</strong><span>Cached payloads can also be reused from local staging. USB availability does not prove which source supplied each installer.</span></p>'
        }
        '<section class="panel apps-card"><h2>Apps</h2>' + $cacheNote + ($appGroups -join '') + '</section>'
    } else { '' }
    $packageCards = $appCard + ((@(foreach ($package in @($Report.Packages | Where-Object { $_ -notin $appPackages })) {
        $name = if ([string]::IsNullOrWhiteSpace([string]$package.DisplayName)) { $package.Id } else { $package.DisplayName }
        $details = $package.Details
        if ($null -ne $details -and $details.Evidence -eq 'Matched' -and @($details.Items).Count -gt 0) {
            $groups = switch ($details.Kind) {
                'FileSystem' {
                    if (@($details.Items | Where-Object { $_.Kind -notin @('File','Directory') }).Count -eq 0) {
                        @{Title='Files';Key='File';Field='Kind';Fields=@('Action','Path','Status','Outcome')}
                        @{Title='Folders';Key='Directory';Field='Kind';Fields=@('Action','Path','Status','Outcome')}
                    }
                }
                'EnvironmentVariables' {
                    if (@($details.Items | Where-Object { $_.Action -notin @('Set','Remove','AppendPath') }).Count -eq 0) {
                        @{Title='Environment variables';Key='Set','Remove';Field='Action';Fields=@('Name','Action','Status','Outcome','Changed')}
                        @{Title='Extend PATH';Key='AppendPath';Field='Action';Fields=@('Name','Status','Outcome','Changed','AddedPathEntryCount')}
                    }
                }
                'DesktopSettings' {
                    if (@($details.Items | Where-Object { $_.Kind -notin @('StartPins','TaskbarPins') }).Count -eq 0) {
                        @{Title='Start menu';Key='StartPins';Field='Kind';Fields=@('Status','Outcome','PinCount','ApplyOnce','Mode')}
                        @{Title='Taskbar';Key='TaskbarPins';Field='Kind';Fields=@('Status','Outcome','PinCount','Mode','PinMode')}
                    }
                }
            }
            if ($groups) {
                $populatedGroups = @($groups | Where-Object {
                    $candidate = $_
                    @($details.Items | Where-Object { $_.($candidate.Field) -in @($candidate.Key) }).Count -gt 0
                })
                for ($groupIndex = 0; $groupIndex -lt $populatedGroups.Count; $groupIndex++) {
                    $displayGroup = $populatedGroups[$groupIndex]
                    $rows = @($details.Items | Where-Object { $_.($displayGroup.Field) -in @($displayGroup.Key) })
                    '<section class="panel package-card"><h2>' + $displayGroup.Title + '</h2><p class="muted">' +
                        (Format-ReportValue $details.Note) + '</p>' + (Format-ReportTable $rows $displayGroup.Fields) +
                        '<p class="shared-package">Shared package: ' + (Format-ReportValue $name) + ' &middot; Overall status: ' + (Format-ReportValue $package.Status) + '</p>'
                    if ($groupIndex -eq $populatedGroups.Count - 1) {
                        '<details class="component-details"><summary>' + (Format-ReportValue $name) + ' &ndash; shared package / component details</summary>' +
                            (Format-ReportTable @($package) @('Status','Version','ExitCode','DurationSeconds','RebootRequired','FailureType','ErrorPresent')) + '</details>'
                    }
                    '</section>'
                }
                continue
            }
        }
        '<section class="panel package-card"><h2>' + (Format-ReportValue $name) + '</h2>' +
            (Format-ReportTable @($package) @('Status','Version','ExitCode','DurationSeconds','AcquisitionOutcome','RebootRequired','FailureType','ErrorPresent'))
        if ($null -ne $package.Details) {
            $details = $package.Details
            '<details class="component-details"><summary>Recorded component details</summary><p class="muted">' +
                (Format-ReportValue $details.Note) + '</p>' +
                (Format-ReportTable @($details.Items) @($details.Fields)) + '</details>'
        }
        if ($package.Id -eq 'WindowsUpdate') {
            '<details class="component-details" open><summary>Update details</summary>' + $updateContent + '</details>'
        }
        '</section>'
    })) -join '')
    $headline = if ($Report.Phase -in @('SetupComplete','ManualRecovery') -and $Report.ExecutionStatus -eq 'Succeeded' -and $Report.Status -ne 'Failed' -and (-not $Report.RecoveryHistory -or $Report.RecoveryHistory.Attempts[-1].Status -ne 'Running')) { 'Deployment complete.' } else { 'Deployment report.' }
    $state = Format-ReportValue $Report.Status
    $durationLabel = if ($Report.Phase -eq 'ManualRecovery') { 'Recovery runner duration' } else { 'Execution duration' }
    # Approved website mark, embedded for offline reporting. Separate SVG IDs
    # prevent references in one instance from resolving to another instance.
    $markTemplate = @'
<svg class="brand-mark" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <path id="face" d="M222 14Q244 1 268 14L477 119Q499 131 476 146L283 252Q260 266 237 253L37 149Q12 137 34 120Z"/>
    <path id="edge" d="M24 134Q24 143 37 149L237 253Q260 266 283 252L476 146Q487 140 489 131L489 161Q489 174 476 181L282 289Q260 303 237 290L36 184Q24 178 24 166Z"/>
    <clipPath id="tile"><use href="#face"/></clipPath>
    <filter id="soft-shadow" x="-.2" y="-.2" width="1.4" height="1.4">
      <feGaussianBlur stdDeviation="8"/>
    </filter>
    <g id="overhang" clip-path="url(#tile)">
      <use href="#edge" transform="translate(0 -94)" fill="#073b29" opacity=".45" filter="url(#soft-shadow)"/>
    </g>
    <path id="rim" d="M26 139Q28 145 37 149L237 253Q260 266 283 252L476 146" fill="none" stroke-linecap="round" stroke-width="3"/>
    <linearGradient id="highlight">
      <stop stop-color="#e1ffeb" stop-opacity=".52"/><stop offset=".55" stop-color="#c0ffdb" stop-opacity=".3"/><stop offset="1" stop-color="#8ce4b8" stop-opacity=".05"/>
    </linearGradient>
    <linearGradient id="mint" x2="1" y2="1" gradientUnits="objectBoundingBox">
      <stop stop-color="#c2f5d7"/><stop offset="1" stop-color="#8ad9aa"/>
    </linearGradient>
    <linearGradient id="mint-edge">
      <stop stop-color="#8edcb0"/><stop offset=".48" stop-color="#9ae2b9"/><stop offset=".53" stop-color="#58ae7d"/><stop offset="1" stop-color="#66bc8b"/>
    </linearGradient>
    <linearGradient id="jade" x2="1" y2="1">
      <stop stop-color="#33d38d"/><stop offset="1" stop-color="#21a260"/>
    </linearGradient>
    <linearGradient id="jade-edge">
      <stop stop-color="#26bb77"/><stop offset=".48" stop-color="#1b985b"/><stop offset=".53" stop-color="#067339"/><stop offset="1" stop-color="#10723d"/>
    </linearGradient>
    <linearGradient id="forest" x1="0" y1="0" x2="1" y2=".8">
      <stop stop-color="#267c52"/><stop offset=".6" stop-color="#195538"/><stop offset="1" stop-color="#103a28"/>
    </linearGradient>
    <linearGradient id="forest-edge">
      <stop stop-color="#0b3826"/><stop offset=".5" stop-color="#0b3322"/><stop offset=".54" stop-color="#08271b"/><stop offset="1" stop-color="#0d3323"/>
    </linearGradient>
    <path id="prompt" d="m187 77 61 41-61 41m81 0h76"/>
  </defs>
  <g transform="translate(0 206)">
    <use href="#edge" fill="url(#mint-edge)"/>
    <use href="#face" fill="url(#mint)"/>
    <use href="#overhang"/>
    <use href="#rim" stroke="url(#highlight)"/>
  </g>
  <g transform="translate(0 103)">
    <use href="#edge" fill="url(#jade-edge)"/>
    <use href="#face" fill="url(#jade)"/>
    <use href="#overhang"/>
    <use href="#rim" stroke="url(#highlight)"/>
  </g>
  <use href="#edge" fill="url(#forest-edge)"/>
  <use href="#face" fill="url(#forest)"/>
  <use href="#rim" stroke="url(#highlight)" opacity=".54"/>
  <g fill="none" stroke-width="20" stroke-linecap="round" stroke-linejoin="round">
    <use href="#prompt" stroke="#0b3625" transform="translate(0 4)"/>
    <use href="#prompt" stroke="#f9fcf6"/>
  </g>
</svg>
'@
    $brandMark = $markTemplate -replace 'id="','id="report-header-' -replace 'href="#','href="#report-header-' -replace 'url\(#','url(#report-header-'
    $overviewMark = $markTemplate -replace 'id="','id="report-overview-' -replace 'href="#','href="#report-overview-' -replace 'url\(#','url(#report-overview-'
    $footerMark = $markTemplate -replace 'id="','id="report-footer-' -replace 'href="#','href="#report-footer-' -replace 'url\(#','url(#report-footer-'
    @"
<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>OSDStage delivery report</title>
<style>
/* Shared visual tokens from the OSDStage website; the report stays self-contained. */
:root {
    color-scheme: light dark;
    --ink:#192f39; --heading:#143d32; --soft:#4f6269; --accent:#126854;
    --edge:#d6e5df; --paper:#fff; --wash:#edf5f1; --canvas:#f3f8f6; --footer:#e5efeb;
    --hover:#f1f7f4; --shadow:0 12px 32px #183f3010; --focus:#126854;
    --good:#185e46; --good-bg:#e4f2e9; --warn:#76500a; --warn-bg:#fff0ce;
    --bad:#942d29; --bad-bg:#fbe7e5; --neutral:#455c68; --neutral-bg:#eaf0f2;
}
@media (prefers-color-scheme:dark) {
    :root {
        --ink:#e7f2ef; --heading:#e2f5ee; --soft:#b1c6c8; --accent:#8cdbc3;
        --edge:#314c4b; --paper:#172a2e; --wash:#203b34; --canvas:#102023; --footer:#142c2d;
        --hover:#223938; --shadow:0 12px 32px #0003; --focus:#8cdbc3;
        --good:#9be3c2; --good-bg:#24463a; --warn:#ffdc91; --warn-bg:#4a3920;
        --bad:#ffb4ab; --bad-bg:#492a2b; --neutral:#c4d7de; --neutral-bg:#2e4149;
    }
}
* { box-sizing:border-box }
body { margin:0; background:var(--canvas); color:var(--ink); font:16px/1.6 ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif }
a { color:var(--accent); text-underline-offset:4px }
a:focus-visible,summary:focus-visible,.scroll:focus-visible { outline:3px solid var(--focus); outline-offset:3px }
.skip-link { position:absolute; top:8px; left:12px; z-index:2; transform:translateY(-160%); background:var(--paper); padding:12px 18px; border-radius:8px; font-weight:700 }
.skip-link:focus { transform:none }
.site-header { background:var(--paper); border-top:3px solid var(--accent) }
.nav-wrap,main,.footer-wrap { width:min(100%,1600px); margin:auto; padding-inline:clamp(16px,3vw,48px) }
.nav-wrap { min-height:82px; padding-block:16px; display:flex; align-items:center; justify-content:space-between; gap:18px }
.brand { display:inline-flex; align-items:center; gap:12px; color:var(--ink); font-size:1.45rem; font-weight:750; letter-spacing:-.04em; text-decoration:none }
.brand-mark { width:38px; height:38px; flex-shrink:0 }
.header-label { font-size:1rem; color:var(--soft); text-align:right; overflow-wrap:anywhere }
main { padding-bottom:40px }
.report-hero { display:grid; grid-template-columns:minmax(0,1.05fr) minmax(0,.95fr); gap:clamp(24px,5vw,72px); align-items:center; padding:48px 0 32px }
.eyebrow { margin:0 0 16px; font-size:.95rem; font-weight:750; letter-spacing:.12em; text-transform:uppercase; color:var(--accent) }
h1,h2,h3 { margin:0; line-height:1.2; letter-spacing:-.03em; color:var(--heading) }
h1 { font-size:clamp(2.15rem,4vw,3.55rem); font-weight:800; line-height:1.08; letter-spacing:-.05em }
h1 span { display:block; color:var(--accent) }
h2 { font-size:1.6rem; font-weight:750; overflow-wrap:anywhere }
h3 { font-size:1.13rem; font-weight:700; margin-top:23px }
p { max-width:90ch; color:var(--soft); overflow-wrap:anywhere }
.lead { font-size:1.13rem; line-height:1.65; margin:20px 0 0 }
.execution-card { min-width:0; border:1px solid var(--edge); border-radius:20px; background:var(--paper); box-shadow:var(--shadow); overflow:hidden }
.card-heading { padding:18px 22px; background:var(--wash); display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap }
.card-heading .brand { font-size:1.1rem; letter-spacing:-.015em }
.card-heading .brand-mark { width:32px; height:32px }
.run-facts { margin:0; padding:10px 22px 14px }
.run-facts>div { display:flex; justify-content:space-between; gap:16px; padding:12px 0; border-bottom:1px solid var(--edge); font-size:1rem }
.run-facts>div:last-child { border:0 }
.run-facts dt { color:var(--soft) }
.run-facts dd { margin:0; font-weight:650; text-align:right; overflow-wrap:anywhere }
.snapshot-note { margin:0; padding:0 22px 18px; font-size:.86rem }
.badge,.status { display:inline-block; padding:4px 11px; border-radius:999px; font-size:.94rem; line-height:1.45; font-weight:700; background:var(--neutral-bg); color:var(--neutral); white-space:normal; overflow-wrap:normal }
.badge.Succeeded,.status.good { background:var(--good-bg); color:var(--good) }
.badge.Attention,.status.warn { background:var(--warn-bg); color:var(--warn) }
.badge.Failed,.status.bad { background:var(--bad-bg); color:var(--bad) }
.metrics { display:grid; grid-template-columns:repeat(5,minmax(0,1fr)); gap:14px; margin:0 0 32px }
.metric { background:var(--paper); border:1px solid var(--edge); border-radius:16px; padding:18px 20px; font-size:1rem; color:var(--soft); font-weight:600; box-shadow:var(--shadow); overflow-wrap:anywhere }
.metric strong { display:block; font-size:2.1rem; line-height:1.2; letter-spacing:-.04em; color:var(--heading); margin-top:6px; font-variant-numeric:tabular-nums }
section.panel,details { min-width:0; background:var(--paper); border:1px solid var(--edge); border-radius:18px; padding:24px 26px; margin:20px 0; box-shadow:var(--shadow) }
summary { cursor:pointer; font-size:1.25rem; line-height:1.4; font-weight:700; color:var(--heading); padding:10px 0; min-height:44px; overflow-wrap:anywhere }
summary::marker { color:var(--accent) }
.scroll { overflow:auto; margin-top:16px; border-radius:10px; scrollbar-color:var(--soft) var(--wash) }
table { border-collapse:separate; border-spacing:0; width:100%; font-size:1rem; font-variant-numeric:tabular-nums }
th,td { text-align:left; padding:13px 12px; border-bottom:1px solid var(--edge); vertical-align:top; overflow-wrap:anywhere }
td { min-width:5rem }
td.text-cell { min-width:12rem }
td.title-cell { min-width:19rem }
th { background:var(--wash); color:var(--heading); font-size:.94rem; line-height:1.4; font-weight:700 }
tbody tr:last-child td { border-bottom:0 }
tbody tr:hover { background:var(--hover) }
code { font-family:ui-monospace,Consolas,monospace; font-size:.94em; overflow-wrap:anywhere }
.muted { font-size:1rem; color:var(--soft) }
.cache-note { max-width:none; padding:14px 16px; background:var(--wash); border:1px solid var(--edge); border-radius:12px; margin:16px 0 }
.cache-note strong,.cache-note span { display:block }
.cache-note strong { color:var(--heading) }
.cache-note span { margin-top:4px }
.shared-package { font-size:.94rem; margin-bottom:0 }
.update-metrics { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,150px),1fr)); gap:10px; margin:12px 0 16px }
.update-metrics .metric { padding:12px 14px; box-shadow:none }
.update-metrics .metric strong { font-size:1.75rem }
.deployment-meta { padding:8px 0 0; font-size:.94rem; color:var(--soft) }
.deployment-meta p { margin:5px 0; max-width:none }
.site-footer { background:var(--footer) }
.footer-wrap { padding-block:30px; display:flex; justify-content:space-between; gap:28px; align-items:center }
.footer-wrap p { font-size:.94rem; margin:6px 0 0 }
.footer-links { display:flex; flex-wrap:wrap; gap:12px 24px; font-size:1rem }
.footer-links a { text-decoration:none; font-weight:600 }
.footer-links a:hover { text-decoration:underline }
details.component-details { background:var(--wash); border:0; border-radius:12px; box-shadow:none; padding:0 16px 14px; margin:18px 0 0 }
details.component-details:not([open]) { padding-bottom:0 }
details.component-details>summary { padding:14px 0; font-size:1rem }
details.component-details .scroll { background:var(--paper) }
details.component-details .muted { margin:2px 0 10px }
@media(max-width:1000px) {
    table { min-width:max-content; width:100% }
    td.text-cell,td.title-cell { max-width:25rem }
}
@media(max-width:850px) {
    .report-hero { grid-template-columns:1fr; gap:24px; padding:34px 0 26px }
    .metrics { grid-template-columns:repeat(3,minmax(0,1fr)) }
    .footer-wrap { align-items:flex-start; flex-direction:column }
}
@media(max-width:520px) {
    .nav-wrap { flex-wrap:wrap; gap:6px 12px; padding-block:12px }
    .header-label { text-align:left; font-size:.94rem }
    .brand { font-size:1.3rem }
    .metrics { grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px; margin-bottom:22px }
    .metric { padding:14px }
    .metric strong { font-size:1.85rem }
    section.panel,details { padding:18px 16px; margin:16px 0 }
    .card-heading,.run-facts { padding-inline:16px }
    .run-facts>div { flex-wrap:wrap; gap:4px 12px }
    .run-facts dd { text-align:left }
    details.component-details { padding-inline:12px }
}
@media print {
    :root { color-scheme:light; --ink:#192f39; --heading:#143d32; --soft:#40535a; --accent:#126854; --edge:#b9c9c1; --paper:#fff; --wash:#eff5f1; --canvas:#fff; --footer:#fff; --shadow:none; --good:#185e46; --good-bg:#e4f2e9; --warn:#76500a; --warn-bg:#fff0ce; --bad:#942d29; --bad-bg:#fbe7e5; --neutral:#455c68; --neutral-bg:#eaf0f2 }
    body { font-size:11pt }
    .skip-link { display:none }
    main,.nav-wrap,.footer-wrap { width:100%; padding-inline:0 }
    .nav-wrap { min-height:52px }
    .report-hero { padding:16px 0; gap:16px; grid-template-columns:1fr 1fr }
    h1 { font-size:26px }
    .lead,.run-facts>div,.header-label,.muted,.deployment-meta { font-size:11pt }
    .metrics { grid-template-columns:repeat(5,minmax(0,1fr)); gap:6px; margin-bottom:12px }
    .metric { padding:8px; font-size:10pt }
    .metric strong { font-size:20px }
    section.panel,details { padding:12px; margin:12px 0; box-shadow:none }
    details.component-details { padding:6px }
    .scroll { overflow:visible }
    table { min-width:0; table-layout:auto; font-size:9pt }
    th,td { padding:4px; min-width:0; max-width:none; font-size:9pt }
    td.text-cell,td.title-cell { min-width:0; max-width:none }
    .badge,.status { font-size:9pt; padding:2px 4px }
    tr,header,.report-hero,.metrics { break-inside:avoid }
    h2,h3,summary { break-after:avoid }
    .footer-wrap { padding-block:14px }
    a { color:inherit }
}
</style></head><body>
<a class="skip-link" href="#main">Skip to report</a>
<header class="site-header"><div class="nav-wrap"><a class="brand" href="https://roryvossepoel.github.io/OSDStage/">$brandMark<span>OSDStage</span></a><span class="header-label">Delivery report &middot; $(Format-ReportValue $Report.Module.Version)</span></div></header>
<main id="main"><div class="report-hero"><div><div class="eyebrow">Your deployment, recorded</div><h1>$headline<span>Your results.</span></h1><p class="lead">$(Format-ReportValue $Report.Summary)</p>
$(if ($Report.ErrorPresent -or $Report.FailureType) { '<p class="muted">Failure type: ' + (Format-ReportValue $Report.FailureType) + '. See the local runtime log for diagnostics.</p>' })
</div><div class="execution-card"><div class="card-heading"><span class="brand">$overviewMark<span>Execution overview</span></span><span class="badge $state">$state</span></div>
<dl class="run-facts"><div><dt>Execution</dt><dd>$(Format-ReportValue $Report.ExecutionStatus)</dd></div><div><dt>Phase</dt><dd>$(Format-ReportValue $Report.Phase)</dd></div><div><dt>Restart required (recorded)</dt><dd>$(Format-ReportValue $Report.RebootRequired)</dd></div><div><dt>$durationLabel</dt><dd>$(Format-ReportDuration $Report.DurationSeconds)</dd></div></dl><p class="muted snapshot-note">Recorded snapshot: $(Format-ReportUtc $Report.GeneratedAtUtc). Not a live system or restart check.</p></div></div>
<div class="metrics"><div class="metric">Expected<strong>$(Format-ReportValue $Report.Counts.Expected)</strong></div><div class="metric">Succeeded<strong>$(Format-ReportValue $Report.Counts.Succeeded)</strong></div><div class="metric">Failed<strong>$(Format-ReportValue $Report.Counts.Failed)</strong></div><div class="metric">$skippedLabel<strong>$(Format-ReportValue $Report.Counts.Skipped)</strong></div><div class="metric">Unknown / not run<strong>$(Format-ReportValue $Report.Counts.UnknownOrNotRun)</strong></div></div>
$repositorySection$recoverySection
<section class="panel"><h2>Device</h2>$deviceTable</section>
$packageCards
$(if ($Report.PSObject.Properties['FinalAction'] -and $null -ne $Report.FinalAction -and -not ($Report.FinalAction.Action -eq 'None' -and $Report.FinalAction.Status -eq 'NotRequested')) { '<section class="panel"><h2>Final action</h2>' + (Format-ReportTable @($Report.FinalAction) @('Action','Status','RequestedAtUtc')) + '<p class="muted">' + (Format-ReportValue $Report.FinalAction.Reason) + '</p>' + '<p class="muted">Requested records submission of the power request; it does not verify that the computer restarted or shut down.</p></section>' })
<p class="muted">Unavailable values are shown as Unknown; n/a or a dash means not applicable to a successful outcome. Versions describe the recorded package payload. Raw error messages are retained in local runtime logs.</p>
<details open><summary>Evidence checks</summary>$checkTable</details>
<section class="panel"><h2>Scope and follow-up</h2><p>$(Format-ReportValue $Report.Scope)</p><p>$(Format-ReportValue $Report.Privacy)</p></section>
$(if ($Report.RecoveryAvailable) {
    '<section class="deployment-meta"><h2>Manual recovery available</h2><p>After resolving the cause, open a native Windows PowerShell console as an elevated administrator or Local SYSTEM before first sign-in and review the retry plan. From the retained OSDStage staging directory, run <code>.\Retry-OSDStage.ps1 -PlanOnly</code>. No automatic restart is requested.</p></section>'
})
<div class="deployment-meta"><p>Deployment <code>$(Format-ReportValue $Report.DeploymentId)</code></p><p>Started: $(Format-ReportUtc $Report.StartedAtUtc) &middot; Completed: $(Format-ReportUtc $Report.CompletedAtUtc)</p><p>Report <code>$(Format-ReportValue $Report.ReportId)</code> &middot; Generated: $(Format-ReportUtc $Report.GeneratedAtUtc)</p></div>
</main><footer class="site-footer"><div class="footer-wrap"><div><span class="brand">$footerMark<span>OSDStage</span></span><p>Your choices. Ready before OOBE. &middot; $(Format-ReportValue $Report.Module.Version)</p></div><nav class="footer-links" aria-label="Project links"><a href="https://www.powershellgallery.com/packages/OSDStage">PowerShell Gallery &#8599;</a><a href="https://github.com/roryvossepoel/OSDStage">GitHub &#8599;</a><a href="https://roryvossepoel.github.io/OSDStage/">Documentation &#8599;</a></nav></div></footer>
</body></html>
"@
}

function Write-OSDStageDeliveryReport {
    param([Parameter(Mandatory)]$Result, $Manifest, [Parameter(Mandatory)][string]$Directory,
        [ValidateSet('SetupComplete','PreInstall','ManualRecovery')][string]$Phase = 'SetupComplete')
    $jsonPath = Join-Path $Directory 'DeliveryReport.json'
    $htmlPath = Join-Path $Directory 'DeliveryReport.html'
    $suffix = '.' + [guid]::NewGuid().ToString('N') + '.tmp'
    try {
        # Invalidate the old pair first: failure must never leave an older green report as current.
        foreach ($path in @($jsonPath, $htmlPath)) {
            if (Test-Path -LiteralPath $path -PathType Leaf) { Remove-Item -LiteralPath $path -Force -ErrorAction Stop }
        }
        $report = New-OSDStageDeliveryReport -Result $Result -Manifest $Manifest -Directory $Directory -Phase $Phase
        $json = $report | ConvertTo-Json -Depth 16
        # Render the serialized schema, so HTML and JSON describe precisely the same report.
        $html = ConvertTo-OSDStageReportHtml -Report ($json | ConvertFrom-Json)
        [IO.File]::WriteAllText($jsonPath + $suffix, $json, [Text.UTF8Encoding]::new($false))
        [IO.File]::WriteAllText($htmlPath + $suffix, $html, [Text.UTF8Encoding]::new($false))
        Move-Item -LiteralPath ($jsonPath + $suffix) -Destination $jsonPath -Force -ErrorAction Stop
        Move-Item -LiteralPath ($htmlPath + $suffix) -Destination $htmlPath -Force -ErrorAction Stop
    }
    finally {
        foreach ($path in @($jsonPath + $suffix, $htmlPath + $suffix)) {
            if (Test-Path -LiteralPath $path -PathType Leaf) { Remove-Item -LiteralPath $path -Force -ErrorAction SilentlyContinue }
        }
    }
}
