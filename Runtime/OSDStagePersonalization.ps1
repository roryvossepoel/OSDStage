# Dot-sourced by the SetupComplete runner. Image packages contain data only.
# Resolve the active Windows edition here. WinPE and subsequent license changes
# cannot establish which policies were available during SetupComplete.
function Get-OSDStagePersonalizationEdition {
    if ($env:OS -ne 'Windows_NT' -or $PSVersionTable.PSEdition -ne 'Desktop' -or
        -not [Environment]::Is64BitProcess -or
        (Test-Path -LiteralPath 'HKLM:\SYSTEM\CurrentControlSet\Control\MiniNT') -or
        [Security.Principal.WindowsIdentity]::GetCurrent().User.Value -ne 'S-1-5-18') {
        throw 'Personalization requires 64-bit Windows PowerShell under LocalSystem in full Windows.'
    }
    $version = Get-ItemProperty -LiteralPath 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion' -ErrorAction Stop
    if ([int]$version.CurrentBuildNumber -lt 22000 -or $version.InstallationType -ne 'Client') {
        throw 'Personalization requires a Windows 11 client.'
    }
    return [string]$version.EditionID
}

function Open-OSDStagePersonalizationRegistry {
    [Microsoft.Win32.RegistryKey]::OpenBaseKey([Microsoft.Win32.RegistryHive]::LocalMachine,
        [Microsoft.Win32.RegistryView]::Registry64)
}

function Get-OSDStageSharedEnvironment {
    [pscustomobject]@{
        Education=[Windows.System.Profile.EducationSettings,Windows.System.Profile,ContentType=WindowsRuntime]::IsEducationEnvironment
        Shared=[Windows.System.Profile.SharedModeSettings,Windows.System.Profile,ContentType=WindowsRuntime]::IsEnabled
    }
}

function Test-OSDStageRegularPro {
    # Some Pro builds have no MDM_CloudDesktop bridge class. Require negative
    # WinRT signals and check all four Windows 365 Boot indicators separately.
    # https://learn.microsoft.com/windows/configuration/shared-pc/set-up-shared-or-guest-pc
    # https://learn.microsoft.com/troubleshoot/windows-365/troubleshoot-windows-365-boot
    $signals = Get-OSDStageSharedEnvironment
    if ($signals.Education -isnot [bool] -or $signals.Education -or
        $signals.Shared -isnot [bool] -or $signals.Shared) { return $false }
    $machine = Open-OSDStagePersonalizationRegistry
    try {
        $device = 'SOFTWARE\Microsoft\PolicyManager\current\device'
        $nodes = 'SOFTWARE\Microsoft\Windows\CurrentVersion\SharedPC\NodeValues'
        $indicators = @(
            @{Path="$device\CloudDesktop"; Name='BootToCloudMode'}
            @{Path="$device\WindowsLogon"; Name='OverrideShellProgram'}
            @{Path=$nodes; Name='18'}
            @{Path=$nodes; Name='01'}
        )
        foreach ($indicator in $indicators) {
            $key = $machine.OpenSubKey($indicator.Path)
            if (!$key) { continue }
            try {
                if ($key.GetValueNames() -notcontains $indicator.Name) { continue }
                if ($key.GetValueKind($indicator.Name) -ne [Microsoft.Win32.RegistryValueKind]::DWord -or
                    $key.GetValue($indicator.Name) -ne 0) { return $false }
            } finally { $key.Dispose() }
        }
        return $true
    } finally { $machine.Dispose() }
}

