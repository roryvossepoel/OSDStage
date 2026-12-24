#requires -Version 5.1
# Disposable offline deployment. The runner receives simulated Windows providers;
# it cannot exercise ACLs, the MDM bridge, the real registry or the desktop.
[CmdletBinding()]
param([string]$ModuleRoot)
$ErrorActionPreference = 'Stop'
# Resolve the script directory after parameter binding for Windows PowerShell 5.1.
if (!$ModuleRoot) { $ModuleRoot = Split-Path -Parent $PSScriptRoot }
$script:checks = 0
$PSDefaultParameterValues = @{}
$PSNativeCommandUseErrorActionPreference = $false
$testRoot = Join-Path ([IO.Path]::GetTempPath()) ('OSDStage images ' + [guid]::NewGuid().ToString('N'))
$offline = Join-Path $testRoot 'Offline'
$stage = Join-Path $offline 'Windows\Temp\OSDStage'
$cache = Join-Path $stage 'RepositoryCache'
$repository = Join-Path $testRoot 'Repository'
$manifestFile = Join-Path $stage 'DeviceManifest.json'
$engine = (Get-Process -Id $PID).Path
$savedData = $env:ProgramData
$savedTelemetry = $env:POWERSHELL_TELEMETRY_OPTOUT
$savedUpdate = $env:POWERSHELL_UPDATECHECK

