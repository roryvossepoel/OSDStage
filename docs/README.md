# OSDStage documentation

![OSDStage documentation — stage components and verify the results before OOBE](images/osdstage-docs-banner.svg)

OSDStage is a PowerShell module. In WinPE, run the staging commands **after the Windows image has been applied and before its first boot**. On first boot, Windows runs the staged scripts during SetupComplete. Review the delivery report before the first user signs in.

The [Builder](https://osdstage.com/workspace-preview/index.html#/start) turns selections into a PowerShell script. You can also use the commands directly. See [release availability](release-status.md) for installation instructions, changes in **1.1.0** and the scope of validation.

## Start here

| I want to... | Guide | Where it runs |
| --- | --- | --- |
| Stage built-in apps online | [Getting started](getting-started.md) | WinPE → SetupComplete → OOBE |
| Put the module and reusable app content on USB | [Prepare a USB cache](../Examples/Prepare-UsbCache.md) | Full Windows preparation machine |
| Stage apps after OSDCloud has applied Windows | [Online WinPE deployment](../Examples/WinPE-Online.md) | WinPE, before the first Windows boot |
| Integrate staging with OSDT or another launcher | [Launcher integration](../Examples/Launcher-Integration.md) | WinPE; exit-code gate before the launcher reboots |
| Deploy without network from prepared content | [Offline WinPE deployment](../Examples/WinPE-Offline.md) | WinPE and SetupComplete, with a complete matching cache |
| Preflight staging and inspect cache, signatures and logs | [Getting started](getting-started.md#3-inspect-before-reboot) and [Inspection and diagnostics](viewer.md) | WinPE or full Windows |
| Choose a source, cache, release or deployment-result check | [Choose the right check](maintenance.md#choose-the-right-check) | Environment and effects listed per check |
| Audit or reconcile long-lived repository cache content | [Cache health and reconciliation](repository.md#cache-health-and-reconciliation) | Full Windows preparation or WinPE cache session |
| Package your own app or machine-context script | [Package authoring walkthrough](../Examples/Build-Repository-Package.md) | Full Windows authoring machine |

**Do not run deployment staging examples against your preparation machine's Windows drive.** Each example identifies its environment and what it changes. Inspection commands are read-only; the Add and Sync commands are not.

## User guides

| Topic | Contents |
| --- | --- |
| [Command reference](commands.md) | Find commands by task and inspect full syntax, defaults and examples in PowerShell |
| [Console output](console-output.md) | Compact summaries, full result objects and diagnostic details |
| [Built-in apps](built-in-apps.md) | Complete app chooser with separate configuration guides |
| [Acquisition and validation](built-in-acquisition.md) | Vendor sources, cache freshness, fallback and signature scope |
| [Initial default apps](default-associations.md) | File/protocol associations from parameters or XML, one-shot DISM import and physical acceptance |
| [Repository packages](repository.md) | Catalog/alias structure, package authoring, cache health, transactional reconciliation and SHA-256 integrity |
| [Inspection and diagnostics](viewer.md) | CLI staging, cache, result and log inspection; web catalog boundaries |
| [Registry](registry-staging.md), [variables](environment-variables.md), [services](services.md) | Explicit machine settings applied once during SetupComplete |
| [Files and directories](file-system.md) | Create directories, write or copy files, and explicitly remove selected paths |
| [Certificates](certificate-staging.md), [drivers](driver-packages.md), [fonts](repository.md) | Typed repository payloads and machine-wide installation |
| [Wi-Fi](wifi-staging.md) | WLAN XML or parameters, profile import and credential cleanup |
| [Start and taskbar pins](desktop-settings.md) | Choose initial taskbar pins and apply Start pins once or at sign-in |
| [Wallpaper and lock screen](personalization.md) | Build separate image packages, check CSP eligibility and verify each result |
| [Windows settings in the Builder](registry-staging.md#builder-settings) | Check the five shortcuts and their registry values |
| [Windows Update](windows-update.md) | Scan or install updates, include or exclude driver classes and interpret restart requirements |
| [Windows features](windows-features.md), [capabilities](windows-capabilities.md), [inbox cleanup](windows-inbox-cleanup.md) | Enable/disable features, add/remove FoDs and remove explicitly selected inbox apps |
| [Delivery report](delivery-report.md) | Offline HTML and JSON results, built-in/repository app groups and component evidence |
| [Manual recovery](manual-recovery.md) | Review pending packages and verify one operator-confirmed retry on a deployment with recovery support |
| [Runtime and cleanup](runtime.md) | SetupComplete, PreInstall, Runner, machine-readable results, configuration, logs and failure handling |
| [Final action](runtime.md#final-action) | Default None or an optional successful-completion reboot/shutdown |
| [Repository availability](repository-availability.md) | Validate the complete repository selection before the first Add command |
| [FAQ and troubleshooting](faq.md) | Environment mistakes, cache and network failures, trust checks, logs and upgrades |

## Architecture and development

| Topic | Contents |
| --- | --- |
| [Architecture](architecture.md) | Acquisition, cache, local staging and the ordered device manifest |
| [Feature scope and validation](feature-status.md) | Implemented features, practical evidence, outstanding decisions and deferred work |
| [Sources and design references](sources.md) | Consulted documentation, upstream code, purposes and validation boundaries |
| [Website and Builder](github-pages.md) | Site structure, Builder output, catalog validation and local checks |
| [Public metadata](public-metadata.md) | `metadata/builtins.json`, icons and external Viewer consumers |
| [Contributing](../CONTRIBUTING.md) | Contribution and built-in app request policy |
| [Maintenance](maintenance.md) | Source metadata, USB, release and saved-result checks; diagnostic bundle collection and their limits |
| [Release availability](release-status.md) | Stable release, upgrade guidance and validation scope |
| [Releasing](releasing.md) | CI, module build, release tags and verified PowerShell Gallery publication |

## Evidence and history

The [December preview checks](testing.md#december-preview-checks) include a Windows 11 24H2 run with two apps followed by Windows Update, two broader x64 deployments and a controlled recovery test. The [image and taskbar validation](testing.md#image-and-taskbar-validation) records the observed Pro fallback and taskbar behavior after sign-in.

[Published RC4 acceptance](rc4-gallery-acceptance.md) records the Gallery-to-WinPE
and SetupComplete tests on Dell and Surface, the maintainer's subsequent OOBE and
sign-in confirmation, and the remaining cumulative-update coverage.

[Validation matrix](testing.md) records what was actually tested, on which version, and what remains outside the test scope. [Performance](performance.md) keeps the measured phase timings and their limitations. [Changelog](../CHANGELOG.md) preserves version-specific behavior changes and earlier development history.

Historical test results are not claims about every currently supported architecture or every device. A successful installer exit code does not independently prove product activation, sign-in or all interactive features.

## Common terms

| Term | Meaning |
| --- | --- |
| Preparation machine | Full Windows computer used to download the module, build packages or maintain USB content |
| Windows target | The offline Windows installation selected for deployment, not the preparation machine |
| USB cache | Content under `\OSDStage` on the volume identified by `CacheVolumeLabel` (default `OSDCloud`) |
| Local staging | `Windows\Temp\OSDStage` under the Windows target, containing its manifest, runtime, payloads and configuration |
| Built-in | Module-provided vendor integration or configuration handler; vendor payloads are downloaded separately |
| Repository package | Your own `Package.zip` plus published metadata; type `App`, `Script`, `Font`, `Certificate`, `Driver`, `Wallpaper` or `LockScreen` |
| Payload | Content named by `Payload.FileName` and protected by `Payload.Sha256` in a schema 2 package manifest |
| Device queue | Ordered `Packages` array in `DeviceManifest.json`; records both software and settings |
| Staged | Queued for SetupComplete; not evidence of successful installation |

[Back to the project](../README.md)

For mixed built-in/repository selections, run the [repository availability check](repository-availability.md) before the first Add command.