function Resolve-OSDStagePersonalizationRoute {
    param($Record)
    # https://learn.microsoft.com/windows/client-management/mdm/personalization-csp
    # https://learn.microsoft.com/windows/client-management/mdm/clouddesktop-csp
    $Record.Route = 'EligibilityUnknown'
    $Record.RouteReason = 'EditionUnknown'
    if ($Record.Edition -match '^(Enterprise(S|G)?|Education|IoTEnterpriseS?)N?$') {
        $Record.Route = 'CSP'
        $Record.RouteReason = 'SupportedEdition'
        return
    }
    if ($Record.Edition -match '^Core(N|SingleLanguage|CountrySpecific)?$') {
        $Record.RouteReason = 'EditionWithoutCspSupport'
    } elseif ($Record.Edition -match '^Professional(Education|Workstation)?N?$') {
        $Record.RouteReason = 'EligibilityReadFailed'
        $bridge = 'root\cimv2\mdm\dmmap'
        $shared = @(Get-CimInstance -Namespace $bridge -ClassName MDM_SharedPC -OperationTimeoutSec 6 -ErrorAction Stop)
        $sharedMode = $null
        if ($shared.Count -gt 1) { return }
        if ($shared.Count -eq 1) {
            $row = $shared[0]
            if ($row.ParentID -ne './Vendor/MSFT' -or $row.InstanceID -ne 'SharedPC' -or
                $row.PSObject.Properties.Name -notcontains 'SetEduPolicies' -or
                $row.PSObject.Properties.Name -notcontains 'EnableSharedPCMode') { return }
            $sharedMode = $row.EnableSharedPCMode
            if (($null -ne $row.SetEduPolicies -and $row.SetEduPolicies -isnot [bool]) -or
                ($null -ne $sharedMode -and $sharedMode -isnot [bool])) { return }
            if ($row.SetEduPolicies) {
                $Record.Route = 'CSP'
                $Record.RouteReason = 'SetEduPolicies'
                return
            }
        }
        $missingClass = $false
        try {
            $cloud = @(Get-CimInstance -Namespace $bridge -ClassName MDM_CloudDesktop -OperationTimeoutSec 6 -ErrorAction Stop)
        } catch {
            $missingClass = ($_.FullyQualifiedErrorId -match '0x80041010' -or
                ('{0:X8}' -f $_.Exception.HResult) -eq '80041010' -or
                ($_.Exception.PSObject.Properties.Name -contains 'NativeErrorCode' -and
                    [string]$_.Exception.NativeErrorCode -eq 'InvalidClass'))
            if (!$missingClass) { throw }
        }
        if ($missingClass) {
            $Record.RouteReason = 'CloudModeUnknown'
            if ($Record.Edition -notmatch '^ProfessionalN?$' -or $sharedMode -or !(Test-OSDStageRegularPro)) { return }
            $Record.RouteReason = 'ProNoEducationOrBootIndicators'
        } else {
            if ($cloud.Count -gt 1) { return }
            if ($cloud.Count -eq 1) {
                $row = $cloud[0]
                if ($row.ParentID -notin @('./Vendor/MSFT','./Device/Vendor/MSFT') -or
                    $row.InstanceID -ne 'CloudDesktop' -or
                    $row.PSObject.Properties.Name -notcontains 'BootToCloudPCEnhanced') { return }
                $mode = $row.BootToCloudPCEnhanced
                if ($null -ne $mode -and [string]$mode -notin @('0','1','2')) { return }
                if ([string]$mode -eq '1') {
                    if ($sharedMode -ne $true) { $Record.RouteReason = 'SharedModeUnconfirmed'; return }
                    $Record.Route = 'CSP'
                    $Record.RouteReason = 'SharedBootToCloud'
                    return
                }
                if ([string]$mode -eq '2' -and $sharedMode) { $Record.RouteReason = 'ProSignalsDisagree'; return }
            }
            $Record.RouteReason = 'ProWithoutCspPrerequisites'
        }
    } else { return }

    # The direct registry route is optional, outside the documented CSP, and
    # must only be selected where permitted by applicable licensing terms.
    $Record.Route = if ($Record.AllowRegistryFallback -is [bool] -and $Record.AllowRegistryFallback) {
        'Registry'
    } else { 'Unavailable' }
}

