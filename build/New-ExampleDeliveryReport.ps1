# Rebuild the website's fictional example with the same evidence checks and renderer as SetupComplete.
[CmdletBinding()]
param([string]$OutputDirectory = (Join-Path $PSScriptRoot '../site/examples'))

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '../Runtime/OSDStageDeliveryReport.ps1')

# Never collect the build machine's identity or read any real deployment results.
function Get-OSDStageReportDevice {
    [pscustomobject]@{
        ComputerName='EXAMPLE-PC'; Manufacturer='Example manufacturer'; Model='Example device'
        WindowsVersion='26H2'; Build='26300'; Revision=9711; CollectionStatus='Available'
    }
}

$deploymentId = '22222222-2222-4222-8222-222222222222'
$completed = '2026-11-03T10:06:23Z'
$packages = @(
    @{ Id='Microsoft365Apps'; DisplayName='Microsoft 365 Apps'; PackageType='App'; Type='OfficeDeploymentTool'; DurationSeconds=188 }
    @{ Id='7Zip'; DisplayName='7-Zip'; PackageType='App'; Type='7ZipExe'; DurationSeconds=3 }
    @{ Id='ExampleBusinessApp'; DisplayName='Example business app'; PackageType='App'; Type='RepositoryPackage'; DurationSeconds=42 }
    @{ Id='ExampleFonts'; DisplayName='Fonts'; PackageType='Font'; Type='RepositoryPackage'; DurationSeconds=2 }
    @{ Id='ExampleCertificate'; DisplayName='Certificates'; PackageType='Certificate'; Type='RepositoryPackage'; DurationSeconds=1 }
    @{ Id='FileSystem'; DisplayName='Files and directories'; PackageType='Script'; Type='FileSystemScript'; DurationSeconds=2 }
    @{ Id='WindowsUpdate'; DisplayName='Windows Update'; PackageType='Script'; Type='WindowsUpdateScript'; DurationSeconds=145
        WindowsUpdateStatus='Succeeded'; WindowsUpdateOutcome='RebootRequired' }
)
foreach ($package in $packages) {
    $package.Source = if ($package.Type -eq 'RepositoryPackage') { 'Repository' } else { 'BuiltIn' }
    $isApp = $package.PackageType -eq 'App'
    $package.Version = if ($isApp) { 'Example' } else { '1.0.0' }
    $package.Architecture = if ($isApp) { 'x64' } else { 'any' }
    $package.Status = 'Succeeded'
    $package.RebootRequired = $package.Id -eq 'WindowsUpdate'
    $package.ExitCode = if ($package.RebootRequired) { 3010 } else { 0 }
    $package.AcquisitionOutcome = 'NotApplicable'
    if ($isApp -and $package.Source -eq 'BuiltIn') {
        $package.AcquisitionOutcome = 'CacheReused'
        $package.CacheUsed = $true
        $package.PackageUpdated = $false
    }
}
$manifest = [pscustomobject]@{
    DeploymentId=$deploymentId; Packages=$packages
    Runtime=@{ModuleVersion=(& (Join-Path $PSScriptRoot 'Get-ReleaseVersion.ps1')).Version}
}
$result = [pscustomobject]@{
    DeploymentId=$deploymentId; Status='Succeeded'; Packages=$packages; ExpectedPackageCount=$packages.Count
    StartedAtUtc='2026-11-03T10:00:00Z'; CompletedAtUtc=$completed; DurationSeconds=383; RebootRequired=$true
    FinalAction=@{Action='None'; Status='NotRequested'}
}

function Write-ExampleEvidence {
    param([string]$Name, [hashtable]$Data)
    $path = Join-Path $directory "$Name-Result.json"
    $Data.DeploymentId = $deploymentId
    $Data.SchemaVersion = 2
    $Data.Status = 'Succeeded'
    $Data | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $path -Encoding UTF8
    # The runtime rejects stale evidence files outside this fictional execution window.
    [IO.File]::SetLastWriteTimeUtc($path, [datetimeoffset]::Parse($completed).UtcDateTime)
}

