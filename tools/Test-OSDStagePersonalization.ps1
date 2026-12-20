#requires -Version 5.1
# Run as a regular user with powershell.exe -NoProfile -File .\tools\Test-OSDStagePersonalization.ps1.
# In-memory bridge, registry, edition and image storage. No device configuration or elevation.
[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
. (Join-Path (Split-Path $PSScriptRoot -Parent) 'Runtime/OSDStagePersonalization.ps1')

$script:checks = 0
function Assert-Case([bool]$Condition,[string]$Description) {
    if (!$Condition) { throw "Personalization regression: $Description" }
    $script:checks++
}
function New-TestKey {
    $key = [pscustomobject]@{ Values=@{} }
    $key | Add-Member ScriptMethod GetValueNames { @($this.Values.Keys) }
    $key | Add-Member ScriptMethod GetValue { $this.Values[$args[0]] }
    $key | Add-Member ScriptMethod GetValueKind {
        if ($this.Values[$args[0]] -is [int]) { return [Microsoft.Win32.RegistryValueKind]::DWord }
        return [Microsoft.Win32.RegistryValueKind]::String
    }
    $key | Add-Member ScriptMethod SetValue {
        param($Name,$Value,$Kind)
        if ($Kind -ne [Microsoft.Win32.RegistryValueKind]::String) { throw 'Unexpected write type.' }
        $script:writes += $Name
        if ($script:registryError -and $Name -like '*Url') { throw 'Simulated write error.' }
        $this.Values[$Name] = $Value
        if ($script:concurrentChange) { $this.Values['LockScreenImageUrl'] = 'another-policy' }
    }
    $key | Add-Member ScriptMethod DeleteValue { $this.Values.Remove($args[0]) }
    $key | Add-Member ScriptMethod Dispose {}
    return $key
}
function Reset-TestDevice([string]$Edition='Professional') {
    $script:edition = $Edition
    $script:shared = [pscustomobject]@{
        ParentID='./Vendor/MSFT'; InstanceID='SharedPC'; EnableSharedPCMode=$null; SetEduPolicies=$null
    }
    $script:cloud = [pscustomobject]@{
        ParentID='./Vendor/MSFT'; InstanceID='CloudDesktop'; BootToCloudPCEnhanced=0
    }
    $script:signals = [pscustomobject]@{ Shared=$false; Education=$false }
    $script:instance = $null
    $script:cloudFailure = $null
    $script:providerStatus = 1
    $script:wrongUrl = $false
    $script:providerError = $false
    $script:registryError = $false
    $script:concurrentChange = $false
    $script:copies = @()
    $script:writes = @()
    $script:changes = @()
    $script:reg = New-TestKey
    $script:machine = [pscustomobject]@{ Keys=@{'SOFTWARE\Microsoft\Windows\CurrentVersion\PersonalizationCSP'=$script:reg} }
    $script:machine | Add-Member ScriptMethod OpenSubKey { $this.Keys[$args[0]] }
    $script:machine | Add-Member ScriptMethod Dispose {}
}
function Open-OSDStagePersonalizationRegistry { $script:machine }
function Get-OSDStagePersonalizationEdition { $script:edition }
function Get-OSDStageSharedEnvironment { $script:signals }
function Save-OSDStagePersonalizationImage {
    param($ImagePath,$Setting,$DeploymentId,$ExpectedImageSha256)
    if ($ExpectedImageSha256 -ne ('b' * 64)) { throw 'Image digest did not reach secure copy.' }
    $script:copies += $Setting
    if ([IO.Path]::DirectorySeparatorChar -eq '/') { return "/tmp/Test image/$Setting.png" }
    return "C:\Test image\$Setting.png"
}
function Get-CimInstance {
    param($ClassName,$Namespace,$OperationTimeoutSec,$ErrorAction)
    switch ($ClassName) {
        MDM_SharedPC { $script:shared }
        MDM_CloudDesktop {
            if ($script:cloudFailure) { throw $script:cloudFailure }
            $script:cloud
        }
        MDM_Personalization { if ($script:instance) { $script:instance } }
        default { throw 'Unexpected CIM request.' }
    }
}
function Get-CimClass {
    param($ClassName,$Namespace,$OperationTimeoutSec,$ErrorAction)
    [pscustomobject]@{CimClassProperties=@(
        foreach ($name in @('ParentID','InstanceID','DesktopImageUrl','DesktopImageStatus','LockScreenImageUrl','LockScreenImageStatus')) {
            [pscustomobject]@{Name=$name}
        }
    )}
}
function New-CimInstance {
    param($ClassName,$Namespace,$Property,$OperationTimeoutSec,$ErrorAction)
    $script:instance = [pscustomobject]@{
        ParentID=$Property.ParentID; InstanceID=$Property.InstanceID
        DesktopImageUrl=''; DesktopImageStatus=$null; LockScreenImageUrl=''; LockScreenImageStatus=$null
    }
    Set-CimInstance -InputObject $script:instance -Property $Property
}
function Set-CimInstance {
    param($InputObject,$Property,$OperationTimeoutSec,$ErrorAction)
    if ($script:providerError) { throw 'Private provider error with https://private.invalid/image' }
    $targets = @($Property.Keys | Where-Object { $_ -notin @('ParentID','InstanceID') })
    if ($targets.Count -ne 1 -or $targets[0] -notin @('DesktopImageUrl','LockScreenImageUrl')) {
        throw 'Only one selected URL may be changed.'
    }
    $key = $targets[0]
    $status = $key -replace 'Url$','Status'
    $script:changes += $key
    $InputObject.$key = if ($script:wrongUrl) { 'file:///other.jpg' } else { $Property[$key] }
    $InputObject.$status = $script:providerStatus
    if ($script:concurrentChange) { $InputObject.LockScreenImageUrl = 'unexpected' }
}
function Start-Sleep { param($Seconds) }

function Invoke-TestImage([string]$Setting='Wallpaper',$Allow=$false) {
    $params = @{
        Setting=$Setting; ImagePath="fixture.$Setting.png"; PackageId="Example.$Setting"
        DeploymentId='c1ec5200-347d-4075-b63a-7b00bba56777'
        AllowRegistryFallback=$Allow; ExpectedImageSha256=('b' * 64)
    }
    $result = @(Invoke-OSDStagePersonalization @params)
    Assert-Case ($result.Count -eq 1 -and $result[0].Succeeded -is [bool]) 'exactly one typed result'
    return $result[0]
}
function Assert-NoImageAction([string]$Case) {
    $result = Invoke-TestImage -Allow $true
    Assert-Case (!$result.Succeeded -and $result.Route -eq 'EligibilityUnknown' -and !$script:copies.Count -and
        !$script:changes.Count -and !$script:writes.Count) $Case
}

foreach ($editionName in @('Enterprise','EnterpriseN','EnterpriseS','Education','EducationN','IoTEnterprise')) {
    Reset-TestDevice $editionName
    $result = Invoke-TestImage Wallpaper $true
    Assert-Case ($result.Route -eq 'CSP' -and $result.Outcome -eq 'Confirmed' -and $result.Succeeded -and
        $result.ProviderStatus -eq 1 -and !$result.RegistryVerified) "CSP precedence for $editionName"
    $first = $script:instance.DesktopImageUrl
    $result = Invoke-TestImage LockScreen
    Assert-Case ($result.Succeeded -and $script:instance.DesktopImageUrl -ceq $first -and
        ($script:changes -join ',') -ceq 'DesktopImageUrl,LockScreenImageUrl' -and !$script:writes.Count) 'CSP sibling preserved'
    $result = Invoke-TestImage Wallpaper $true
    Assert-Case (!$result.Succeeded -and $result.Outcome -eq 'Conflict' -and $script:changes.Count -eq 2) 'CSP refuses prior URL'
}
foreach ($editionName in @('Professional','ProfessionalEducation','ProfessionalWorkstation','Core')) {
    Reset-TestDevice $editionName
    $result = Invoke-TestImage
    Assert-Case ($result.Route -eq 'Unavailable' -and !$result.Succeeded -and !$script:copies.Count) "no implicit fallback on $editionName"
    $result = Invoke-TestImage LockScreen $true
    Assert-Case ($result.Succeeded -and $result.RegistryVerified -and $null -eq $result.ProviderStatus -and
        ($script:writes -join ',') -ceq 'LockScreenImagePath,LockScreenImageUrl') "selected fallback on $editionName"
    $result = Invoke-TestImage
    Assert-Case (!$result.Succeeded -and $script:writes.Count -eq 2) 'sibling never inherits authorization'
}
Reset-TestDevice
$script:cloudFailure = '0x80041010'
$result = Invoke-TestImage Wallpaper $true
Assert-Case ($result.Succeeded -and $result.RouteReason -eq 'ProNoEducationOrBootIndicators' -and
    $result.Outcome -eq 'RegistryVerified') 'Pro with null SharedPC properties and missing CloudDesktop class'
$wallpaper = $script:reg.Values.DesktopImageUrl
$result = Invoke-TestImage LockScreen $true
Assert-Case ($result.Succeeded -and $script:reg.Values.DesktopImageUrl -ceq $wallpaper -and
    $script:reg.Values.LockScreenImageUrl -cne $wallpaper -and $script:writes.Count -eq 4 -and
    !($script:writes -like '*Status') -and !$script:changes.Count) 'separate registry images without synthesized status'
$result = Invoke-TestImage Wallpaper $true
Assert-Case (!$result.Succeeded -and $result.Outcome -eq 'Conflict' -and $script:writes.Count -eq 4) 'existing registry values protected'
Reset-TestDevice
$script:shared.SetEduPolicies = $true
$script:cloudFailure = 'access denied'
$result = Invoke-TestImage
Assert-Case ($result.Succeeded -and $result.RouteReason -eq 'SetEduPolicies') 'SetEduPolicies alone is sufficient'
Reset-TestDevice
$script:cloud.BootToCloudPCEnhanced = 1
Assert-NoImageAction 'Boot to Cloud without a confirmed shared configuration'
$script:shared.EnableSharedPCMode = $true
$result = Invoke-TestImage
Assert-Case ($result.Succeeded -and $result.RouteReason -eq 'SharedBootToCloud') 'Shared PC and Boot to Cloud enabled'
Reset-TestDevice
$script:cloudFailure = '0x80041010'
$script:signals.Education = $true
Assert-NoImageAction 'ambiguous education configuration'
$script:signals.Education = $false
$script:signals.Shared = $true
Assert-NoImageAction 'ambiguous shared configuration'
$script:signals.Shared = $false
$nodes = New-TestKey
$nodes.Values['18'] = 1
$script:machine.Keys['SOFTWARE\Microsoft\Windows\CurrentVersion\SharedPC\NodeValues'] = $nodes
Assert-NoImageAction 'cloud indicator'
$nodes.Values['18'] = '0'
Assert-NoImageAction 'unexpected indicator type'
$script:cloudFailure = 'Access denied'
Assert-NoImageAction 'CIM error'
Reset-TestDevice
$script:shared.SetEduPolicies = 'false'
Assert-NoImageAction 'invalid education type'
Reset-TestDevice
$script:cloud.BootToCloudPCEnhanced = 3
Assert-NoImageAction 'unknown cloud mode'
Reset-TestDevice 'UnknownEdition'
Assert-NoImageAction 'unknown edition'
Reset-TestDevice
$rejected = $false
try { $null = Invoke-TestImage -Allow 'false' } catch { $rejected = $true }
Assert-Case ($rejected -and !$script:writes.Count) 'string consent rejected'
$rejected = $false
try { $null = Invoke-TestImage -Allow 1 } catch { $rejected = $true }
Assert-Case ($rejected -and !$script:writes.Count) 'numeric consent rejected'

foreach ($status in @(3,4,5,6,7,2)) {
    Reset-TestDevice 'Enterprise'
    $script:providerStatus = $status
    $result = Invoke-TestImage Wallpaper $true
    Assert-Case (!$result.Succeeded -and $result.ProviderStatus -eq $status -and !$script:writes.Count -and
        $result.Route -eq 'CSP') "no fallback on CSP status $status"
}
Reset-TestDevice 'Education'
$script:wrongUrl = $true
$result = Invoke-TestImage LockScreen $true
Assert-Case (!$result.Succeeded -and $result.Outcome -eq 'Unconfirmed' -and !$script:writes.Count) 'status 1 with a different URI'
Reset-TestDevice 'Enterprise'
$script:reg.Values.DesktopImagePath = 'previous'
$result = Invoke-TestImage Wallpaper $true
Assert-Case (!$result.Succeeded -and $result.Outcome -eq 'Conflict' -and !$script:writes.Count -and
    !$script:changes.Count) 'registry-only image protected even when the bridge is empty'
Reset-TestDevice 'Enterprise'
$script:providerError = $true
$result = Invoke-TestImage Wallpaper $true
Assert-Case (!$result.Succeeded -and !$script:writes.Count -and ($result | ConvertTo-Json) -notmatch 'private.invalid') 'CSP exception sanitized'
Reset-TestDevice 'Enterprise'
$script:concurrentChange = $true
$result = Invoke-TestImage Wallpaper $true
Assert-Case (!$result.Succeeded -and $result.Outcome -eq 'OtherUrlChanged' -and !$script:writes.Count) 'sibling CSP drift'
Reset-TestDevice
$script:registryError = $true
$result = Invoke-TestImage Wallpaper $true
Assert-Case (!$result.Succeeded -and $script:reg.Values.Count -eq 0) 'registry rollback on second write error'
Reset-TestDevice
$script:concurrentChange = $true
$result = Invoke-TestImage Wallpaper $true
Assert-Case (!$result.Succeeded -and $script:reg.Values.Count -eq 1 -and
    $script:reg.Values.LockScreenImageUrl -eq 'another-policy') 'preserve concurrent changes during rollback'
Reset-TestDevice
$script:reg.Values.DesktopImageStatus = 2
$result = Invoke-TestImage Wallpaper $true
Assert-Case ($result.Outcome -eq 'Conflict' -and !$script:writes.Count) 'active image copy'
foreach ($editionName in @('Professional','Enterprise')) {
    Reset-TestDevice $editionName
    $policy = New-TestKey
    $policy.Values.LockScreenImage = 'another-policy'
    $script:machine.Keys['SOFTWARE\Policies\Microsoft\Windows\Personalization'] = $policy
    $result = Invoke-TestImage LockScreen $true
    Assert-Case (!$result.Succeeded -and $result.Outcome -eq 'Conflict' -and !$script:writes.Count -and
        !$script:changes.Count) "prior policy on $editionName"
}
"PASS: $script:checks personalization assertions (mock providers only)."