function Assert-OSDStagePersonalizationAccess {
    param([IO.FileSystemInfo]$Item, [switch]$ParentDirectory)
    if ($Item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Unexpected reparse point.' }
    $sidType = [Security.Principal.SecurityIdentifier]
    $acl = $Item.GetAccessControl()
    $trusted = @('S-1-5-18','S-1-5-32-544')
    if ($acl.GetOwner($sidType).Value -notin $trusted) { throw 'Untrusted image location owner.' }
    if (!$ParentDirectory -and $Item -is [IO.DirectoryInfo] -and !$acl.AreAccessRulesProtected) {
        throw 'Unprotected image directory.'
    }
    $unsafe = [Security.AccessControl.FileSystemRights]'Delete,DeleteSubdirectoriesAndFiles,ChangePermissions,TakeOwnership'
    if (!$ParentDirectory) { $unsafe = $unsafe -bor [Security.AccessControl.FileSystemRights]::Write }
    foreach ($rule in $acl.GetAccessRules($true,$true,$sidType)) {
        if ($rule.AccessControlType -eq 'Allow' -and $rule.IdentityReference.Value -notin $trusted -and
            ($rule.FileSystemRights -band $unsafe) -and
            (!$ParentDirectory -or !($rule.PropagationFlags -band [Security.AccessControl.PropagationFlags]::InheritOnly))) {
            throw 'Unsafe image location permissions.'
        }
    }
}

function Save-OSDStagePersonalizationImage {
    param([string]$ImagePath, [string]$Setting, [guid]$DeploymentId, [string]$ExpectedImageSha256)
    $source = Get-Item -LiteralPath $ImagePath -Force -ErrorAction Stop
    if ($ImagePath -notmatch '^[A-Za-z]:\\' -or $source.PSIsContainer -or
        ($source.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        $source.Extension -notin @('.png','.jpg','.jpeg') -or $source.Length -eq 0) {
        throw 'Expected a local image file.'
    }
    # Keep images after staging cleanup. A user must be able to read them but
    # cannot replace a file or redirect a SYSTEM copy with a junction.
    $root = [Environment]::GetFolderPath([Environment+SpecialFolder]::CommonApplicationData)
    if ($root -notmatch '^[A-Za-z]:\\') { throw 'Expected a local ProgramData folder.' }
    $folder = Join-Path $root 'OSDStage'
    $trusted = @('S-1-5-18','S-1-5-32-544')
    $acl = [Security.AccessControl.DirectorySecurity]::new()
    $acl.SetAccessRuleProtection($true,$false)
    foreach ($sid in @($trusted + 'S-1-5-32-545')) {
        $access = if ($sid -in $trusted) { 'FullControl' } else { 'ReadAndExecute' }
        $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new(
            [Security.Principal.SecurityIdentifier]::new($sid),$access,'ContainerInherit,ObjectInherit','None','Allow'))
    }
    foreach ($segment in @('','Personalization',$DeploymentId.ToString('D'))) {
        if ($segment) { $folder = Join-Path $folder $segment }
        if (![IO.Directory]::Exists($folder)) { [IO.Directory]::CreateDirectory($folder,$acl) | Out-Null }
        $info = Get-Item -LiteralPath $folder -Force -ErrorAction Stop
        if ($info -isnot [IO.DirectoryInfo]) { throw 'Invalid personalization directory.' }
        Assert-OSDStagePersonalizationAccess $info -ParentDirectory:(!$segment)
    }
    $destination = Join-Path $folder ($Setting + $source.Extension.ToLowerInvariant())
    $reader = [IO.File]::OpenRead($source.FullName)
    try {
        $digest = (Get-FileHash -InputStream $reader -Algorithm SHA256 -ErrorAction Stop).Hash
        if ($ExpectedImageSha256 -and $digest -ne $ExpectedImageSha256) { throw 'Extracted image digest mismatch.' }
        $reader.Position = 0

        # A manual recovery can reuse the same verified file, never replace it.
        if (![IO.File]::Exists($destination)) {
            # Streaming into a new file inherits the protected parent directory's
            # permissions. Rename only after the entire image has been verified.
            $temporary = Join-Path $folder ([guid]::NewGuid().ToString('N') + '.tmp')
            $writer = [IO.File]::Open($temporary,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
            try {
                try { $reader.CopyTo($writer) } finally { $writer.Dispose() }
                if ((Get-FileHash -LiteralPath $temporary -Algorithm SHA256 -ErrorAction Stop).Hash -ne $digest) {
                    throw 'Personalization image copy failed integrity verification.'
                }
                [IO.File]::Move($temporary,$destination)
            } finally { if ([IO.File]::Exists($temporary)) { [IO.File]::Delete($temporary) } }
        }
        Assert-OSDStagePersonalizationAccess (Get-Item -LiteralPath $destination -Force -ErrorAction Stop)
        if ((Get-FileHash -LiteralPath $destination -Algorithm SHA256 -ErrorAction Stop).Hash -ne $digest) {
            throw 'An existing file has a different identity.'
        }
    } finally { $reader.Dispose() }
    return $destination
}

function Assert-OSDStageImagePolicy {
    param($Machine, [string]$Target, $Record)
    $policy = 'SOFTWARE\Policies\Microsoft\Windows\Personalization'
    $current = 'SOFTWARE\Microsoft\Windows\CurrentVersion'
    $rules = @{}
    if ($Target -eq 'DesktopImage') {
        $rules["$current\Policies\System"] = @('Wallpaper')
        $rules["$current\Policies\ActiveDesktop"] = @('NoChangingWallPaper')
        $rules[$policy] = @('DesktopImage','Wallpaper','NoChangingWallPaper')
    } else {
        $rules[$policy] = @('LockScreenImage','NoChangingLockScreen','NoLockScreen')
    }
    $rules['SOFTWARE\Microsoft\PolicyManager\current\device\Personalization'] = @(($Target+'Path'),($Target+'Url'))
    foreach ($path in $rules.Keys) {
        $key = $Machine.OpenSubKey($path)
        if (!$key) { continue }
        try {
            foreach ($name in $rules[$path]) {
                if ($key.GetValueNames() -notcontains $name) { continue }
                if ($name -like 'No*' -and $key.GetValueKind($name) -eq [Microsoft.Win32.RegistryValueKind]::DWord -and
                    $key.GetValue($name) -eq 0) { continue }
                $Record.Outcome = 'Conflict'
                throw 'An existing policy controls this image.'
            }
        } finally { $key.Dispose() }
    }
}

function Set-OSDStageRegistryImage {
    param([string]$LocalFile,[string]$Target,[string]$Sibling,$Record)
    if ($Record.AllowRegistryFallback -isnot [bool] -or !$Record.AllowRegistryFallback -or $Record.Route -ne 'Registry') {
        throw 'Registry fallback requires explicit authorization for this image.'
    }
    $Record.Step = 'RegistryPreflight'
    $branch = 'SOFTWARE\Microsoft\Windows\CurrentVersion\PersonalizationCSP'
    $fields = @(($Target+'Path'),($Target+'Url'))
    $regSZ = [Microsoft.Win32.RegistryValueKind]::String
    $raw = [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames
    $machine = Open-OSDStagePersonalizationRegistry
    $csp = $null
    $added = @()
    function Get-ImageSiblingState {
        $state = [ordered]@{}
        foreach ($suffix in 'Path','Url','Status') {
            $name = $Sibling + $suffix
            if ($csp.GetValueNames() -contains $name) {
                $state[$name] = [ordered]@{ Type=[int]$csp.GetValueKind($name); Value=$csp.GetValue($name,$null,$raw) }
            }
        }
        return ($state | ConvertTo-Json -Compress -Depth 4)
    }
    function Test-ImageValue([string]$Name) {
        return ($csp.GetValueNames() -contains $Name -and $csp.GetValueKind($Name) -eq $regSZ -and
            [string]::Equals($csp.GetValue($Name,$null,$raw),$LocalFile,[StringComparison]::Ordinal))
    }
    try {
        Assert-OSDStageImagePolicy $machine $Target $Record
        $csp = $machine.OpenSubKey($branch,$true)
        if (!$csp) { $csp = $machine.CreateSubKey($branch) }
        $before = Get-ImageSiblingState
        # Never synthesize a CSP status. Only a genuine provider can confirm it.
        foreach ($field in $fields) {
            Assert-OSDStageImagePolicy $machine $Target $Record
            if ($csp.GetValueNames() -contains $field -or
                ($added.Count -eq 0 -and $csp.GetValueNames() -contains $fields[1]) -or
                $csp.GetValue(($Target+'Status'),$null,$raw) -eq 2) {
                $Record.Outcome = 'Conflict'
                throw 'An image or copy operation already exists.'
            }
            $Record.Step = 'RegistryWrite'
            $csp.SetValue($field,$LocalFile,$regSZ)
            $added += $field
        }
        $Record.Step = 'RegistryReadBack'
        Assert-OSDStageImagePolicy $machine $Target $Record
        if (![string]::Equals($before,(Get-ImageSiblingState),[StringComparison]::Ordinal) -or
            !(Test-ImageValue $fields[0]) -or !(Test-ImageValue $fields[1])) {
            throw 'Image registry verification failed.'
        }
        $Record.RegistryVerified = $true
        $Record.Outcome = 'RegistryVerified'
    } catch {
        # Only undo this call's own values. Leave concurrent changes intact.
        foreach ($field in $added) {
            try {
                if (Test-ImageValue $field) { $csp.DeleteValue($field,$false) }
                if ($csp.GetValueNames() -contains $field) { $Record.Outcome = 'RollbackIncomplete' }
            } catch { $Record.Outcome = 'RollbackIncomplete' }
        }
        throw
    } finally {
        if ($csp) { $csp.Dispose() }
        $machine.Dispose()
    }
}

function Get-OSDStagePersonalizationInstance {
    $rows = @(Get-CimInstance -Namespace 'root\cimv2\mdm\dmmap' -ClassName MDM_Personalization -OperationTimeoutSec 10 -ErrorAction Stop)
    if (!$rows.Count) { return }
    if ($rows.Count -ne 1 -or $rows[0].ParentID -ne './Vendor/MSFT' -or $rows[0].InstanceID -ne 'Personalization') {
        throw 'Ambiguous Personalization instance.'
    }
    return $rows[0]
}

function Test-OSDStageImageUri {
    param([string]$Value,[string]$LocalFile)
    if ([string]::IsNullOrWhiteSpace($Value)) { return $false }
    try {
        $url = [uri]::new($Value,[UriKind]::Absolute)
        return ($url.IsFile -and !$url.IsUnc -and !$url.Host -and !$url.Query -and !$url.Fragment -and $url.LocalPath -eq $LocalFile)
    } catch { return $false }
}

function Set-OSDStageCspImage {
    param([string]$LocalFile,[string]$Target,[string]$Sibling,$Record)
    $bridge = 'root\cimv2\mdm\dmmap'
    $targetUrl = ([uri]::new($LocalFile,[UriKind]::Absolute)).AbsoluteUri
    if (!(Test-OSDStageImageUri $targetUrl $LocalFile)) { throw 'Expected a local image URI.' }
    $key = $Target+'Url'
    $other = $Sibling+'Url'
    $status = $Target+'Status'
    $Record.Step = 'ReadClass'
    $schema = Get-CimClass -Namespace $bridge -ClassName MDM_Personalization -OperationTimeoutSec 10 -ErrorAction Stop
    foreach ($field in @('ParentID','InstanceID',$key,$status,$other)) {
        if ($schema.CimClassProperties.Name -notcontains $field) { throw 'Missing Personalization field.' }
    }
    $Record.Step = 'ReadBefore'
    $machine = Open-OSDStagePersonalizationRegistry
    try {
        Assert-OSDStageImagePolicy $machine $Target $Record
        # A previous registry setting may be invisible to the WMI bridge.
        $existing = $machine.OpenSubKey('SOFTWARE\Microsoft\Windows\CurrentVersion\PersonalizationCSP')
        if ($existing) {
            try {
                if ($existing.GetValueNames() -contains $key -or
                    $existing.GetValueNames() -contains ($Target+'Path') -or $existing.GetValue($status) -eq 2) {
                    $Record.Outcome = 'Conflict'
                    throw 'An image or copy operation already exists.'
                }
            } finally { $existing.Dispose() }
        }
    } finally { $machine.Dispose() }
    $before = Get-OSDStagePersonalizationInstance
    $previous = ''
    if ($null -ne $before) {
        if (![string]::IsNullOrEmpty([string]$before.$key) -or $before.$status -eq 2) {
            $Record.Outcome = 'Conflict'
            throw 'An image or copy operation already exists.'
        }
        $previous = [string]$before.$other
    }
    # Only update the selected URL. Neither status nor the sibling URL is writable here.
    $change = @{}
    $change[$key] = $targetUrl
    if ($null -eq $before) {
        $Record.Step = 'NewInstance'
        $change['ParentID'] = './Vendor/MSFT'
        $change['InstanceID'] = 'Personalization'
        New-CimInstance -Namespace $bridge -ClassName MDM_Personalization -Property $change -OperationTimeoutSec 12 -ErrorAction Stop | Out-Null
    } else {
        $Record.Step = 'SetInstance'
        Set-CimInstance -InputObject $before -Property $change -OperationTimeoutSec 12 -ErrorAction Stop | Out-Null
    }
    $Record.Step = 'ReadBack'
    $until = [DateTime]::UtcNow.AddSeconds(40)
    for ($read = 1; $read -le 21; $read++) {
        $after = Get-OSDStagePersonalizationInstance
        if ($null -ne $after) {
            if ([string]$after.$other -cne $previous) {
                $Record.Outcome = 'OtherUrlChanged'
                throw 'The provider changed the other image.'
            }
            $code = $after.$status
            if ($null -ne $code -and ($code -is [array] -or [string]$code -notmatch '^[0-9]{1,10}$')) {
                throw 'Invalid provider status.'
            }
            $Record.ProviderStatus = if ($null -eq $code) { $null } else { [uint32]$code }
            if (Test-OSDStageImageUri ([string]$after.$key) $LocalFile) {
                if ($Record.ProviderStatus -eq 1) { $Record.Outcome = 'Confirmed'; return }
                if ($Record.ProviderStatus -in @(3,4,5,6)) {
                    $Record.Outcome = 'ProviderError'
                    throw 'The CSP reported a copy failure.'
                }
            }
        }
        if ([DateTime]::UtcNow -ge $until -or $read -eq 21) { break }
        Start-Sleep -Seconds 2
    }
    $Record.Outcome = 'Unconfirmed'
    throw 'The CSP did not confirm both the requested URL and copy status.'
}

function Invoke-OSDStagePersonalization {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][ValidateSet('Wallpaper','LockScreen')][string]$Setting,
        [Parameter(Mandatory)][string]$ImagePath,
        [Parameter(Mandatory)][guid]$DeploymentId,
        [Parameter(Mandatory)][string]$PackageId,
        [Parameter(Mandatory)][ValidateScript({ $_ -is [bool] })]$AllowRegistryFallback,
        [ValidatePattern('\A[a-fA-F0-9]{64}\z')][string]$ExpectedImageSha256
    )
    $ErrorActionPreference = 'Stop'
    if ($DeploymentId -eq [guid]::Empty) { throw 'A deployment identity is required.' }
    $record = [pscustomobject][ordered]@{
        DeploymentId=$DeploymentId.ToString('D'); PackageId=$PackageId; Setting=$Setting
        AllowRegistryFallback=$AllowRegistryFallback; Edition=$null
        Route='EligibilityUnknown'; RouteReason='NotEvaluated'; Outcome='Error'
        ProviderStatus=$null; RegistryVerified=$false; Succeeded=$false; Step='Context'; ErrorCode=$null
    }
    try {
        $record.Edition = Get-OSDStagePersonalizationEdition
        $record.Step = 'Eligibility'
        Resolve-OSDStagePersonalizationRoute $record
        if ($record.Route -notin @('CSP','Registry')) {
            $record.Outcome = 'NotApplied'
            return $record
        }
        $record.Step = 'SaveImage'
        $localFile = Save-OSDStagePersonalizationImage $ImagePath $Setting $DeploymentId $ExpectedImageSha256
        $target,$sibling = if ($Setting -eq 'Wallpaper') { 'DesktopImage','LockScreenImage' } else { 'LockScreenImage','DesktopImage' }
        if ($record.Route -eq 'CSP') {
            Set-OSDStageCspImage $localFile $target $sibling $record
            $record.Succeeded = ($record.Outcome -eq 'Confirmed' -and $record.ProviderStatus -eq 1)
        } else {
            Set-OSDStageRegistryImage $localFile $target $sibling $record
            $record.Succeeded = ($record.Outcome -eq 'RegistryVerified' -and $record.RegistryVerified)
        }
        if ($record.Succeeded) { $record.Step = 'Complete' }
    } catch {
        # Do not log paths, URLs, other policies or provider exception text.
        $record.ErrorCode = '0x{0:X8}' -f $_.Exception.HResult
        $record.Succeeded = $false
        if ($record.Step -eq 'Eligibility') { $record.Outcome = 'NotApplied' }
    }
    return $record
}
