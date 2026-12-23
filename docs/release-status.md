# Release availability

[Documentation](README.md) · [Getting started](getting-started.md) · [Changelog](../CHANGELOG.md)

| Version | Availability | How to use it |
| --- | --- | --- |
| **1.0.0** | Stable on [PowerShell Gallery](https://www.powershellgallery.com/packages/OSDStage/1.0.0) and [GitHub](https://github.com/roryvossepoel/OSDStage/releases/tag/v1.0.0) | Choose **PowerShell Gallery** in the Builder for the [quick start](../README.md#quick-start). |
| **1.1.0-rc1** | Preview branch | Choose **Local module** in the [Builder preview](https://preview.osdstage.com/workspace-preview/index.html#/start). Keep the complete module folder under `Files` beside your exported script and enter `Files\OSDStage\OSDStage.psd1`. |
| **1.1.0** | Planned release | Read the [draft changelog](../CHANGELOG.md#110-unreleased). The Gallery does not offer this version yet. |

The Builder generates a PowerShell script. To use the candidate, download the matching OSDStage module artifact from a successful [preview CI run](https://github.com/roryvossepoel/OSDStage/actions/workflows/ci.yml?query=branch%3Apreview%2Fplatform-navigation). Choosing **Current** installs the latest stable Gallery package when the script runs. Check the module before staging on the target PC.

## What's coming in 1.1.0

| Use case | Existing behavior | New choice in the validation build |
| --- | --- | --- |
| [Start menu](desktop-settings.md#start-mode) | Apply once per user | Apply at each sign-in with `-ApplyOnce:$false` |
| [Taskbar](desktop-settings.md#taskbar-mode) | Initial pins | Keep user changes. Replace any experimental mode with Initial. |
| [Wallpaper and lock screen](personalization.md) | No native image package types | Select either image or both. Each has a separate registry fallback switch, off by default. |
| [Windows settings](registry-staging.md#builder-settings) | Stage registry values from PowerShell | Use five separate Builder cards to generate commented registry commands. |
| [Windows Update](windows-update.md) | Requires Windows 11 25H2 or later. Drivers are opt-in. An inclusion list limits driver classes. | Scan for or install updates on Windows 11 24H2 (client build 26100) or later. Exclude specific driver classes with `-IncludeDrivers -ExcludeDriverClass Firmware`. |
| [Apps](built-in-apps.md) | Existing app versions and architectures remain available | .NET 11, ARM64 variants of Chrome Enterprise, Visual C++ and .NET, and Zoom x86 |
| [Output locations](runtime.md#logging) | Full file paths | Choose a folder with `-LogDirectory` or `-ResultDirectory` and keep the standard filenames |
| [Delivery report](delivery-report.md) | HTML and JSON after execution | Progress snapshots, clearer restart, scan and cache explanations, and recovery history |
| [Recovery](manual-recovery.md) | Review results and retained logs | On a compatible failed deployment, review the plan before first sign-in and confirm a single retry |

The defaults for existing projects remain unchanged. Omitting the pin commands leaves those layouts alone. Firmware filtering uses the driver class returned by Windows Update. A recorded mode confirms the configuration applied by OSDStage. Verify the visible pins in the signed-in session.

Use the [command reference](commands.md) for all parameters and [validation register](feature-status.md) for the evidence behind each feature. Results recorded against a preview build retain that build number.

## Included in 1.0.0

- Built-in apps, schema 2 repository packages and device configuration.
- Automatic content acquisition, optional USB caching and validated offline fallback.
- Repository availability checks before multi-package staging and conservative built-in cache recovery.
- JSON/HTML delivery reports with app display names, payload versions, readable tables and component evidence.
- One final Windows Update pass, including opt-in drivers and firmware.
- Optional `FinalAction None`, `Reboot` or `Shutdown`. Default is `None`; a power request happens only after successful completion, process exit, cleanup and report writes. Failed or incomplete deployments suppress it.

The Windows Viewer and deployment-profile experiments are excluded. Use
PowerShell commands for staging and configuration, and delivery reports for results.

## Install or upgrade

On full Windows or online WinPE with PowerShellGet:

```powershell
Install-Module OSDStage -Repository PSGallery -RequiredVersion '1.0.0' -Force -ErrorAction Stop
Import-Module OSDStage -RequiredVersion '1.0.0' -Force
Get-Module OSDStage | Select-Object Name, Version, Path,
    @{Name='Prerelease';Expression={$_.PrivateData.PSData.Prerelease}}
```

The loaded version should be `1.0.0` with an empty prerelease label. Stable
installation does not require `-AllowPrerelease`. RC1 through RC4 share the
numeric `1.0.0` module folder: close sessions using the old module before upgrading,
then install and verify in a fresh session. Existing schema 2 catalogs and cache
paths are retained. GitHub RC tags and their Gallery packages remain unchanged.

## Acceptance and limits

The [published RC4 acceptance](rc4-gallery-acceptance.md) covers the Gallery-to-WinPE
route on two physical x64 devices. The [broad component acceptance](delivery-report.md#broad-component-acceptance-3-november-2026)
records 19 successful packages, 36 installed updates and 18 passing report checks.

The [12 November combined source-build acceptance](testing.md#combined-10-preparation-acceptance--12-november-2026)
covers the runtime changes included in stable 1.0.0: two x64 Dell deployments,
7/7 successful packages on each, 39/39 installed updates on each, warm-cache
reuse, report checks, cleanup and maintainer-confirmed automatic restart/shutdown.
The separate [PC2 validation](testing.md#pc2-windows-update-and-firmware-validation--12-november-2026)
records November Windows cumulative servicing and post-restart BIOS evidence.
These records retain their original tested version/commit; they are not relabeled
as deployments of the final Gallery package.

For 1.0.0, ARM64, separate .NET cumulative servicing and the additional variants in the
[validation register](feature-status.md) remain outside recorded physical coverage.
A completed update pass does not guarantee that a later scan offers no more updates.
Reports captured before reboot can show the previous active Windows revision.
