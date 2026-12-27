# Release availability

[Documentation](README.md) · [Getting started](getting-started.md) · [Changelog](../CHANGELOG.md)

This guide covers **OSDStage 1.1.1**. Read the [1.1.1 changelog](../CHANGELOG.md#111) for the full list of changes. Check [PowerShell Gallery](https://www.powershellgallery.com/packages/OSDStage) for installable versions and [GitHub Releases](https://github.com/roryvossepoel/OSDStage/releases) for published tags and downloads.

Choose the module source in **Foundation** in the [Builder](https://osdstage.com/builder/).

| Source | What the exported script uses |
| --- | --- |
| PowerShell Gallery → Current | The latest stable Gallery package when the script runs. |
| PowerShell Gallery → Specific version | An exact published version, such as `1.1.0`. Check availability before staging. |
| Local module | The manifest at the supplied path. For `Files\OSDStage\OSDStage.psd1`, keep the entire `OSDStage` module folder under `Files` beside the script. |

## What's new in 1.1.1

Run `Test-OSDStageDeployment -ThrowOnFailure` after staging. OSDStage now reports a missing `Package/Install.ps1` in repository App and Script archives before the first reboot. The [repository checks](repository-availability.md) cover newly downloaded and cached packages.

The PowerShell Gallery listing gains an icon, an updated description and additional tags.

## What's new in 1.1.0

| Use case | OSDStage 1.0.0 | OSDStage 1.1.0 |
| --- | --- | --- |
| [Start menu](desktop-settings.md#start-mode) | Apply once per user | Apply at each sign-in with `-ApplyOnce:$false` |
| [Taskbar](desktop-settings.md#taskbar-mode) | Initial pins | Keep user changes. Replace any experimental mode with Initial. |
| [Wallpaper and lock screen](personalization.md) | No native image package types | Select either image or both. Each has a separate registry fallback switch, off by default. |
| [Windows settings](registry-staging.md#builder-settings) | Stage registry values from PowerShell | Use five separate Builder cards to generate commented registry commands. |
| [Windows Update](windows-update.md) | Windows 11 25H2 or later. Optional driver class inclusion list. | Windows 11 24H2 (client build 26100) or later. Drivers remain opt-in. Exclude specific classes with `-IncludeDrivers -ExcludeDriverClass Firmware`. |
| [Apps](built-in-apps.md) | Existing app versions and architectures remain available | .NET 11, ARM64 variants of Chrome Enterprise, Visual C++ and .NET, and Zoom x86 |
| [Output locations](runtime.md#logging) | Full file paths | Use `-LogDirectory` or `-ResultDirectory` for standard filenames. Set the results folder before staging and keep persistent outputs outside the staging folder. |
| [Delivery report](delivery-report.md) | HTML and JSON after execution | Progress snapshots, clearer restart, scan and cache explanations, and recovery history |
| [Recovery](manual-recovery.md) | Review results and retained logs | Review the retry plan before first sign-in. Each confirmed attempt preserves successful package results and archives deployment-specific evidence. |

Omitting the pin commands leaves those layouts alone. Firmware filtering uses the driver class returned by Windows Update. A recorded mode confirms the configuration applied by OSDStage. Verify the visible pins in the signed-in session.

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

On full Windows or online WinPE with PowerShellGet, use a fresh session. The following commands require version `1.1.1` to be available on the Gallery.

```powershell
Install-Module OSDStage -Repository PSGallery -RequiredVersion '1.1.1' -Force -ErrorAction Stop
Import-Module OSDStage -RequiredVersion '1.1.1' -Force -ErrorAction Stop
Get-Module OSDStage | Select-Object Name, Version, Path,
    @{Name='Prerelease';Expression={$_.PrivateData.PSData.Prerelease}}
```

Verify version `1.1.1`, an empty prerelease label and the expected module path. Replace the whole module folder on offline media and reopen PowerShell before staging. Existing schema 2 catalogs and cache paths remain usable. Use a compatible module on both the preparation PC and the WinPE target for new image package types.

## Acceptance and limits

The [December tests](testing.md#december-preview-checks) include a Windows 11 24H2 x64 deployment with `1.1.0-rc1`. The two apps finished before Windows Update installed all four selected updates. The PC required a manual restart. The [image and taskbar checks](testing.md#image-and-taskbar-validation) record the tested builds and observed behavior after sign-in.

The [Windows CI results](https://github.com/roryvossepoel/OSDStage/actions/workflows/ci.yml) cover the corresponding source revision. The physical RC1 run preceded the added output path and recovery safeguards. See the [validation register](feature-status.md) for hardware and variant coverage.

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
