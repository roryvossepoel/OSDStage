# FAQ and troubleshooting

[Documentation](README.md) · [Getting started](getting-started.md) · [Inspection](viewer.md) · [Runtime](runtime.md)

> Looking for a quick introduction? The [website FAQ](https://osdstage.com/faq.html) covers general questions about OSDStage, privacy, networking, caching and deployment. This page focuses on technical behavior, edge cases and troubleshooting.

Jump to [release differences](#does-main-match-the-gallery-module), [USB preparation](#do-i-need-to-prepare-every-usb-stick-first), [network failures](#what-happens-if-there-is-no-network), [manual recovery](#can-i-retry-a-failed-deployment), [signature checks](#why-did-a-signature-or-publisher-check-fail) or [logs](#where-are-the-logs).

## Release and scope

## Does main match the Gallery module?

The GitHub branches and the Builder can include changes before a Gallery release. Check [release availability](release-status.md) and inspect the module loaded in the current WinPE session. A locally imported candidate can show a numeric version and a separate prerelease label.

```powershell
Get-Module OSDStage | Select-Object Version,
    @{Name='Prerelease'; Expression={$_.PrivateData.PSData.Prerelease}}, Path
```

In the [Builder](https://osdstage.com/workspace-preview/index.html#/start), **Foundation → PowerShell Gallery → Current** installs the latest stable package at run time. Choose **Specific version** to pin a published release. With **Local module**, keep the entire module directory at the path specified in the script.

## What can OSDStage stage?

In WinPE, after Windows is applied, you can stage vendor apps, repository
App/Script packages, fonts, machine CA certificates, drivers, registry values,
machine variables, services, Wi-Fi profiles, Windows optional features and
capabilities, inbox app removal, initial file/protocol associations, Start and taskbar pins, file and directory operations and an optional final Windows Update pass.
Nothing is selected just because another app was installed. See [feature scope](feature-status.md)
for supported variants and recorded acceptance. OSDStage 1.1.0 adds independent [wallpaper and lock screen packages](personalization.md). Regional defaults, time zone and language-pack injection remain out of scope.

## Staging and deployment

## How do I inspect a deployment?

Use `Test-OSDStageDeployment` before reboot and the delivery report after SetupComplete. Cache and discovery commands remain available in PowerShell. The web catalog only browses metadata; it does not read local disks or deploy packages. See [inspection and diagnostics](viewer.md).

## What is the difference between Start and taskbar modes?

Start pins apply once per user by default. Choose **Reapply at every sign-in** to reset the Start list at each sign-in. The taskbar uses **Initial** only. The user can remove pins and keep those changes across sign-ins. Both settings share one `DesktopSettings` package. See [pin modes and requirements](desktop-settings.md) for the available options.

## Why did the wallpaper use the registry on an Enterprise device?

Check the edition recorded **during SetupComplete**. A PC can run Pro then upgrade to Enterprise during enrollment. OSDStage evaluates the installed system before OOBE. It never uses the registry automatically after a CSP failure. See [route selection](personalization.md#choosing-a-route).

## Can I include drivers but skip firmware?

With the [driver class filter](windows-update.md#selection-policy), select **Include drivers and firmware**, then **Exclude selected classes** and **Firmware**. This skips offers classified as Firmware by Windows Update. Other eligible classes can still contain firmware logic. Leave drivers disabled if you need to avoid driver-delivered firmware altogether.

## Are Windows features, capabilities and language packs the same thing?

No. `Add-OSDStageWindowsFeature` enables/disables named optional features.
`Add-OSDStageWindowsCapability` adds/removes capabilities (Features on Demand),
with Windows-managed online acquisition when required. A Windows display-language
pack is a separate servicing concern; OSDStage does not inject language packs.
See [capabilities](windows-capabilities.md) and [the language evaluation](language-evaluation.md).

## Privacy and network behavior

### Does OSDStage collect or share deployment data?

No. OSDStage has no telemetry service, hosted backend or central inventory. Deployment choices, repository packages, configuration, logs and delivery reports are not uploaded to OSDStage or shared with the project. Built-in integrations do not report which apps are deployed or how devices are configured.

Your own catalog and repository remain under your control. Deployment results are written locally on the device.

### What network access does OSDStage use?

OSDStage accesses external sources only when needed for the deployment you configured. Depending on the selected workflow, that can include the PowerShell Gallery, supported vendor downloads, Windows Update, Windows trust or revocation endpoints, and a catalog or repository that you specify.

OSDStage does not require a connection to an OSDStage-hosted service and does not send deployment or usage data back to the project. An optional USB cache can reuse previously verified content, and fully offline deployments can use content prepared in advance.

## Cache and offline deployment

## Do I need to prepare every USB stick first?

For a normal online run, no separate cache-preparation pass is needed. OSDStage
uses a detected volume labeled `OSDCloud` automatically and resolves its drive
letter each time. Repository Add commands acquire their selected content;
vendor built-ins, including Company Portal and CMTrace Open, acquire and check
for updated content during full-Windows PreInstall. Fully offline deployment
requires matching verified content in advance. Loading the module and preparing
bootable OSDCloud media are separate from caching payloads.

## Which commands belong on the preparation machine and which belong in WinPE?

Use a **full Windows preparation machine** to install/save the module, build repository packages and run built-in `Sync-OSDStage*` commands. Use **WinPE on the target PC** for deployment staging after OSDCloud has applied Windows and before its first Windows boot.

The Add cmdlets write to a selected Windows target. Do not run deployment examples against your active preparation-machine Windows drive. The [examples](../Examples/README.md) state their environment. The short online example assumes you are already in WinPE; it does not check that for you.

Inspection commands read existing deployment and cache state; see [inspection and diagnostics](viewer.md).

## Can OSDStage restart or shut down automatically?

The default final action is `None`. Choose `Reboot` or `Shutdown` in WinPE before the Add commands to opt in. The finalizer waits until successful deployment and SetupComplete process completion, performs required cleanup, and records the result before requesting the power action. Failed or incomplete deployments suppress the request. This is separate from recorded component restart requirements. See [final action](runtime.md#final-action).

## Does OSDStage need to be installed in Windows?

Not in the deployed Windows installation for SetupComplete to work. The CLI stages `DeviceManifest.json`, the standalone PreInstall and Runner scripts, and the required available content. SetupComplete does not import the OSDStage module.

The module is needed wherever you run its public CLI commands.

## Intune and app lifecycle

## What if an app installed by OSDStage is also a blocking app during Autopilot ESP?

Normal Intune detection rules still apply. For a required Win32 app tracked as blocking by the Enrollment Status Page (ESP), Intune evaluates whether the app is already installed. If detection succeeds, Intune does not download or run that app's installer again, even when OSDStage installed it before OOBE. ESP still needs to process app policy and detection; this does not bypass enrollment or other ESP requirements.

OSDStage built-ins can install a newer vendor release than the version packaged in Intune. Design detection to accept **the required version or a newer compatible version**, where your app policy allows this, rather than requiring an exact older version.

For example, if Intune requires version `1.2.0` and OSDStage installed `1.3.0`, a suitable minimum-version rule recognizes the installed app. An exact `1.2.0` rule can report it as missing and cause Intune to attempt installation unnecessarily.

Check the following when preparing the Intune app:

- Match the product, architecture and installation context. A machine-wide installation is not the same as a per-user installation.
- Use a supported version comparison or a detection script that parses version values correctly. Do not use plain string ordering or accept every newer major version without checking compatibility.
- Ensure detection matches the installer actually used. An MSI product-code rule might not recognize an EXE-based installation, and product codes can change between releases.
- Do not rely on a marker written only by your Intune installation wrapper: an OSDStage installation will not create that marker.

OSDStage does not change Intune assignments or detection rules. Missing dependencies or additional organization-specific configuration can still require processing through Intune. Validate detection against an OSDStage-installed device before making the app blocking in ESP.

See Microsoft's [Win32 app processing flow](https://learn.microsoft.com/troubleshoot/mem/intune/app-management/develop-deliver-working-win32-app-via-intune) and [Win32 app detection rules](https://learn.microsoft.com/intune/intune-service/apps/apps-win32-add#step-4-detection-rules).

## Why does Microsoft 365 Apps not refresh in WinPE?

OSDStage does not use the Office Deployment Tool as a WinPE acquisition mechanism. Built-in acquisition/refresh runs in full Windows, where the deployment runtime used by the module is available. WinPE stages Office deployment intent and can copy an existing Office cache.

See [Architecture](architecture.md) and [Microsoft 365 Apps options](microsoft-365-apps.md#microsoft-365-apps).

## Teams sync works in WinPE. Why is it also deferred?

The public `Sync-OSDStageMicrosoftTeams` command **rejects WinPE**. Downloading Teams files may be technically possible there, but that is not the supported OSDStage built-in synchronization path.

Vendor built-ins stage in WinPE and acquire through full-Windows Sync commands or, where supported, standalone PreInstall. Company Portal and CMTrace Open use the same online preparation phase; configuration-only built-ins have no vendor download. The MSI/EXE signature policy is enforced in full Windows, not bypassed by treating WinPE as another Sync environment.

## What happens when an older USB has legacy built-in cache metadata?

For built-ins that acquire a recorded primary payload, missing or unsupported `CacheInfo.json` fields (such as `PayloadFileName`, `Sha256` or `Size`) make that generation a cache miss. WinPE can still stage the requested app for acquisition during the normal full-Windows PreInstall phase. A full-Windows Sync also downloads a new validated generation, even when the vendor HTTP metadata has not changed. No manual cache deletion or extra reboot is required.

A replacement is downloaded and validated before the old USB generation is retired. A failed refresh preserves the old generation; preserving it does not make it trusted or eligible for installation. OSDStage does not guess an installer filename or invent verification metadata for old bytes. Existing checks for hash mismatches, publisher signatures and filesystem links remain in force.

An online run needs network access to obtain the replacement. If no supported, verified fallback exists while offline, acquisition reports that a download is required. `Test-OSDStageDeployment -RequireOfflineReady -ThrowOnFailure` still rejects a deployment that needs a download; a legacy cache cannot satisfy an explicitly offline-only preflight. Company Portal and CMTrace Open also stage online acquisition intent when old cache content cannot be validated. The separate Office cache model retains its compatibility and validation requirements.

## What if I need Office or Teams fully managed in WinPE?

Use the repository model for organization-managed content and versioning. Repository acquisition and staging can occur in WinPE, but installation still occurs in full Windows through SetupComplete. This does not make a vendor installer a WinPE-compatible executable.

## How do I check which module and configuration are active?

```powershell
Get-Module OSDStage | Select-Object Name, Version, Path
Get-OSDStageConfiguration
```

A previously imported development module can remain active even after installing a Gallery release. Review the actual loaded path, not only the installed version list.

Configuration is session-scoped. Starting a new PowerShell process or reloading a module is not a substitute for configuring the deployment session. Runtime values are written into the device manifest when apps are staged.

## Why is my staging queue empty or already populated?

An empty queue is expected before Add commands run, or after successful cleanup removes the temporary manifest. Pass the intended Windows target to `Test-OSDStageDeployment -WindowsPath`.

An existing manifest identifies staged work. Inspect the target and entries before changing them. Runtime prerequisites precede apps and the optional Windows Update pass runs last. `Remove-OSDStageStaging` can remove pending entries in WinPE. A prepared [taskbar layout](desktop-settings.md#taskbar-processing-and-ownership) requires a clean image to discard it. Never delete an entire SetupComplete file that may contain other commands.

## Do built-in apps require an OSDCloud USB flash drive?

Built-in vendor apps, including Company Portal and CMTrace Open, can stage intent without a cache volume and acquire content during online PreInstall. A connected OSDCloud cache is refreshed automatically; without it, content is acquired on the local Windows disk. Verified cached content can be used offline or after a failed refresh, with that outcome recorded explicitly. Repository Add commands can use a temporary cache on the offline Windows disk when no USB cache is present.

A volume with the configured label, `OSDCloud` by default, is automatically used as the cache when present. Keep module files and installer cache content conceptually separate: `\Modules` is a convenient module location; `\OSDStage` is the cache directory.

## What does a blank OSDCloud USB flash drive need?

For **OSDStage cache use**, a suitable volume with the configured label is enough; `\OSDStage` and its content folders can be created by the acquisition path. This is not a claim that an otherwise blank USB flash drive can boot WinPE or deploy Windows. Boot media preparation belongs to OSDCloud, outside these examples.

An empty app cache works for online acquisition. It cannot supply apps for a fully offline deployment.

<a id="can-the-osdcloud-usb-be-completely-blank"></a>

## Can I pre-cache an OSDCloud USB flash drive?

Yes. See [Prepare a USB cache](../Examples/Prepare-UsbCache.md). Full-Windows built-in commands include:

```powershell
Sync-OSDStageMicrosoft365Apps
Sync-OSDStageMicrosoftTeams
Sync-OSDStageAdobeAcrobatUnified
Sync-OSDStageGoogleChromeEnterprise
Sync-OSDStageMozillaFirefoxEnterprise
Sync-OSDStageCiscoWebex
```

Choose the actual architectures, channels and languages needed by your deployment rather than running every default blindly. In particular, match Office/Firefox configuration and Teams architecture between preparation and staging.

For repository packages, configure your real `CatalogUri` and call `Sync-OSDStageRepository`. Pre-caching is optional for normal online deployment; `Add-OSDStage` can synchronize requested repository packages in WinPE, and built-ins refresh during full-Windows PreInstall.

## How do I inspect and safely clean stale repository cache content?

For built-in namespace cleanup instead, see [Keep the built-in cache managed](#how-do-i-keep-the-built-in-cache-managed).

Start with the read-only health plan:

```powershell
$Health = Get-OSDStageCacheHealth
$Health.Entries |
    Where-Object Action -ne 'None' |
    Select-Object Id, CanonicalId, State, Integrity, Action, Reason, SizeMB
```

This uses the session's configured repository catalog. Use `-Offline` for a
local-only integrity view, or `-CatalogPath` / `-CatalogUri` for an explicit
desired catalog. A desired-state failure makes `Healthy=False`; it never grants
permission to remove cached content.

Then preview complete reconciliation:

```powershell
Sync-OSDStageRepository -Prune -WhatIf
```

If the listed cache volume, replacements and removals are correct, run the same
command with `-Confirm`. `-Prune` is deliberately incompatible with selective
`-Name` synchronization. Valid exceptional packages can be retained with
`-PinnedId`; aliases, missing packages and corrupt packages cannot be pinned.
See [Cache health and reconciliation](repository.md#cache-health-and-reconciliation).

## How do I keep the built-in cache managed?

`OSDStage\BuiltIn` is reserved for OSDStage built-in app caches. Store custom packages in your repository, and keep unrelated files outside this directory. Use a current module version so its built-in catalog knows the apps present on your USB flash drive.

Preview unmanaged top-level folders and loose files, then apply the reviewed plan:

```powershell
Clear-OSDStageCache -BuiltIn -Prune -WhatIf
Clear-OSDStageCache -BuiltIn -Prune -Confirm
Get-OSDStageCacheHealth -Offline
```

Unlike `Clear-OSDStageCache -BuiltIn` alone, adding `-Prune` retains current built-in
app directories, including their architecture, language and channel variants.
It does not convert or repair their contents. Clearing the managed cache is a separate operator action; use synchronization to acquire valid current content.

Filesystem links and transaction/recovery content are preserved for review.
Unmanaged top-level directories are candidates for explicit pruning. There is
no automatic old-identity replacement or migration. Missing, outdated or invalid
current cache content requires synchronization or investigation.

The broader namespace prune above remains explicit USB maintenance. The apply operation uses the cache writer lock and honors confirmation. `-WhatIf` does not create a lock or log. Repository cache and target staging remain separate; app synchronization continues to replace superseded managed generations transactionally.

## What happens if the USB is removed too early?

It may no longer be available for the intended cache refresh or for missing content. A deployment can work without USB when its local content or online acquisition path is sufficient, but do not assume that a partially prepared target is self-contained.

Keep the USB flash drive attached through SetupComplete until OOBE appears when following the USB examples. Do not move one USB flash drive between two PCs while either is still using it.

## What happens if there is no network?

A complete, matching local payload can be used without vendor refresh. Supported built-in MSI/EXE files must **still pass signature and expected-publisher checks**, and repository archives must pass their SHA-256 checks. With no usable source, the affected app is recorded as failed or skipped while independent entries can continue. Manifest, integrity and supported-publisher trust failures stop processing.

The fully offline eight-app 0.34.0 test passed on the tested Windows trust configuration. It does not guarantee that every fresh Windows image has all certificate chain/revocation data needed for every vendor signature.

`BuiltInRefreshSkipped` means PreInstall recognized no available network and used staged content. `BuiltInRefreshFailed` is different: a refresh failed and an acceptable local fallback was used. An available network interface does not itself prove that a vendor endpoint is reachable.

## Does -Offline disable internet access?

No. On `Get-OSDStage` app discovery it disables online repository lookup. It does not disconnect adapters, change a staged deployment's acquisition policy or suppress Windows trust/revocation network traffic.

For an actual offline deployment test, disconnect networking and provide the required cache; see [Offline WinPE deployment](../Examples/WinPE-Offline.md).

## Integrity and trust

## Why do Files present, SHA-256 verified and Signature valid differ?

They describe different evidence:

| Result | Meaning |
| --- | --- |
| Files present | The required built-in files/directories exist. |
| SHA-256 verified | The checked file matches its referenced hash. Repository ZIPs use the catalog hash; some built-ins also check recorded release hashes. |
| Signature valid | A supported cached MSI/EXE passed Windows Authenticode and the expected built-in publisher check. |

A built-in `Valid=True` cache entry is not a claim that its whole package chain was signature-verified. Office data, Teams MSIX and Adobe's outer ZIP are outside the specific MSI/EXE signature scope. The exact local checks differ by app; `Healthy=True` does not establish vendor freshness or compatibility with every Office configuration. See [what a cache check proves](maintenance.md#what-a-cache-check-proves). Read the [cache inspection guide](viewer.md#cache-and-available-packages) and [publisher policy](built-in-acquisition.md#authenticode-and-publisher-policy-0340).

## Why did a signature or publisher check fail?

Read the actual status, signer and file path. Check the device clock and availability of Windows certificate trust/revocation data. A valid signature from an unexpected organization is not an approved built-in publisher. Do not edit the allowlist or bypass deployment checks just to make a status green.

On full Windows, inspect the existing cache without changing packages:

```powershell
Get-OSDStageCache -VerifySignatures |
    Select-Object Id, Valid, SignatureStatus, SignatureScope, SignatureSigner, SignatureDetail
```

Cache inspection reports unsupported checks separately: WinPE does not invoke Windows Authenticode verification, repository ZIPs use their independent hash checks, and Adobe's outer ZIP is not assessed as a signed executable.

## Failures and recovery

## Can I retry a failed deployment?

Yes, if the original deployment included [manual recovery support](release-status.md). Wait for SetupComplete to finish, identify the failure and fix its cause. Before first sign-in, open elevated native 64-bit Windows PowerShell on the deployed PC and preview the plan.

```powershell
& "$env:windir\Temp\OSDStage\Retry-OSDStage.ps1" -PlanOnly
```

Check whether each pending action can safely run again. To start one attempt, run the command without `-PlanOnly` and type **RETRY**. Completed package results are preserved. A deferred Windows Update pass may still be pending. See [manual recovery](manual-recovery.md) for prerequisites, evidence and cleanup.

## What happens if Office refresh hangs?

The standalone Office refresh has a 20-minute timeout by default. On a failed refresh, an available staged Office fallback must still satisfy its source and ODT signature/publisher checks. Without an acceptable fallback, Office acquisition fails and Runner skips Office while independent entries can continue. A manifest or supported-publisher trust failure remains fatal. The timeout is not a promise that an arbitrary cached Office configuration can satisfy a changed deployment.

## Reports and logs

## Where are the logs?

The usual locations are:

| Context | Location |
| --- | --- |
| Module/cache work with USB | `<cache volume>:\OSDStage\Logs\Client.log` |
| Standalone PreInstall and Runner | `%ProgramData%\OSDStage\Logs\Runtime.log` by default |

Runtime `LogPath` is configurable; use the path written into the device manifest for that deployment. The runtime log rotates, so include relevant `.1`, `.2` or `.3` files if the events have moved there.

See [Runtime logging](runtime.md#logging). Check the final event and individual installer/provisioning exit codes, not only a successful staging message.

## How do I see which source path was selected?

In the WinPE staging session, add `-Verbose` to the built-in Add command:

```powershell
Add-OSDStageMicrosoft365Apps -Verbose
Add-OSDStageMicrosoftTeams -Verbose
```

These commands **perform staging**; they are not read-only diagnostics. Their output identifies the Windows target, cache detection and intended acquisition path. For inspection without changes, use `Get-OSDStageCache` and `Test-OSDStageDeployment`, or read the existing Client/Runtime logs.

## Where is my delivery report?

After SetupComplete, open `%ProgramData%\OSDStage\Results\DeliveryReport.html` in a browser. `DeliveryReport.json` sits beside it. The files are automatic and require no extra staging command or module import. With a custom result path, they sit beside the configured runtime result. A terminal PreInstall failure also produces a report, with queued work marked not run.

HTML works offline and can be copied to a preparation PC. If OOBE has no usable browser, inspect JSON in an elevated console or view the copied HTML elsewhere. Review device names, component identifiers and target paths before sharing. See the [report guide](delivery-report.md) and [fictional website example](https://osdstage.com/examples/DeliveryReport.html).

## Why does the report show Attention when execution succeeded?

`ExecutionStatus` and report `Status` answer different questions. Execution may succeed while a restart, a follow-up update scan, missing component evidence, skipped results or unavailable metadata requires attention. Read the summary and individual checks. A `Failed` result stays a failure even when other packages succeed.

The report is a snapshot, so a later restart does not rewrite its recorded restart requirement. It does not certify Autopilot enrollment, hardware health or zero remaining updates.

## Does a failed configuration stop Windows Update?

An ordinary individual package failure or skip does not suppress the final Windows Update pass. The earlier failure remains visible and the aggregate deployment remains unsuccessful. Fatal deployment validation still stops the runner, and Windows Update retains its own prerequisite and reboot checks. No automatic retry is scheduled.

## Why did my runtime source disappear?

The default `CleanupMode` is `OnSuccess`. After a successful SetupComplete run, cleanup removes temporary source under `Windows\Temp\OSDStage`; persistent logs remain at the configured log location. Select `CleanupMode Never` before staging to retain source for troubleshooting.

After [manual recovery](manual-recovery.md), OSDStage retains staging, even if the attempt succeeds.

Check `InstallComplete` and the individual package results to confirm the recorded outcome.

## Does a failed installation remove the source?

The runtime retains general staging on failure so the manifest, payload and work directory can be inspected. Credential-bearing Wi-Fi configuration is an exception: the Wi-Fi handler removes its staged configuration after an attempted import, including handled failures. Original exports and intentionally cached repository ZIPs remain the operator's responsibility. Do not delete that evidence before collecting the relevant log. `CleanupMode=OnSuccess` in a completion line names the policy; use the cleanup events or filesystem state to verify cleanup itself.

## Does SetupComplete retry a failed app after reboot?

No. SetupComplete runs once. Only an explicit [manual recovery attempt](manual-recovery.md) can retry pending packages using the retained runtime. During that single run, an ordinary app-local acquisition or installer failure is recorded and independent remaining apps continue. The final result is still `Failed`, staging is retained and remediation is an explicit administrator action. Manifest, hash and supported-publisher trust failures stop the queue instead of continuing.

## Repository and manifests

## What is the difference between catalog.json, CacheCatalog.json, and DeviceManifest.json?

| File | Role |
| --- | --- |
| `catalog.json` | Online repository index |
| `Packages/<Id>/<Version>/<Architecture>/manifest.json` | Schema 2 metadata: `Payload.FileName`, `Payload.Sha256`, optional Vendor and type `App`, `Script`, `Font`, `Certificate`, `Driver`, `Wallpaper` or `LockScreen` |
| `CacheCatalog.json` | Local repository-cache metadata snapshot |
| `CacheInfo.json` | Per-built-in cache metadata |
| `DeviceManifest.json` | The selected Windows target's ordered `Packages` queue and runtime configuration |

Catalogs use schema 2 with root `Packages` and per-ID `Architectures`. Public built-in metadata also uses `Packages`, but it is a separate catalog with command/acquisition fields. USB cache and device staging are separate locations.

## Can I request another built-in app?

Yes. Review the [built-in request policy](built-in-acquisition.md#requesting-a-new-built-in-app) and [contribution guide](../CONTRIBUTING.md). Built-ins are reserved for broadly useful integrations with stable vendor-native acquisition and unattended installation paths.

Customer-specific, authenticated or otherwise non-generic content belongs in an organization-managed repository instead.

## Does OSDStage distribute built-in installers?

No. The module provides acquisition and deployment logic, not vendor installer binaries. Vendor content may be cached locally on deployment media, but OSDStage itself does not mirror or redistribute built-in payloads. Repository owners are responsible for their packages' provenance, hosting, licensing and redistribution rights.

[Back to documentation](README.md)
