# OSDStage

![OSDStage. Prepare apps and settings before OOBE.](docs/images/osdstage-banner.svg)

[![PowerShell Gallery](https://img.shields.io/powershellgallery/v/OSDStage?label=PowerShell%20Gallery)](https://www.powershellgallery.com/packages/OSDStage)
[![PowerShell Gallery total downloads](https://img.shields.io/badge/dynamic/xml?url=https%3A%2F%2Fwww.powershellgallery.com%2Fapi%2Fv2%2FFindPackagesById%28%29%3Fid%3D%27OSDStage%27&query=concat%28substring%28string%28sum%28%2F%2F%2A%5Blocal-name%28%29%3D%27VersionDownloadCount%27%5D%29%29%2C1%2C32%2A%28count%28%2F%2F%2A%5Blocal-name%28%29%3D%27VersionDownloadCount%27%5D%29%3E0%20and%20not%28%2F%2F%2A%5Blocal-name%28%29%3D%27link%27%5D%5B%40rel%3D%27next%27%5D%29%29%29%2Csubstring%28%27unavailable%27%2C1%2C11%2Anot%28count%28%2F%2F%2A%5Blocal-name%28%29%3D%27VersionDownloadCount%27%5D%29%3E0%20and%20not%28%2F%2F%2A%5Blocal-name%28%29%3D%27link%27%5D%5B%40rel%3D%27next%27%5D%29%29%29%29&label=Downloads&color=blue)](https://www.powershellgallery.com/packages/OSDStage)
[![Module CI](https://github.com/roryvossepoel/OSDStage/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/roryvossepoel/OSDStage/actions/workflows/ci.yml)
[![Windows PowerShell 5.1](https://img.shields.io/badge/Windows%20PowerShell-5.1-blue)](#install-from-powershell-gallery)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

**OSDStage is a PowerShell module for staging apps, settings and updates after Windows has been applied.** Use OSDCloud or another imaging tool to apply Windows first. Then run OSDStage in WinPE on the target PC, before the first Windows boot. During SetupComplete, the staged scripts run as SYSTEM before the out-of-box experience (OOBE).

**[PowerShell Gallery](https://www.powershellgallery.com/packages/OSDStage)** · **[What’s new in 1.1.0](CHANGELOG.md#110)**

## Choose how to start

- **[Deployment Builder](https://osdstage.com/workspace-preview/index.html#/start)** — select components, review the PowerShell script and download it. The Builder runs in the browser. Run the generated script in WinPE.
- **[PowerShell quick start](#quick-start)** — stage three built-in apps directly. You can also use the [command reference](docs/commands.md) to write your own script.
- **[Content Catalog](https://osdstage.com/workspace-preview/index.html#/browse)** — check built-in apps and settings or inspect your repository before choosing components in the Builder.

Use [OSDStage 1.1.0 or later](docs/release-status.md) for wallpaper and lock screen packages, recurring Start pins and Windows Update driver class exclusions.

[Guides](docs/README.md) · [Built-in apps](docs/built-in-apps.md) · [USB cache](Examples/Prepare-UsbCache.md) · [Repository packages](docs/repository.md) · [Delivery report](docs/delivery-report.md)

## Install from PowerShell Gallery

Run these commands on your Windows preparation machine. For WinPE, use the [quick start](#quick-start) below.

```powershell
Install-Module OSDStage -Repository PSGallery -Force -ErrorAction Stop
Import-Module OSDStage -Force -ErrorAction Stop
```

For WinPE without Gallery access, [save the module to your USB flash drive](Examples/Prepare-UsbCache.md) first. Use an elevated session if the installation scope requires it.

## Quick start

**Run in online WinPE on the target PC after applying Windows and before its first boot.** This example assumes a single offline Windows 11 x64 installation, Windows PowerShell 5.1 and PowerShellGet. Skip the first two commands if OSDStage is already loaded. The WinPE example uses `-SkipPublisherCheck` because PowerShellGet can reject the module manifest in WinPE.

```powershell
Install-Module OSDStage -Repository PSGallery -Scope CurrentUser -Force -SkipPublisherCheck -ErrorAction Stop
Import-Module OSDStage -Force -ErrorAction Stop

Add-OSDStageMicrosoft365Apps -Channel MonthlyEnterprise -Language en-us
Add-OSDStageAdobeAcrobatUnified
Add-OSDStageGoogleChromeEnterprise

Test-OSDStageDeployment -ThrowOnFailure
```

**Before restarting**, check that validation succeeded and the reported target is correct. If WinPE detects multiple Windows installations, specify the same `-WindowsPath` on every staging and validation command. If a command fails, stop and [inspect the staged queue](docs/viewer.md) before continuing.

On first boot, Windows runs the staged scripts. The example installs Microsoft 365 Apps, Adobe Acrobat Unified and Chrome Enterprise in that order. Keep the network available through SetupComplete.

For a final [Windows Update](docs/windows-update.md) pass on Windows 11 24H2 or later, add `Add-OSDStageWindowsUpdate` before validation. Windows Update runs after the other packages regardless of staging order. Drivers are excluded by default. Check the report for any required restart or follow-up scan.

- **With an OSDCloud USB cache**, leave the USB drive connected until OOBE. OSDStage can use matching cached content as a fallback and refresh the cache during acquisition.
- **Without a USB cache**, SetupComplete downloads the built-in content to local staging.
- **For offline use**, [prepare the module and matching content](Examples/WinPE-Offline.md) on a Windows PC first. Match the Office channel, language and app architectures to the staging commands.

## Your deployment, recorded

After SetupComplete, OSDStage automatically writes **DeliveryReport.html** and **DeliveryReport.json** beside the runtime result, by default in `%ProgramData%\OSDStage\Results`.

- Review built-in apps and repository apps in separate groups.
- Expand configuration cards for matching component evidence, including fonts, certificates, registry, services and files.
- See update outcomes, restart requirements and follow-up checks without assuming one pass leaves Windows fully patched.

Open the HTML offline on the deployed PC or copy it to a preparation PC with a browser. `Attention` can be correct even when execution succeeded. Keep the original runtime logs for troubleshooting and review identifying information before sharing a report.

[Discover the report](https://osdstage.com/report.html) · [Explore a fictional example](https://osdstage.com/examples/DeliveryReport.html) · [Full report reference](docs/delivery-report.md)

## Built-in apps

| App | Stage in WinPE |
| --- | --- |
| Microsoft 365 Apps | `Add-OSDStageMicrosoft365Apps` |
| Microsoft Teams | `Add-OSDStageMicrosoftTeams` |
| Microsoft Company Portal | `Add-OSDStageMicrosoftCompanyPortal` |
| CMTrace Open | `Add-OSDStageCMTraceOpen` |
| Adobe Acrobat Unified | `Add-OSDStageAdobeAcrobatUnified` |
| Google Chrome Enterprise | `Add-OSDStageGoogleChromeEnterprise` |
| Mozilla Firefox Enterprise | `Add-OSDStageMozillaFirefoxEnterprise` |
| Cisco Webex | `Add-OSDStageCiscoWebex` |
| Zoom Workplace | `Add-OSDStageZoomWorkplace` |
| 7-Zip | `Add-OSDStage7Zip` |
| Visual Studio Code | `Add-OSDStageVisualStudioCode` |
| Visual C++ v14 (x86, x64 or ARM64) | `Add-OSDStageVisualCRedist -Architecture x64` |
| .NET Runtime / Desktop Runtime | `Add-OSDStageDotNetRuntime -Architecture x64` |

Installers come directly from their vendors. Supported architectures and options differ by app; see the [built-in guide](docs/built-in-apps.md) for Office configuration, Firefox channels and other settings. OSDStage does not bundle vendor installers or provide product licenses.

## Repository packages and device settings

OSDStage supports `App`, `Script`, `Font`, `Certificate`, `Driver`, `Wallpaper` and `LockScreen` packages. OSDStage checks the SHA-256 hash of every `Package.zip`. Only App and Script packages run `Package/Install.ps1`. The module handles the other types directly.

| Configure | Guide |
| --- | --- |
| Fonts, machine CA certificates and driver packages | [Repository packages](docs/repository.md), [certificates](docs/certificate-staging.md), [drivers](docs/driver-packages.md) |
| Desktop wallpaper and lock screen | [Build and stage separate image packages](docs/personalization.md) |
| Registry, machine variables and services | [Registry](docs/registry-staging.md), [five Builder settings](docs/registry-staging.md#builder-settings), [variables](docs/environment-variables.md), [services](docs/services.md) |
| Files and directories | [Create, copy and remove](docs/file-system.md) |
| Wi-Fi profiles | [XML and parameter input](docs/wifi-staging.md) |
| Windows Update and driver selection | [Windows Update](docs/windows-update.md) |
| Optional features, FoDs and inbox app removal | [Windows features](docs/windows-features.md), [capabilities](docs/windows-capabilities.md), [inbox cleanup](docs/windows-inbox-cleanup.md#windows-inbox-cleanup) |
| Start menu and taskbar pins, initial app associations | [Associations](docs/default-associations.md), [pins](docs/desktop-settings.md) |

In WinPE, configure the catalog URL and check all selected repository IDs before the first staging command. Replace the example URL and ID with your own values.

```powershell
Set-OSDStageConfiguration -CatalogUri 'https://packages.example.com/osdstage/catalog.json'
Test-OSDStageRepositoryAvailability -Name 'YourPackageId' -ThrowOnFailure
Add-OSDStage -Name 'YourPackageId'
Test-OSDStageDeployment -ThrowOnFailure
```

No hosted sample repository or built-in script collection is included. Scripts run as **SYSTEM**, must be unattended and must not restart Windows. See [repository packaging](docs/repository.md) and the [package example](Examples/README.md#build-a-repository-package).

## How it works

![OSDStage workflow: stage software and device settings in WinPE, process the ordered queue through SetupComplete, then continue to OOBE](docs/images/osdstage-architecture.svg)

| When | What OSDStage does |
| --- | --- |
| Optional preparation on a Windows PC | Save the module and download reusable content to an OSDCloud USB cache. |
| WinPE, after applying Windows | Stage selected repository packages, built-in configuration and available cached content. Create one ordered queue and the standalone runtime. |
| First Windows boot, during SetupComplete | PreInstall prepares built-in content. Runner installs apps and executes scripts from local staging in queue order. |
| After processing | Keep per-package results and logs. Clean temporary staging on success and let the normal Windows setup flow continue. |

SetupComplete runs **once**. OSDStage creates no automatic retry task, service or RunOnce entry. Ordinary package failures are recorded while independent entries continue; manifest, repository-integrity and supported-publisher trust failures stop processing. A failed or skipped entry retains staging for investigation. Check the results in OOBE. If execution failed and the staged version supports it, review the [manual recovery plan](docs/manual-recovery.md) before the first user signs in.

## A reusable cache you can inspect

The optional cache lives under `\OSDStage` on the volume labeled `OSDCloud`. Prepare it on a Windows PC, then reuse it across deployments. Built-in updates validate a complete replacement before switching the active directory; repository updates verify package hashes before committing changes.

Check existing cache health without changing it:

```powershell
Get-OSDStageCacheHealth -Offline
```

Use the [USB preparation guide](Examples/Prepare-UsbCache.md) to get started, [cache reconciliation](docs/repository.md#cache-health-and-reconciliation) to retire repository content, and [cache generation recovery](docs/architecture.md#cache-generation-recovery) for interrupted updates. Only one process should write to a cache at a time.

## Inspect staging and results

Use **PowerShell inspection commands** to inspect packages, cache health, prepared staging and deployment results. See [inspection and diagnostics](docs/viewer.md).

The separate **web catalog viewer** browses built-in metadata and a user-supplied repository URL. It cannot inspect a local USB cache or target staging. See [the web catalog](docs/viewer.md#web-catalog).

The deployed PC keeps these files at the default paths. Reading them does not require the module.

| File | Purpose |
| --- | --- |
| `%ProgramData%\OSDStage\Results\DeliveryReport.html` | Readable offline summary |
| `%ProgramData%\OSDStage\Results\DeliveryReport.json` | Machine-readable report and evidence checks |
| `%ProgramData%\OSDStage\Results\Latest.json` | Overall result and individual package outcomes |
| `%ProgramData%\OSDStage\Logs\Runtime.log` | Detailed acquisition, execution and cleanup events |

See [results and troubleshooting](docs/getting-started.md#5-check-the-outcome) for inspection commands. Recorded hardware tests and timing measurements are in the [validation matrix](docs/testing.md) and [performance notes](docs/performance.md).

## Go further

- [Getting started](docs/getting-started.md) covers preparation, staging and results.
- [Online](Examples/WinPE-Online.md) and [offline](Examples/WinPE-Offline.md) workflows: complete examples for the target PC.
- [Security and publisher checks](docs/built-in-acquisition.md#authenticode-and-publisher-policy-0340): exactly what is checked and the requirements for offline trust.
- [Runtime and cleanup](docs/runtime.md): execution order, failures and retained diagnostics.
- [Maintenance checks](docs/maintenance.md): read-only USB, release and saved-result inspection on the preparation PC.
- [Contributing](CONTRIBUTING.md): improvements and built-in requests.
- [Changelog](CHANGELOG.md): release history.

Reading a packaged copy? The full guides and images are in the [online documentation](https://github.com/roryvossepoel/OSDStage/blob/main/docs/README.md).

OSDStage is licensed under the [MIT License](LICENSE).
