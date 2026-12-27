@{
    RootModule        = 'OSDStage.psm1'
    ModuleVersion     = '1.1.0'
    GUID              = 'e06a7e0b-f50e-4cd9-821c-97723b3f1730'
    Author            = 'Rory Vossepoel'
    Copyright         = '(c) 2026 Rory Vossepoel. Licensed under the MIT License.'
    Description       = 'Stage applications, Windows updates and device configuration in WinPE for execution during SetupComplete before OOBE. Supports OSDCloud integration, repository packages, optional USB caching and deployment reports.'
    PowerShellVersion = '5.1'
    FormatsToProcess  = @('OSDStage.format.ps1xml')
    FunctionsToExport = @(
        'Set-OSDStageConfiguration',
        'Get-OSDStageConfiguration',
        'Get-OSDStageCatalog',
        'Get-OSDStage',
        'Get-OSDStageCache',
        'Get-OSDStageCacheHealth',
        'Get-OSDStageDeploymentResult',
        'Test-OSDStageCache',
        'Test-OSDStageDeployment',
    'Test-OSDStageRepositoryAvailability',
        'Remove-OSDStageStaging',
        'Sync-OSDStageRepository',
        'Sync-OSDStageCMTraceOpen',
        'Sync-OSDStageMicrosoftCompanyPortal',
        'Sync-OSDStageMicrosoft365Apps',
        'Sync-OSDStageMicrosoftTeams',
        'Sync-OSDStageAdobeAcrobatUnified',
        'Sync-OSDStageGoogleChromeEnterprise',
        'Sync-OSDStageCiscoWebex',
        'Sync-OSDStageZoomWorkplace',
        'Sync-OSDStage7Zip',
        'Sync-OSDStageVisualStudioCode',
        'Sync-OSDStageVisualCRedist',
        'Sync-OSDStageDotNetRuntime',
        'Sync-OSDStageMozillaFirefoxEnterprise',
        'Clear-OSDStageCache',
        'Add-OSDStage',
        'Add-OSDStageFont',
        'Add-OSDStageDriver',
        'Add-OSDStageRegistryKey',
    'Add-OSDStageRegistryValue',
    'Add-OSDStageWindowsFeature',
    'Add-OSDStageWindowsCapability',
    'Add-OSDStageWindowsUpdate',
    'Add-OSDStageDefaultAssociation',
    'Add-OSDStageEnvironmentVariable',
    'Add-OSDStageDirectory',
    'Add-OSDStageFile',
    'Add-OSDStageService',
    'Add-OSDStageStartPins',
    'Add-OSDStageTaskbarPins',
    'Add-OSDStageWallpaper',
    'Add-OSDStageLockScreen',
    'Add-OSDStageWiFiProfile',
    'Add-OSDStageCertificate',
    'Add-OSDStageWindowsInboxCleanup',
        'Add-OSDStageCMTraceOpen',
        'Add-OSDStageMicrosoftCompanyPortal',
        'Add-OSDStageMicrosoft365Apps',
        'Add-OSDStageMicrosoftTeams',
        'Add-OSDStageAdobeAcrobatUnified',
        'Add-OSDStageGoogleChromeEnterprise',
        'Add-OSDStageCiscoWebex',
        'Add-OSDStageZoomWorkplace',
        'Add-OSDStage7Zip',
        'Add-OSDStageVisualStudioCode',
        'Add-OSDStageVisualCRedist',
        'Add-OSDStageDotNetRuntime',
        'Add-OSDStageMozillaFirefoxEnterprise',
        'New-OSDStageRepository',
        'New-OSDStagePackage',
        'Add-OSDStagePackage',
        'Test-OSDStagePackage',
        'Test-OSDStageRepository'
    )
    CmdletsToExport   = @()
    VariablesToExport = @()
    AliasesToExport   = @()
    PrivateData = @{
        PSData = @{
            Tags = @('PowerShell','OSDCloud','OSDCloudV2','WinPE','WindowsDeployment','AppDeployment','ScriptDeployment','OOBE','Autopilot','SetupComplete','OfflineCache','AppCache','AppPackaging','Repository','Windows11','Deployment','Automation','Configuration','Reporting')
            ProjectUri = 'https://github.com/roryvossepoel/OSDStage'
            LicenseUri = 'https://github.com/roryvossepoel/OSDStage/blob/main/LICENSE'
            IconUri = 'https://raw.githubusercontent.com/roryvossepoel/OSDStage/main/site/apple-touch-icon.png'
            ReleaseNotes = @'
OSDStage 1.1.0
- Windows Update on Windows 11 24H2 and later, with optional driver class exclusions.
- Separate wallpaper and lock screen staging.
- Configurable Start pin recurrence and initial taskbar pins.
- Additional app architectures, progress reports, protected log and result locations, and manual recovery before first sign-in.

Full changelog: https://github.com/roryvossepoel/OSDStage/blob/main/CHANGELOG.md#110
'@
            RequireLicenseAcceptance = $false
        }
    }
}
