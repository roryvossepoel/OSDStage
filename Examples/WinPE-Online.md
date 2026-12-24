# Online WinPE deployment

> Install the stable module from PowerShell Gallery. Check [release availability](../docs/release-status.md) when selecting a module version.

[Examples](README.md) · [USB preparation](Prepare-UsbCache.md) · [Offline alternative](WinPE-Offline.md)

**Run on the target PC in WinPE after applying Windows and before its first boot.** OSDCloud or another deployment tool applies the Windows image.

This example uses the current PowerShell Gallery release and three x64 built-ins. WinPE needs PowerShellGet and Gallery access. Keep the PC online until OOBE appears. A USB flash drive is optional; no module copy on the USB flash drive is required.

<a id="1-import-the-module-and-stage-built-ins"></a>

## 1. Import the module

```powershell
$ErrorActionPreference = 'Stop'
Install-Module OSDStage -Repository PSGallery -Scope CurrentUser -Force -SkipPublisherCheck -ErrorAction Stop
Import-Module OSDStage -Force -ErrorAction Stop
```

PowerShellGet can reject the module manifest in WinPE. This example skips publisher verification for the module installation. Keep publisher checks enabled when preparing a cache on full Windows.

### Optional: configure a repository before staging

For a combined built-in/repository deployment, validate the **complete** repository
selection before the first Add command. Skip this section for the built-in-only example.

```powershell
$CatalogUri = Read-Host 'Enter the HTTPS URL of your repository catalog.json'
$RepositoryIds = @('ExampleApp', 'ExampleScript') # Replace with the complete set of actual IDs.
Set-OSDStageConfiguration -CatalogUri $CatalogUri
Test-OSDStageRepositoryAvailability -Name $RepositoryIds -ThrowOnFailure
```

The [repository preflight](../docs/repository-availability.md) checks metadata and
valid fallback content; it does not stage packages or guarantee later downloads.
If the check fails, stop and resolve the problem before staging anything.

## 2. Stage built-ins and optional repository content

```powershell
Add-OSDStageMicrosoft365Apps -Channel MonthlyEnterprise -Language en-us -Architecture x64
Add-OSDStageGoogleChromeEnterprise -Architecture x64
Add-OSDStageAdobeAcrobatUnified -Architecture x64
```

Change the Office channel and language to suit your deployment. OSDStage discovers the offline Windows installation automatically. If multiple installations are found, specify the intended root with `-WindowsPath` on each Add command and on the preflight check.

The defaults already select the `OSDCloud` cache label and `OnSuccess` cleanup.

### With a USB flash drive

Connect the OSDCloud-labeled USB flash drive before staging and leave it connected until OOBE appears. Matching cached content is staged as fallback. During SetupComplete, PreInstall checks vendor sources and can reuse or refresh the cache. A connected USB flash drive does not disable online update checks.

### Without a USB flash drive

For a fresh deployment without cache, disconnect the USB flash drive **before running the staging commands** and leave it disconnected through SetupComplete. Existing USB flash drive content is preserved. PreInstall downloads the built-in payloads directly to local Windows staging during the first boot.

Removing the USB flash drive only after staging is not a clean no-cache test: cached content may already have been copied to the target.

<a id="2-optionally-add-your-repository-app"></a>

### Optional: add the preflighted repository selection

Only if the repository configuration and availability check above succeeded:

```powershell
Add-OSDStage -Name $RepositoryIds
```

Repository content is synchronized and staged before reboot. The same selection can
include your own App or Script packages. Use IDs from your actual catalog.

## 3. Review before continuing

For an automated launcher, use the [launcher integration example](Launcher-Integration.md), which requires preflight success and a zero process exit code before continuing to reboot.

Run the preflight after the last Add command.

```powershell
Test-OSDStageDeployment -ThrowOnFailure
```

Resolve any reported failure before rebooting. For a fresh built-in deployment without cache, `OfflineReady=False` and `NetworkRequired=True` are expected; `Valid=True` means staging passed, not that installation has happened.

For the fresh built-in-only example, expect Microsoft 365 Apps, Google Chrome
Enterprise and Adobe Acrobat Unified, followed by any optional repository entries
added to the queue.

Continue your normal deployment reboot after staging completes without errors. To reboot manually from WinPE:

```powershell
wpeutil reboot
```

SetupComplete runs the queue during the first Windows boot. Do not rerun staging to bypass a partial failure; inspect the reported error first. Successful runs remove temporary staging and retain logs and results.

## 4. Confirm the installation result in Windows

After SetupComplete, open `%ProgramData%\OSDStage\Results\DeliveryReport.html` on the deployed PC, or copy it to a preparation PC with a browser. The matching JSON report is in the same folder. Review app, configuration and update outcomes and any restart/evidence attention items. See the [delivery report guide](../docs/delivery-report.md).

For the original runtime results, use the [Getting started log check](../docs/getting-started.md#5-check-the-outcome). Review individual installer results, acquisition outcomes and `InstallComplete`. If a deployment staged recovery and execution failed, [review the retry plan](../docs/manual-recovery.md) before the first user signs in.
