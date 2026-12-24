# Wallpaper and lock screen

[Documentation](README.md) · [Repository packages](repository.md) · [Release availability](release-status.md)

With **OSDStage 1.1.0**, select a desktop wallpaper, a lock screen image or both. Each uses its own repository package and permission. Omit a setting to leave it untouched. These are device settings that can restrict user changes. A management policy may replace them later.

## Repository packages

On the preparation PC, use the [image repository example](../Examples/New-ImageRepository.ps1) to build a new local x64 repository. Start in the source root, adjust the paths and use images you have permission to deploy. Omit either file parameter to build just the other package.

```powershell
.\Examples\New-ImageRepository.ps1 -ModulePath 'C:\Tools\OSDStage\OSDStage.psd1' `
    -RepositoryPath 'C:\Build\Images' -WallpaperPath 'C:\Artwork\Desktop.png' `
    -LockScreenPath 'C:\Artwork\Lock.jpg'
```

The example checks the finished repository and leaves it on the preparation PC. Look for `HashValid=True` and `Valid=True` on each row. Use the same module version on the preparation PC and in WinPE. Older clients can reject the new package types. Test the catalog before sharing it with those clients.

| Builder selection | PackageType | Example ID | Example archive entry |
| --- | --- | --- | --- |
| Wallpaper | `Wallpaper` | `OfficeDesktop` | `Package/Wallpaper.png` |
| Lock screen | `LockScreen` | `OfficeLock` | `Package/LockScreen.jpg` |

For an existing repository, follow [package authoring](repository.md#package-archive-contract) with a separate source folder per image. Supply the matching `-PackageType` to both `New-OSDStagePackage` and `Add-OSDStagePackage`. Each source folder must contain exactly one regular PNG, JPG or JPEG at its root. Keep each image within 32 MiB and 64 megapixels. Exclude subfolders, extra files and `Install.ps1`. The module owns all execution logic.

## Examples

In **Builder → Foundation**, select OSDStage 1.1.0 or later. Connect the matching repository in **Content sources**. Under **Components**, select **Wallpaper** or **Lock screen**, then choose the corresponding package ID. Leave **Allow registry fallback** clear for CSP only. Review each switch in the exported script before staging. Remove any `AllowRegistryFallback` defaults from `$PSDefaultParameterValues`. The module requires explicit permission per image.

In **WinPE**, after applying Windows and before reboot, import the module and use the URL of an accessible catalog. This example selects both images. For a single image, keep only its ID in the availability check and its matching staging command.

```powershell
$ErrorActionPreference = 'Stop'
Import-Module 'E:\Modules\OSDStage\OSDStage.psd1' -Force
Set-OSDStageConfiguration -CatalogUri 'https://packages.example.com/images/catalog.json'
Test-OSDStageRepositoryAvailability -Name 'OfficeDesktop','OfficeLock' -ThrowOnFailure
Add-OSDStageWallpaper -PackageId 'OfficeDesktop'
Add-OSDStageLockScreen -PackageId 'OfficeLock'
Test-OSDStageDeployment -ThrowOnFailure
```

To allow a registry fallback for the wallpaper alone, **replace** the wallpaper command in that example. The lock screen remains CSP only.

```powershell
Add-OSDStageWallpaper -PackageId 'OfficeDesktop' -AllowRegistryFallback
```

To permit it for the lock screen, replace its own command independently.

```powershell
Add-OSDStageLockScreen -PackageId 'OfficeLock' -AllowRegistryFallback
```

For offline staging, [prepare the USB cache](../Examples/Prepare-UsbCache.md) with the matching IDs and architecture. Add `-SkipCacheRefresh` to the availability check and each image command. Use `-RequireOfflineReady` on the final deployment check.

## Choosing a route

WinPE stages the image and records the explicit choice for that package. SetupComplete runs in 64-bit Windows PowerShell as SYSTEM on the installed Windows 11 client. It checks the edition and current configuration before applying each image. A later upgrade during enrollment does not trigger a second decision.

| Situation during SetupComplete | Outcome |
| --- | --- |
| Recognized Enterprise, Education or IoT Enterprise edition | Use the [Personalization CSP](https://learn.microsoft.com/en-us/windows/client-management/mdm/personalization-csp). |
| Pro with confirmed education policies (`SetEduPolicies`) or Shared PC mode with [BootToCloudPCEnhanced](https://learn.microsoft.com/en-us/windows/client-management/mdm/clouddesktop-csp#deviceboottocloudpcenhanced) set to `1` | Use the CSP. |
| Pro with the prerequisites confirmed absent, or a recognized Home edition | Use the registry only when explicitly allowed for this image. Otherwise report the setting as unavailable. |
| Unknown edition, inconclusive signals or conflicting state | Stop the affected setting. Review the report. |
| CSP error or unconfirmed copy | Report a failure. The runtime never switches to registry after a CSP failure. |

On standard Pro, a missing `MDM_CloudDesktop` class alone cannot authorize fallback. The runtime also checks education, Shared PC and Windows 365 Boot indicators. A value of `ProNoEducationOrBootIndicators` in `RouteReason` identifies this case.

The registry route writes the local image path to the matching `Path` and `Url` values under `HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\PersonalizationCSP`. It verifies both values and leaves provider status untouched. If an existing image or policy controls the target, review the conflict before retrying. This route is separate from the documented CSP interface. Enable it only where licensing and policy permit. The switch grants no license rights.

## Checking results

In the [delivery report](delivery-report.md#component-details), check both packages separately. A verified registry write and a confirmed CSP copy are distinct outcomes. The local images stay under `%ProgramData%\OSDStage\Personalization\<DeploymentId>` after temporary staging is cleaned up.

For an optional read-only check, run this in the installed Windows session. Adjust the report path if using a custom result directory.

```powershell
$path = Join-Path $env:ProgramData 'OSDStage\Results\DeliveryReport.json'
$report = Get-Content -LiteralPath $path -Raw -Encoding UTF8 | ConvertFrom-Json
$report.Packages |
    Where-Object { $_.Details.Kind -in @('Wallpaper','LockScreen') } |
    ForEach-Object { $_.Details.Items } |
    Select-Object Setting, Edition, Route, RouteReason, Outcome, ProviderStatus, RegistryVerified, Step, ErrorCode
```

Expect `Confirmed` with provider status `1` for CSP or `RegistryVerified` with `RegistryVerified=True` for the registry path. If details are absent, check the package status and logs.

After sign-in, view the desktop with **Win+D** and the lock screen with **Win+L**. Check again after management policies arrive. The [RC1 x64 test](testing.md#image-and-taskbar-validation) confirmed both images on Pro. A later policy changed the registry paths. Keep the results recorded during OOBE so you can distinguish the initial deployment from later changes.
