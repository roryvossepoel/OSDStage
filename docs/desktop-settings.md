# Start and taskbar pins

[Documentation](README.md) · [Getting started](getting-started.md) · [Release availability](release-status.md)

Both commands are opt-in. The module has no default pin list. Configure in WinPE after OSDCloud has applied Windows and **before the first boot** into that image. See [the combined example](../Examples/Stage-OSDStageDesktopTest.ps1).

```powershell
Add-OSDStageStartPins -Pins @(
    @{desktopAppId='MSEdge'}
    @{desktopAppId='Microsoft.Windows.Explorer'}
    @{packagedAppId='windows.immersivecontrolpanel_cw5n1h2txyewy!microsoft.windows.immersivecontrolpanel'}
)
Add-OSDStageTaskbarPins -Pins @(
    @{desktopAppId='MSEdge'}
    @{desktopAppId='Microsoft.Windows.Explorer'}
)
Test-OSDStageDeployment -RequireOfflineReady -ThrowOnFailure
```

## Configuration contract

- `Add-OSDStageStartPins -Pins` accepts ordered objects with exactly one `desktopAppId`, `packagedAppId` or `desktopAppLink`. IDs identify installed Windows apps, not OSDStage repository packages. Prefer IDs for international deployments. Literal local .lnk paths with supported Windows environment variables are also accepted. No new shortcuts are created.
- `Add-OSDStageStartPins -JsonPath` accepts exported JSON with `pinnedList` and optional Boolean `applyOnce`. Omission defaults to once unless explicitly overridden with `-ApplyOnce:$false`. An explicit conflicting JSON value and cmdlet argument are rejected. Unknown keys and secondary tiles remain unsupported. The staged data is normalized; the source file is no longer needed at execution.
- Recurring Start pins are an explicit opt-in in 1.0.1. Use `-ApplyOnce:$false` on structured pins, or supply `applyOnce: false` in JSON. Existing scripts and staged operations with no mode retain one-time behavior.
- The deployment Builder blocks explicit Start mode parameters with a Gallery version older than 1.0.1 and checks the actual imported module before staging. For source-build testing, choose the local 1.0.1 manifest. Standalone component snippets require the same compatible module; when external JSON is used in automatic mode, its contents are validated by the module.
- `Add-OSDStageTaskbarPins -Pins` uses the same pin objects and order. XML is generated with the Windows namespaces and `PinListPlacement="Replace"`. The supplied list requests replacement of the default app pins. Exact exclusion of every additional pin is not guaranteed: an extra Outlook pin was observed and accepted as a limitation in the physical test. Each actual pin has `PinGeneration="1"` so supported Windows versions remember user unpinning. An empty list uses Microsoft's internal `#leaveempty` sentinel. Start, Search, Widgets and other taskbar controls are not app pins and are not changed.
- An explicit empty array requests an empty app pin list. Omission means no change.
- Calling a command again replaces that entire setting, preserving the other desktop settings. Both share one `DesktopSettings` bundled Script queue entry, with SHA-256-validated script and configuration. No repository, cache synchronization, download or `Expand-Archive` is used.

## Start execution and support

Both Start modes require Windows 11 Pro, Enterprise, Education or IoT Enterprise, build **26100.4770 (24H2 + KB5062660)** or later. Older systems and Home/Server are refused. The target StartMenu.admx must contain the supported file-based Configure Start Pins policy. Both staging and runtime validate compatibility.

SetupComplete writes `%ProgramData%\OSDStage\Configuration\StartPins.json` with the selected Boolean `applyOnce` and enables the native machine policy (`ConfigureStartPins` DWORD and `ConfigureStartPinsJSON` file path). The mapping is verified against the target ADMX. The file deliberately remains outside temporary staging so Windows can initialize future user profiles. There is no Start2.bin copy, fake MDM provider, scheduled task, RunOnce or per-user script.

With the default `applyOnce: true`, Windows applies the list once per user; later user changes persist. With `applyOnce: false`, Windows reapplies the list at each sign-in and resets changes made between sign-ins. This is native Windows policy behavior, not a continuously locked menu. A later Intune/GPO Start policy can supersede either mode; avoid conflicting ownership. Apps must be installed and registered for their pins to appear; OSDStage does not install a missing app simply because it appears in this list. No automatic verification or correction occurs after sign-in.

## Taskbar processing and ownership

Taskbar configuration requires the same Windows 11 business-edition baseline as Start pins: **26100.4770 or later**. This includes support for `PinGeneration`. OSDStage validates the target build and the `LockedStartLayout` / `StartLayoutFile` mapping in the target StartMenu.admx. Unsupported targets are refused rather than receiving a layout that restores user-unpinned apps.