function Assert-Integration([bool]$Condition, [string]$Problem) {
    if (!$Condition) { throw $Problem }
    $script:checks++
}
function Assert-Denied([scriptblock]$Operation,[string]$Problem) {
    try { & $Operation | Out-Null }
    catch { $script:checks++; return }
    throw $Problem
}
function Invoke-Fixture([string]$Case,[int]$ExpectedCode) {
    $location = Join-Path $testRoot $Case
    $env:ProgramData = $location
    New-Item -ItemType Directory -Path $location | Out-Null
    if ($Case -in @('Enterprise','Pro')) {
        $pre = Join-Path $stage 'Invoke-OSDStagePreInstall.ps1'
        $preOutput = & $engine -NoLogo -NoProfile -NonInteractive -File $pre -StagedPath $stage
        Assert-Integration ($LASTEXITCODE -eq 0) "$Case failed before the runner. $preOutput"
    }
    $runner = Join-Path $stage 'Invoke-OSDStageRunner.ps1'
    $output = & $engine -NoLogo -NoProfile -NonInteractive -File $runner -StagedPath $stage
    $code = $LASTEXITCODE
    $results = Join-Path $location 'OSDStage\Results'
    $latest = Get-Content -LiteralPath (Join-Path $results 'Latest.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    Assert-Integration ($code -eq $ExpectedCode) "$Case failed, code $code. $($latest.Error) $($latest.Packages.Error) $output"
    if ($Case -in @('Enterprise','Pro')) {
        Assert-Integration ($latest.PreInstall.Status -eq 'Succeeded' -and $latest.PreInstall.DeploymentId -eq $manifest.DeploymentId) 'Missing PreInstall evidence.'
    }
    $report = Get-Content -LiteralPath (Join-Path $results 'DeliveryReport.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    Assert-Integration ($report.DeploymentId -eq $manifest.DeploymentId -and $report.Packages.Count -eq 2) "$Case report identity mismatch."
    Assert-Integration (Test-Path -LiteralPath (Join-Path $results 'DeliveryReport.html')) "$Case missing HTML report."
    [pscustomobject]@{ Report=$report; Result=$latest; Results=$results; Activities=(Join-Path $location 'image.log') }
}

try {
    $env:POWERSHELL_TELEMETRY_OPTOUT='1'
    $env:POWERSHELL_UPDATECHECK='Off'
    $env:ProgramData = Join-Path $testRoot 'ProgramData'
    $module = Import-Module (Join-Path $ModuleRoot 'OSDStage.psd1') -Scope Local -Force -PassThru
    & $module {
        function script:Test-OSDStageWinPE { $true }
        function script:Get-OSDStageCachePath { $null }
    }
    New-OSDStageRepository -Path $repository | Out-Null
    $png = [Convert]::FromBase64String('iVBORw0KGgoAAAANSUhEUgAAAAMAAAADCAIAAADZSiLoAAAAF0lEQVR42mPkEpFjYGBgYGBgYoABBAsABvQAQjzXjRMAAAAASUVORK5CYII=')
    foreach ($kind in 'Wallpaper','LockScreen') {
        $id = 'Sample' + $kind
        $source = Join-Path $testRoot $kind
        New-Item -ItemType Directory -Path $source | Out-Null
        [IO.File]::WriteAllBytes((Join-Path $source "$kind.png"),$png)
        $package = New-OSDStagePackage -Id $id -PackageType $kind -Version 1.0.0 -SourcePath $source -OutputPath (Join-Path $testRoot "$kind output")
        Add-OSDStagePackage -Id $id -PackageType $kind -PackagePath $package.PackagePath -RepositoryPath $repository -Version 1.0.0 -DisplayName $kind -Architecture any | Out-Null
        $destination = New-Item -ItemType Directory -Path (Join-Path $cache "Packages\$id") -Force
        Copy-Item -LiteralPath $package.PackagePath -Destination (Join-Path $destination.FullName 'Package.zip')
    }
    $validated = @(Test-OSDStageRepository -RepositoryPath $repository)
    Assert-Integration ($validated.Count -eq 2 -and $validated.Valid -notcontains $false) 'Repository did not validate.'
    $catalog = & $module { param($Path) Get-OSDStageCatalogPackages -CatalogPath $Path } (Join-Path $repository 'catalog.json')
    # A cached catalog never grants consent.
    $catalog.Packages[0] | Add-Member -NotePropertyName AllowRegistryFallback -NotePropertyValue $true
    $catalog.Packages[0] | Add-Member -NotePropertyName ImagePolicy -NotePropertyValue @{AllowRegistryFallback=$true}
    $catalog | ConvertTo-Json -Depth 20 | Set-Content -LiteralPath (Join-Path $cache 'CacheCatalog.json') -Encoding UTF8
    Set-OSDStageConfiguration -EnableBuiltIns:$false -EnableRepository:$true -CleanupMode Never -PreventSleep:$false -FinalAction None `
        -LogPath '%ProgramData%\OSDStage\Logs\Runtime.log' -ResultPath '%ProgramData%\OSDStage\Results\Latest.json'
    $opts = @{WindowsPath=$offline; SkipCacheRefresh=$true; Confirm=$false}
    Add-OSDStageWallpaper -PackageId SampleWallpaper @opts -WhatIf | Out-Null
    $PSDefaultParameterValues['Add-OSDStage*:AllowRegistryFallback'] = $true
    try {
        Assert-Denied { Add-OSDStageWallpaper -PackageId SampleWallpaper @opts -AllowRegistryFallback -WhatIf } 'Implicit consent accepted.'
    } finally { $PSDefaultParameterValues.Clear() }
    Assert-Denied { Add-OSDStage -Name SampleWallpaper @opts } 'Generic staging accepted an image.'
    Assert-Denied { Add-OSDStageWallpaper -PackageId SampleLockScreen @opts } 'Wrong image kind accepted.'
    Assert-Integration (!(Test-Path -LiteralPath $manifestFile)) 'Denied or WhatIf staging committed a manifest.'
    Add-OSDStageWallpaper -PackageId SampleWallpaper @opts | Out-Null
    Assert-Denied { Add-OSDStageWallpaper -PackageId SampleWallpaper @opts -AllowRegistryFallback } 'Duplicate changed consent.'
    Add-OSDStageLockScreen -PackageId SampleLockScreen @opts -AllowRegistryFallback | Out-Null
    $ready = Test-OSDStageDeployment -WindowsPath $offline -RequireOfflineReady -ThrowOnFailure
    Assert-Integration ($ready.Valid -and $ready.OfflineReady -and !$ready.NetworkRequired -and $ready.PackageCount -eq 2) 'Not offline ready.'
    $original = Get-Content -LiteralPath $manifestFile -Raw -Encoding UTF8
    $manifest = $original | ConvertFrom-Json
    Assert-Integration ($manifest.Packages[0].ImagePolicy.AllowRegistryFallback -eq $false -and !$manifest.Packages[0].AllowRegistryFallback) 'Catalog granted consent.'
    Assert-Integration ($manifest.Packages[1].ImagePolicy.AllowRegistryFallback -eq $true) 'Explicit consent missing.'
    Assert-Integration ($manifest.Runtime.FinalAction -eq 'None' -and !$manifest.Runtime.PreventSleep -and $manifest.Runtime.CleanupMode -eq 'Never') 'Unexpected runtime side effects.'

    # Only the temporary copy receives these provider doubles. Keep the actual
    # edition decision, runner queue, hash checks, policy and reports in use.
    $provider = Join-Path $stage 'OSDStagePersonalization.ps1'
    Add-Content -LiteralPath $provider -Encoding UTF8 -Value @'

function Get-OSDStagePersonalizationEdition {
    Add-Content -LiteralPath (Join-Path $env:ProgramData 'image.log') -Value 'Eligibility'
    if ((Split-Path $env:ProgramData -Leaf) -eq 'Pro') { 'Professional' } else { 'Enterprise' }
}
function Get-CimInstance {
    param($Namespace,$ClassName,$OperationTimeoutSec,$ErrorAction)
    if ($ClassName -notin @('MDM_SharedPC','MDM_CloudDesktop')) { throw 'No machine inventory in fixtures.' }
}
function Save-OSDStagePersonalizationImage {
    param($ImagePath,$Setting,$DeploymentId,$Hash)
    if ((Get-FileHash -LiteralPath $ImagePath -Algorithm SHA256).Hash -ne $Hash -or
        (Split-Path -Leaf $ImagePath) -ne "$Setting.png") { throw 'Wrong extracted image' }
    $ImagePath
}
function Set-OSDStageCspImage {
    param($ImagePath,$Target,$Sibling,$Record)
    if ((Split-Path $env:ProgramData -Leaf) -eq 'Timeout' -and $Target -eq 'LockScreenImage') {
        $Record.Outcome='Timeout'; $Record.ProviderStatus=7
    } else {
        $Record.Outcome='Confirmed'; $Record.ProviderStatus=1
    }
}
function Set-OSDStageRegistryImage {
    param($ImagePath,$Target,$Sibling,$Record)
    if ($Target -ne 'LockScreenImage' -or $Sibling -ne 'DesktopImage') { throw 'Wrong registry target.' }
    $Record.Outcome='RegistryVerified'; $Record.RegistryVerified=$true
}
'@

    $pro = Invoke-Fixture 'Pro' 1
    Assert-Integration ($pro.Result.FailedPackageCount -eq 1 -and $pro.Result.SuccessfulPackageCount -eq 1) "Sibling did not proceed. $($pro.Result.Packages.Error)"
    Assert-Integration ($pro.Result.Packages[0].FailureType -eq 'PersonalizationFailed' -and $pro.Result.Packages[1].Status -eq 'Succeeded') 'Unexpected image outcome.'
    $proDetails = $pro.Report.Packages.Details
    Assert-Integration (($proDetails.Evidence -join ',') -eq 'Matched,Matched') 'Missing Pro evidence.'
    Assert-Integration ($proDetails[0].Items[0].Route -eq 'Unavailable' -and !$proDetails[0].Items[0].AllowRegistryFallback) 'Unexpected consent on Pro.'
    Assert-Integration ($proDetails[1].Items[0].Route -eq 'Registry' -and $proDetails[1].Items[0].RegistryVerified) 'Registry detail missing.'
    $enterprise = Invoke-Fixture 'Enterprise' 0
    Assert-Integration ($enterprise.Result.SuccessfulPackageCount -eq 2 -and ($enterprise.Report.Packages.Details.Items.Route -join ',') -eq 'CSP,CSP') 'Supported edition routing failed.'
    # Re-read with the original file timestamp, to isolate identity checks.
    . (Join-Path $stage 'OSDStageDeliveryReport.ps1')
    $detailFile = Join-Path $enterprise.Results 'LockScreen-SampleLockScreen-Result.json'
    $stamp = [IO.File]::GetLastWriteTimeUtc($detailFile)
    $evidence = Get-Content -LiteralPath $detailFile -Raw -Encoding UTF8 | ConvertFrom-Json
    $identityArgs = @{
        Package=$enterprise.Result.Packages[1]; Definition=$manifest.Packages[1]
        Result=$enterprise.Result; Directory=$enterprise.Results
    }
    Assert-Integration ((Get-OSDStageReportComponent @identityArgs).Evidence -eq 'Matched') 'Cannot re-read matching evidence.'
    $evidence.Items[0].AllowRegistryFallback = $false
    $evidence | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath $detailFile -Encoding UTF8
    [IO.File]::SetLastWriteTimeUtc($detailFile,$stamp)
    Assert-Integration ((Get-OSDStageReportComponent @identityArgs).Evidence -eq 'Unavailable') 'Mismatched consent accepted in report.'
    $timeout = Invoke-Fixture 'Timeout' 1
    $failed = $timeout.Report.Packages[1].Details.Items[0]
    Assert-Integration ($failed.Route -eq 'CSP' -and $failed.ProviderStatus -eq 7 -and !$failed.RegistryVerified -and $failed.Status -eq 'Failed') 'Provider error changed route.'

    $manifest.Packages[1].ImagePolicy.AllowRegistryFallback = 'false'
    $manifest | ConvertTo-Json -Depth 20 | Set-Content -LiteralPath $manifestFile -Encoding UTF8
    Assert-Integration (!(Test-OSDStageDeployment -WindowsPath $offline -RequireOfflineReady).Valid) 'String consent passed validation.'
    $badPolicy = Invoke-Fixture 'Policy' 1
    Assert-Integration ($badPolicy.Result.FailureType -eq 'ManifestInvalid' -and !(Test-Path -LiteralPath $badPolicy.Activities)) 'Malformed policy reached providers.'
    $original | Set-Content -LiteralPath $manifestFile -Encoding UTF8
    Add-Content -LiteralPath (Join-Path $stage 'Packages\SampleLockScreen\Package.zip') -Value 'changed'
    Assert-Integration (!(Test-OSDStageDeployment -WindowsPath $offline -RequireOfflineReady).Valid) 'Modified package passed validation.'
    $badPayload = Invoke-Fixture 'Payload' 1
    Assert-Integration ($badPayload.Result.FailureType -eq 'HashMismatch' -and !(Test-Path -LiteralPath $badPayload.Activities)) 'Modified payload reached providers.'
    Write-Output "$script:checks integration checks passed. Simulated Windows providers only."
} finally {
    $env:ProgramData = $savedData
    $env:POWERSHELL_TELEMETRY_OPTOUT = $savedTelemetry
    $env:POWERSHELL_UPDATECHECK = $savedUpdate
    if ($module) { Remove-Module -ModuleInfo $module -Force }
    if (Test-Path -LiteralPath $testRoot) { Remove-Item -LiteralPath $testRoot -Recurse -Force }
}
