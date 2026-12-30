# OSDStage command reference

[Documentation](README.md) · [Getting started](getting-started.md) · [Examples](../Examples/README.md) · [Release availability](release-status.md)

Find a command by task. In WinPE, stage components **after applying Windows and before its first boot**. On the first boot, Windows runs the staged scripts through SetupComplete. The target needs no installed copy of the module.

[Session](#session-and-discovery) · [Apps](#stage-built-in-apps) · [Settings](#stage-device-settings) · [Repository packages](#stage-repository-packages) · [Validation and results](#validation-and-results) · [App cache](#prepare-an-app-cache) · [Cache management](#inspect-and-manage-the-cache) · [Authoring](#build-a-repository)

## Check the loaded module

This reference covers the 64 commands in **OSDStage 1.1.1**. When upgrading from 1.0.0, check that the loaded module supports the options used in the script.

- **Settings** — `-ApplyOnce` for Start and `-ExcludeDriverClass` for Windows Update.
- **Images** — [Wallpaper and lock screen](personalization.md) with separate package IDs and opt-in registry fallback.
- **Output folders** — `-LogDirectory` and `-ResultDirectory` in the session configuration.
- **Apps and cache** — .NET channel `11.0`, ARM64 for Chrome, Visual C++ and .NET, and x86 for Zoom.

After importing OSDStage, use the local command metadata to see the syntax for **each parameter set**. Packaged help includes examples, defaults and parameter descriptions.

```powershell
Get-Module OSDStage | Select-Object Name, Version, Path
(Get-Module OSDStage).PrivateData.PSData.Prerelease
Get-Command Add-OSDStageStartPins -Syntax
Get-Help Add-OSDStageStartPins -Parameter JsonPath
Get-Help Add-OSDStageStartPins -Examples
Get-Help Add-OSDStageWindowsUpdate -Full
```

**Bold** parameters are mandatory in the PowerShell signature. Where several sets appear, choose one line. Individual settings can have additional requirements. The tables omit standard PowerShell parameters. Commands starting with `Add-`, `New-`, `Sync-`, `Clear-` or `Remove-` also accept `-WhatIf` and `-Confirm`.

## Session and discovery

**Full Windows or WinPE.** Configure the current session before staging. Choose a directory or a full file path for each output. The directory options append `Runtime.log` and `Latest.json` respectively. See [runtime settings](runtime.md).

| Command | Task | Parameters |
| --- | --- | --- |
| `Get-OSDStageConfiguration` | Read effective settings | None |
| `Set-OSDStageConfiguration` | Set sources, cache, runtime and output | `-CatalogUri` `-EnableBuiltIns` `-EnableRepository` `-CleanupMode` `-FinalAction` `-PreventSleep` `-CacheVolumeLabel` `-LogPath` `-ResultPath` `-PassThru` `-LogDirectory` `-ResultDirectory` `-RepositoryArchitectureMismatchAction` |
| `Get-OSDStageCatalog` | Check catalog availability | None |
| `Get-OSDStage` | Find built-ins and repository entries | `-Name` `-Offline` |

## Stage built-in apps

**WinPE on the target PC.** Use `-WindowsPath` with the intended drive root, such as `D:\`, when several Windows installations are present. The architecture column lists package choices. For .NET, select `Runtime` or `Desktop` with `-RuntimeType`. See [app options](built-in-apps.md) and [cache preparation](#prepare-an-app-cache).

| WinPE command | Architectures | Parameters |
| --- | --- | --- |
| `Add-OSDStageMicrosoft365Apps` | x64, x86 | `-Channel` `-Architecture` `-ProductId` `-Language` `-AcceptEula` `-SharedComputerLicensing` `-DeviceBasedLicensing` `-UpdatesEnabled` `-IncludeVisio` `-IncludeProject` `-ExcludeApp` `-ConfigurationXml` `-OfficeDeploymentToolUri` `-WindowsPath` |
| `Add-OSDStageMicrosoftTeams` | x64, x86, arm64 | `-Architecture` `-InstallMeetingAddin` `-MicrosoftTeamsBootstrapperUri` `-WindowsPath` |
| `Add-OSDStageMicrosoftCompanyPortal` | x64, arm64 | `-Architecture` `-WindowsPath` |
| `Add-OSDStageAdobeAcrobatUnified` | x64, x86 | `-Architecture` `-PackageUri` `-InstallTimeoutMinutes` `-WindowsPath` |
| `Add-OSDStageGoogleChromeEnterprise` | x64, x86, arm64 | `-Architecture` `-PackageUri` `-InstallTimeoutMinutes` `-WindowsPath` |
| `Add-OSDStageMozillaFirefoxEnterprise` | x64, x86 | `-Channel` `-Architecture` `-Language` `-PackageUri` `-InstallTimeoutMinutes` `-WindowsPath` |
| `Add-OSDStageCiscoWebex` | x64, arm64 | `-Architecture` `-AutoStartWithWindows` `-AcceptEula` `-PreventPreLoginUpdates` `-EnableOutlookIntegration` `-DefaultTheme` `-EmailHint` `-AdditionalMsiProperties` `-PackageUri` `-InstallTimeoutMinutes` `-WindowsPath` |
| `Add-OSDStageZoomWorkplace` | x64, x86, arm64 | `-Architecture` `-NoDesktopShortcut` `-SsoHost` `-ZConfig` `-ZRecommend` `-PackageUri` `-InstallTimeoutMinutes` `-WindowsPath` |
| `Add-OSDStage7Zip` | x64, x86, arm64 | `-Architecture` `-InstallTimeoutMinutes` `-WindowsPath` |
| `Add-OSDStageVisualStudioCode` | x64, arm64 | `-Architecture` `-InstallTimeoutMinutes` `-WindowsPath` |
| `Add-OSDStageCMTraceOpen` | x64, arm64 | `-Architecture` `-DisableUpdateChecks` `-InstallTimeoutMinutes` `-WindowsPath` |
| `Add-OSDStageVisualCRedist` | x64, x86, arm64 | **`-Architecture`** `-InstallTimeoutMinutes` `-WindowsPath` |
| `Add-OSDStageDotNetRuntime` | x64, x86, arm64 | **`-Architecture`** `-Channel` `-RuntimeType` `-InstallTimeoutMinutes` `-WindowsPath` |

## Stage device settings

**WinPE on the target PC.** [Start and taskbar pins](desktop-settings.md) use separate settings. Start applies once by default. Set `-ApplyOnce:$false` to apply the list at every sign-in. Taskbar pins use `Initial` only. Users can remove them.

For [Windows Update](windows-update.md), drivers are off by default. With `-IncludeDrivers`, use either `-DriverClass` to select classes or `-ExcludeDriverClass` to exclude them. Windows Update runs last and needs network access.

| Command | Task | Parameters |
| --- | --- | --- |
| `Add-OSDStageStartPins` | Set Start pins | *Pins* **`-Pins`** `-ApplyOnce` `-WindowsPath`<br>*Json* **`-JsonPath`** `-ApplyOnce` `-WindowsPath` |
| `Add-OSDStageTaskbarPins` | Set taskbar pins | **`-Pins`** `-WindowsPath` `-Mode` |
| `Add-OSDStageDefaultAssociation` | Set [file or protocol defaults](default-associations.md) | *Parameters* **`-Identifier`** **`-ProgId`** **`-AppName`** `-WindowsPath`<br>*Xml* **`-XmlPath`** `-WindowsPath` |
| `Add-OSDStageWiFiProfile` | Import a [Wi-Fi profile](wifi-staging.md) | *File* **`-Path`** `-WindowsPath`<br>*Settings* **`-SSID`** **`-Security`** `-Password` `-ProfileName` `-ConnectionMode` `-Hidden` `-WindowsPath` |
| `Add-OSDStageRegistryKey` | Create a [registry key](registry-staging.md) | **`-Path`** `-Registry32` `-Registry64` `-WindowsPath` |
| `Add-OSDStageRegistryValue` | Write a registry value | **`-Path`** **`-Name`** **`-Type`** **`-Value`** `-Registry32` `-Registry64` `-WindowsPath` |
| `Add-OSDStageEnvironmentVariable` | Edit a [machine variable or PATH](environment-variables.md) | *Set* **`-Name`** **`-Value`** `-ExpandString` `-WindowsPath`<br>*Remove* **`-Name`** **`-Remove`** `-WindowsPath`<br>*Path* **`-AppendPath`** `-WindowsPath` |
| `Add-OSDStageDirectory` | Create or remove a [directory](file-system.md) | *Create* **`-Path`** `-Force` `-WindowsPath`<br>*Remove* **`-Path`** **`-Remove`** `-Recurse` `-Force` `-WindowsPath` |
| `Add-OSDStageFile` | Write, copy or remove a [file](file-system.md) | *Content* **`-Path`** `-Content` `-Encoding` `-Force` `-WindowsPath`<br>*Remove* **`-Path`** **`-Remove`** `-Force` `-WindowsPath`<br>*Copy* **`-SourcePath`** **`-DestinationPath`** `-Force` `-WindowsPath` |
| `Add-OSDStageService` | Set [service startup or state](services.md) | **`-Name`** `-StartupType` `-State` `-TimeoutSeconds` `-WindowsPath` |
| `Add-OSDStageWindowsFeature` | Enable or disable [optional features](windows-features.md) | `-Enable` `-Disable` `-WindowsPath` |
| `Add-OSDStageWindowsCapability` | Add or remove a [capability](windows-capabilities.md) | **`-Name`** **`-Action`** `-WindowsPath` |
| `Add-OSDStageWindowsInboxCleanup` | Inspect or remove [inbox apps](windows-inbox-cleanup.md) | *Explicit* **`-Remove`** `-DiagnoseOnly` `-WindowsPath`<br>*Preset* **`-Preset`** `-DiagnoseOnly` `-WindowsPath` |
| `Add-OSDStageWindowsUpdate` | Scan for or install updates | `-IncludeDrivers` `-DriverClass` `-ExcludeDriverClass` `-ScanOnly` `-TimeoutMinutes` `-WindowsPath` |

## Stage repository packages

**WinPE on the target PC.** Check [repository availability](repository-availability.md) for all selected IDs before the first staging command. The check can also run on the preparation PC. For certificates, choose a local public CA file or a repository ID. For images, select the [matching package type](personalization.md#repository-packages) and use its dedicated command. The optional switch applies to one image.

By default, an architecture mismatch stops staging (`Fail`). To skip repository apps and scripts that support only other architectures, run `Set-OSDStageConfiguration -RepositoryArchitectureMismatchAction Skip` before the check and `Add-OSDStage` in the same session. Review `SkippedCount` even when `Valid` is true. Missing IDs and integrity errors still fail.

| Command | Task | Parameters |
| --- | --- | --- |
| `Test-OSDStageRepositoryAvailability` | Check selected packages together | **`-Name`** `-WindowsPath` `-SkipCacheRefresh` `-ThrowOnFailure` |
| `Add-OSDStage` | Stage [repository packages](repository.md) by ID | **`-Name`** `-WindowsPath` `-SkipCacheRefresh` |
| `Add-OSDStageWallpaper` | Stage a desktop wallpaper | **`-PackageId`** `-AllowRegistryFallback` `-WindowsPath` `-SkipCacheRefresh` |
| `Add-OSDStageLockScreen` | Stage a lock screen image | **`-PackageId`** `-AllowRegistryFallback` `-WindowsPath` `-SkipCacheRefresh` |
| `Add-OSDStageFont` | Install fonts for all users | **`-Id`** `-WindowsPath` `-SkipCacheRefresh` |
| `Add-OSDStageDriver` | Import a [driver package](driver-packages.md) | **`-Id`** `-WindowsPath` `-SkipCacheRefresh` |
| `Add-OSDStageCertificate` | Import a [CA certificate](certificate-staging.md) | *File* **`-Path`** **`-Store`** `-WindowsPath`<br>*Repository* **`-Id`** `-SkipCacheRefresh` `-WindowsPath` |

## Validation and results

**Before reboot**, run `Test-OSDStageDeployment -ThrowOnFailure` in WinPE. A successful preflight validates the staged queue. **After SetupComplete**, check the [delivery report](delivery-report.md) for execution results. On a PC with the module loaded, use `-Path` to inspect a copied `Latest.json`. For failed runs, see [manual recovery](manual-recovery.md).

| Command | Task | Parameters |
| --- | --- | --- |
| `Test-OSDStageDeployment` | Validate staging in WinPE | `-WindowsPath` `-RequireOfflineReady` `-MinimumFreeSpaceGB` `-ThrowOnFailure` |
| `Remove-OSDStageStaging` | Remove pending entries in WinPE | **`-Name`** `-WindowsPath` `-TestMode` |
| `Get-OSDStageDeploymentResult` | Read the runtime result in Windows | `-Path` |

## Prepare an app cache

**Full Windows preparation PC.** These optional commands download or import reusable content. Match each [staged app](#stage-built-in-apps) by architecture, channel and language where applicable. See [USB preparation](../Examples/Prepare-UsbCache.md).

| Preparation command | Parameters |
| --- | --- |
| `Sync-OSDStageMicrosoft365Apps` | `-Channel` `-Architecture` `-ProductId` `-Language` `-AcceptEula` `-SharedComputerLicensing` `-DeviceBasedLicensing` `-UpdatesEnabled` `-IncludeVisio` `-IncludeProject` `-ExcludeApp` `-ConfigurationXml` `-OfficeDeploymentToolUri` `-MinimumFreeSpaceGB` |
| `Sync-OSDStageMicrosoftTeams` | `-Architecture` `-MinimumFreeSpaceGB` `-BootstrapperUri` |
| `Sync-OSDStageMicrosoftCompanyPortal` | `-KitPath` `-Architecture` |
| `Sync-OSDStageAdobeAcrobatUnified` | `-Architecture` `-MinimumFreeSpaceGB` `-PackageUri` |
| `Sync-OSDStageGoogleChromeEnterprise` | `-Architecture` `-MinimumFreeSpaceGB` `-PackageUri` |
| `Sync-OSDStageMozillaFirefoxEnterprise` | `-Channel` `-Architecture` `-Language` `-MinimumFreeSpaceGB` `-PackageUri` |
| `Sync-OSDStageCiscoWebex` | `-Architecture` `-MinimumFreeSpaceGB` `-PackageUri` |
| `Sync-OSDStageZoomWorkplace` | `-Architecture` `-MinimumFreeSpaceGB` `-PackageUri` |
| `Sync-OSDStage7Zip` | `-Architecture` `-MinimumFreeSpaceGB` |
| `Sync-OSDStageVisualStudioCode` | `-Architecture` `-MinimumFreeSpaceGB` |
| `Sync-OSDStageCMTraceOpen` | `-Architecture` |
| `Sync-OSDStageVisualCRedist` | **`-Architecture`** `-MinimumFreeSpaceGB` |
| `Sync-OSDStageDotNetRuntime` | **`-Architecture`** `-Channel` `-RuntimeType` `-MinimumFreeSpaceGB` |

## Inspect and manage the cache

**Full Windows or WinPE.** Use full Windows for signature checks. [Inspect cache health](repository.md#cache-health-and-reconciliation) before removing content. **Without a scope, `Clear-OSDStageCache` selects the entire cache.** Preview the selection with `-WhatIf` first.

| Command | Task | Parameters |
| --- | --- | --- |
| `Get-OSDStageCache` | List cached content | `-Name` `-ResolveVersions` `-VerifySignatures` `-CachePath` |
| `Test-OSDStageCache` | Summarize integrity checks | `-Name` `-ResolveVersions` `-VerifySignatures` `-CachePath` |
| `Get-OSDStageCacheHealth` | Compare cached and expected content | *Automatic* `-CachePath` `-Offline` `-PinnedId` `-Architecture`<br>*Uri* `-CachePath` **`-CatalogUri`** `-PinnedId` `-Architecture`<br>*Path* `-CachePath` **`-CatalogPath`** `-PinnedId` `-Architecture` |
| `Sync-OSDStageRepository` | Cache repository packages | `-Name` `-Prune` `-PinnedId` `-Architecture` |
| `Clear-OSDStageCache` | Remove cached content | *All* `-All` `-IncludeLogs`<br>*Repository* **`-Repository`** `-IncludeLogs`<br>*BuiltIn* **`-BuiltIn`** `-Prune` `-IncludeLogs`<br>*Name* **`-Name`** `-IncludeLogs` |

## Build a repository

**Full Windows preparation PC.** Build and validate a local [repository](repository.md) before publishing its files. `Add-OSDStagePackage` writes to this local repository. Use `Add-OSDStage` in WinPE to stage a package for a device.

| Command | Task | Parameters |
| --- | --- | --- |
| `New-OSDStageRepository` | Initialize a repository | **`-Path`** |
| `New-OSDStagePackage` | Build a package archive | **`-Id`** **`-Version`** **`-SourcePath`** **`-OutputPath`** `-PackageType` |
| `Test-OSDStagePackage` | Check an archive and its hash | **`-PackagePath`** `-PackageType` `-CertificateStore` |
| `Add-OSDStagePackage` | Register a package locally | **`-Id`** **`-DisplayName`** `-Vendor` **`-Version`** **`-PackagePath`** **`-RepositoryPath`** `-Architecture` `-PackageType` `-CertificateStore` `-SuccessCodes` `-Alias` |
| `Test-OSDStageRepository` | Check the complete repository | **`-RepositoryPath`** |