$directory = Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().Guid)
New-Item -ItemType Directory -Path $directory | Out-Null
try {
    Write-ExampleEvidence 'Font-ExampleFonts' @{
        Id='ExampleFonts'; FontCount=1
        Items=@(@{ FileName='ExampleSans-Regular.ttf'; RegistrationName='Example Sans (TrueType)'; Status='Installed'; Outcome='Installed' })
    }
    Write-ExampleEvidence 'Certificate-ExampleCertificate' @{
        PackageId='ExampleCertificate'; OperationCount=1
        Items=@(@{ Subject='CN=Example Test CA'; Thumbprint=('0' * 40); Store='LocalMachine\Root'; Status='Succeeded'; Outcome='Imported' })
    }
    Write-ExampleEvidence 'FileSystem' @{
        OperationCount=2
        Items=@(
            @{ Kind='Directory'; Action='Create'; Path='C:\ProgramData\Example'; Status='Succeeded'; Outcome='Created' }
            @{ Kind='File'; Action='Create'; Path='C:\ProgramData\Example\Deployment.txt'; Status='Succeeded'; Outcome='Created' }
        )
    }
    $updates = @(
        @{ Title='Example security update'; Type=1; SelectionReason='AllowedQualityClassification' }
        @{ Title='Example Defender update'; Type=1; SelectionReason='AllowedQualityClassification' }
        @{ Title='Example network driver'; Type=2; DriverClass='Networking'; SelectionReason='OptedInHardwareDriver' }
    )
    for ($i=0; $i -lt $updates.Count; $i++) {
        $updates[$i] += @{
            UpdateId=('33333333-3333-4333-8333-33333333333' + $i); Revision=1
            Selected=$true; Status='Installed'; DownloadResultCode=2; DownloadHResult=0
            InstallResultCode=2; InstallHResult=0; RebootRequired=($updates[$i].Type -eq 2)
        }
    }
    Write-ExampleEvidence 'WindowsUpdate' @{
        Phase='LastWithinSetupComplete'; Outcome='RebootRequired'; ScanOnly=$false
        StartedAtUtc='2026-11-03T10:03:58Z'; CompletedAtUtc=$completed; DurationSeconds=145
        IncludeDrivers=$true; SelectionPolicy='QualityAndDriversV5'; DriverClassMode='All'; DriverClass=@(); ExcludeDriverClass=@()
        RebootRequired=$true; RebootStateKnown=$true; InstallationBlockedByReboot=$false; RebootRequested=$false
        FurtherScanRequired=$true; ReleaseUnchanged=$true; FoundCount=3; SelectedCount=3; InstalledCount=3; Items=$updates
    }
    $report = New-OSDStageDeliveryReport -Result $result -Manifest $manifest -Directory $directory
    $failed = @($report.Checks | Where-Object Passed -eq $false)
    if ($failed.Count -or $report.Device.ComputerName -ne 'EXAMPLE-PC') {
        throw "Invalid fictional report. Failed checks: $($failed.Name -join ', ')"
    }
}
finally {
    Remove-Item -LiteralPath $directory -Recurse -Force
}

# Fix generated identifiers for repeatable output and mark the sample in both formats.
$report.ReportId = '11111111-1111-4111-8111-111111111111'
$report.GeneratedAtUtc = $completed
$report | Add-Member -NotePropertyName SampleData -NotePropertyValue $true
$report.Scope = 'Fictional example. ' + $report.Scope
$report.Module.DocumentationUrl = 'https://osdstage.com/'
$json = $report | ConvertTo-Json -Depth 16
$html = ConvertTo-OSDStageReportHtml -Report ($json | ConvertFrom-Json)
$html = $html.Replace('https://roryvossepoel.github.io/OSDStage/', $report.Module.DocumentationUrl)
$html = $html.Replace('<title>OSDStage', '<title>Fictional example &#183; OSDStage')
$html = $html.Replace('class="header-label">Delivery report', 'class="header-label">Fictional example')
New-Item -ItemType Directory -Path $OutputDirectory -Force | Out-Null
foreach ($file in @{ 'DeliveryReport.json'=$json; 'DeliveryReport.html'=$html }.GetEnumerator()) {
    $text = $file.Value.Replace("`r`n", "`n").TrimEnd() + "`n"
    [IO.File]::WriteAllText((Join-Path $OutputDirectory $file.Key), $text, [Text.UTF8Encoding]::new($false))
}