The Add command prepares the **native machine Start Layout file policy** in the offline SOFTWARE hive, before first boot. It does not use the OEM `LayoutXMLPath` method: the first physical test of that method left Store and Outlook pins present despite `Replace` in the XML. Windows applies the taskbar-only XML at first sign-in. The separate Start JSON uses the selected Start application mode and is unaffected by taskbar configuration.

The durable XML is `Windows\OEM\OSDStage\TaskbarLayoutModification.xml` on the target volume. The policy stores the future SystemRoot-based path, never the WinPE drive letter. `LockedStartLayout` is DWORD 1 and `StartLayoutFile` uses the registry string type declared by the target ADMX (normally `REG_EXPAND_SZ`) and contains the XML path under target `SOFTWARE\Policies\Microsoft\Windows\Explorer`. OSDStage temporarily mounts only the target SOFTWARE hive, disposes every registry handle and unloads it. The host registry is not configured.

**This is persistent native Windows policy, not taskbar `applyOnce`.** Windows can reread the configuration; the fixed `PinGeneration="1"` allows users to remove pins without restoring them on policy refresh. OSDStage does not schedule a logon script, cleanup task, post-boot verification, correction, or reboot. Later Intune/GPO policies may supersede these settings. The initial pin rendering is operator-confirmed with the accepted extra-Outlook limitation below. Continued editability of both Start and taskbar remains to be confirmed in physical acceptance; registry/file success alone does not prove shell behavior.

A hash ownership marker protects replacements. Existing foreign or modified policy/layout values and policies that force reapplying the layout at every logon are refused, and failed commits restore the XML and both typed policy values. Unrelated Start policy values are preserved. Use a **freshly applied image**; do not layer this over an earlier experimental layout configuration. `Remove-OSDStageStaging -Name DesktopSettings` refuses when TaskbarPins is present because removing the queue alone would leave the already-prepared image configuration behind. Reapply the image to discard it. Runtime cleanup retains the durable layout.

## Results and validation

`DesktopSettings-Result.json` is written alongside the configured runtime result file. It includes DeploymentId, separate setting outcomes, errors and success/failure counts. StartPins reports ConfiguredForFirstSignIn. TaskbarPins reports PreparedOffline, not a claim that Windows rendered the expected pins.

Physical acceptance of recurring Start mode (including an empty list, user changes, subsequent sign-ins and management-policy handoff) remains pending. SetupComplete evidence records the chosen mode and configured policy, not the user-rendered Start menu.

The existing deployment preflight validates script/configuration integrity and the generated taskbar XML. SetupComplete runs once; no restart is forced and no follow-up correction is scheduled.

Automated coverage uses disposable files/registry hives and mocks for unavailable Windows 11 shell behavior. The end-to-end test executes a prepared taskbar entry through preinstall and the packaged runner, then verifies that tampered payloads are rejected. Native policy writes and rollback are covered separately using disposable registry hives.

Physical tests on 2026-10-27 confirmed the Edge/Explorer/Settings Start pins and the requested Settings/Explorer taskbar pins. Outlook also appeared as an extra taskbar pin; Store and Edge were no longer reported as extra pins. **The maintainer accepted the extra Outlook pin as a limitation; exact exclusion of all extra taskbar pins is not guaranteed.** The available logs cannot establish whether Outlook was pinned by Windows, an app, or management. Pin editability remains to be confirmed. No post-sign-in cleanup or correction is performed.

The example requests Settings/Explorer only on the taskbar, making unexpected pins visible. Normal first sign-in is sufficient for the initial visual test; no extra reboot is required.

## Reproducing the development test

On a full Windows preparation PC, run `tools/Prepare-OSDStageDesktopTest.ps1 -Revision <40-character commit SHA>`. It discovers exactly one volume labeled OSDCloud, downloads that immutable revision and copies it into a new `TestModules/OSDStage-Desktop-<short SHA>` folder. It does not replace the normal module or reset the cache. Existing test folders are not overwritten. ZIP extraction uses .NET ZipFile.

In WinPE, import `OSDStage.psd1` from that exact test folder and run its `Examples/Stage-OSDStageDesktopTest.ps1` after deployment completes.

## Microsoft references

- [Configure Start layout and applyOnce](https://learn.microsoft.com/windows/configuration/start/layout)
- [Start CSP and Group Policy mapping](https://learn.microsoft.com/windows/client-management/mdm/policy-csp-start#configurestartpins)
- [Taskbar app IDs and replacement layout](https://learn.microsoft.com/windows/configuration/taskbar/pinned-apps)

## Review the recorded result

The automatic [delivery report](delivery-report.md#component-details) gives this component its own card with matching recorded operations when supported evidence is available. Open the offline HTML after SetupComplete, or inspect `Packages[].Details` in JSON. Consult the original component result and runtime log for diagnostics; a successful recorded operation is not proof of later interactive behavior.
