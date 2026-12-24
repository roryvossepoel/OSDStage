# Examples

> Use [OSDStage 1.1.0](../docs/release-status.md) or later for image packages, recurring Start pins and driver class exclusions.

[Project](../README.md) · [Getting started](../docs/getting-started.md) · [Documentation](../docs/README.md)

Choose an example for the environment you are using. The [validation matrix](../docs/testing.md) lists the scenarios tested on hardware.

| Example | Run on | Changes made |
| --- | --- | --- |
| [Start, taskbar and Windows Update](#start-taskbar-and-windows-update) | WinPE after applying Windows | Stage three Builder selections in two packages. |
| [Build image packages](New-ImageRepository.ps1) | Full Windows preparation machine | Create and validate a new local x64 repository for [wallpaper or lock screen](../docs/personalization.md#repository-packages), or both. |
| [Combined feature acceptance](../docs/combined-acceptance.md) | Full Windows preparation, then WinPE staging | Uses a pinned test module, explicit repository IDs and normal cache; stages a representative test across retained configuration families. |
| [Prepare a USB cache](Prepare-UsbCache.md) | Full Windows preparation machine | Saves module files, optionally downloads/refreshes content, and shows explicit repository health/prune preview; does not stage apps against Windows. |
| [Online WinPE deployment](WinPE-Online.md) | WinPE after OSDCloud has applied Windows | Loads the module from Gallery and stages apps with or without a USB flash drive; optional repository sync downloads packages. |
| [WinPE launcher integration](Launcher-Integration.md) | WinPE, called by OSDT or another launcher | Loads from Gallery, stages the example queue and returns a checked exit code; the launcher owns the reboot. |
| [Offline WinPE deployment](WinPE-Offline.md) | WinPE with complete matching cache and networking disconnected | Stages cached content and SetupComplete without repository refresh. |
| [Build a repository package](Build-Repository-Package.md) | Full Windows authoring machine | Creates a package archive and local repository metadata. |

The online and offline app examples use x64 Microsoft 365 Apps (MonthlyEnterprise/en-us), Adobe Acrobat Unified and Google Chrome Enterprise. Preparation and staging select the same variants. The online example loads the module from Gallery and discovers an optional USB flash drive by label. The offline example loads the newest saved module from the USB flash drive and requires prepared content. Staging does not format disks or reboot automatically; the online guide shows a separate manual reboot command. Repository pruning appears only as a separate preview-and-confirm maintenance step.

Add other apps only after selecting their intended configuration. For example, match Office architecture, channel, language and products between cache preparation and staging. See [Built-in apps](../docs/built-in-apps.md).

## Start, taskbar and Windows Update

This example reapplies Start pins at sign-in, sets initial taskbar pins and excludes firmware from Windows Update.

In **WinPE**, use a fresh Windows 11 Pro or Enterprise x64 target, build 26100.4770 or later with the [required Start policy](../docs/desktop-settings.md#start-execution-and-support), after applying Windows and before its first boot. Keep the target online through SetupComplete. Edge and Calculator must be available for their pins to appear.

In the Builder, select OSDStage 1.1.0 or later. Under **Components**, set Start to **Reapply at every sign-in**, the taskbar to **Initial**, and Windows Update to include drivers except the **Firmware** class. Alternatively, run this equivalent selection in a fresh PowerShell session. This example uses a local copy. Adjust the manifest path to match the extracted module.

```powershell
$ErrorActionPreference = 'Stop'
$module = Import-Module 'E:\Modules\OSDStage\OSDStage.psd1' -Force -PassThru
if (-not ($module.ExportedFunctions['Add-OSDStageStartPins'].Parameters.ContainsKey('ApplyOnce') -and
          $module.ExportedFunctions['Add-OSDStageWindowsUpdate'].Parameters.ContainsKey('ExcludeDriverClass'))) {
    throw 'Import a module that supports both new options before staging.'
}

Add-OSDStageStartPins -ApplyOnce:$false -Pins @(
    @{ desktopAppId = 'MSEdge' }
    @{ packagedAppId = 'Microsoft.WindowsCalculator_8wekyb3d8bbwe!App' }
)
Add-OSDStageTaskbarPins -Pins @(
    @{ desktopAppId = 'Microsoft.Windows.Explorer' }
    @{ desktopAppId = 'MSEdge' }
)
Add-OSDStageWindowsUpdate -IncludeDrivers -ExcludeDriverClass Firmware
Test-OSDStageDeployment -ThrowOnFailure
```

Expect **two packages**. Start and taskbar share `DesktopSettings`. `WindowsUpdate` runs last. This example installs eligible updates. To inspect the update selection without downloading or installing updates, append `-ScanOnly` to the Windows Update command.

Continue to the first Windows boot only after validation succeeds. Open the [delivery report](../docs/delivery-report.md) after SetupComplete. Check the [pin modes](../docs/desktop-settings.md) and [driver selection](../docs/windows-update.md). A driver with the WUA class `Firmware` can show `DriverClassExcluded` when offered. Check the actual pins after signing in.

For a failed execution, follow the [manual recovery guide](../docs/manual-recovery.md) before the first user signs in. A successful execution with **Attention** can simply mean Windows needs a restart or another update scan.

## Build a repository package

Follow [From Install.ps1 to a repository package](Build-Repository-Package.md)
for a complete workflow on the Windows preparation machine:

1. Prepare your own unattended `Install.ps1` and supporting files.
2. Build the ZIP, add package metadata and check validation results.
3. Publish the static files and update the catalog last.
4. Stage the app or script package in WinPE.

The existing `PackageSource/ExampleApp/Install.ps1` file is only a layout
placeholder that prints a message and exits 0. It does not install an app;
replace it with your own logic before using it in a deployment.

## Repository template

`Repository/catalog.json` is an empty valid catalog template. It deliberately contains no real vendor installers or deployable sample apps. To start a new local repository without copying the template:

```powershell
New-OSDStageRepository -Path C:\OSDStage\Repository
```

See [Repository apps](../docs/repository.md) for per-app manifests, archive hashes, publishing and deployment. No tenant-specific URL, credential or organization deployment profile is supplied by these examples.
