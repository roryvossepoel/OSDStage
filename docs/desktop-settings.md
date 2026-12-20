# Start and taskbar pins

[Documentation](README.md) · [Getting started](getting-started.md) · [Release availability](release-status.md)

In WinPE, choose the apps and their order after applying Windows and **before the first boot**. Omit either command to leave that layout unchanged. See [the combined example](../Examples/Stage-OSDStageDesktopTest.ps1).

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
Test-OSDStageDeployment -ThrowOnFailure
```

## Start mode

Under **Components → Start menu**, choose **Apply once** (default) or **Reapply at every sign-in**. For JSON input, **Use JSON setting** respects `applyOnce` and defaults to once when omitted.

For recurring Start pins, replace the Start command above with the following command and run preflight after the last Add command. Recurring Start pins require the [local 1.1.0 candidate](release-status.md). In **Foundation**, choose **Local module** and supply the complete module folder.

```powershell
Add-OSDStageStartPins -ApplyOnce:$false -Pins @(
    @{desktopAppId='MSEdge'}
    @{packagedAppId='Microsoft.WindowsCalculator_8wekyb3d8bbwe!App'}
)
```

## Taskbar mode

Select **Taskbar** in the Builder and choose the initial pins. Windows lets users unpin an app and keep it unpinned at the next sign-in. OSDStage schedules no task and performs no periodic reset.

Omit `-Mode` in new scripts. The candidate accepts `-Mode Initial` for compatibility. If a preview project selected `Enforced`, review the intended behavior and change the selection to `Initial` before staging. Start menu behavior remains independent.

## Configuration contract

- `Add-OSDStageStartPins -Pins` accepts ordered objects with exactly one `desktopAppId`, `packagedAppId` or `desktopAppLink`. IDs identify installed Windows apps, not OSDStage repository packages. Prefer IDs for international deployments. Literal local .lnk paths with supported Windows environment variables are also accepted. No new shortcuts are created.
- `Add-OSDStageStartPins -JsonPath` accepts exported JSON with `pinnedList` and optional Boolean `applyOnce`. Omission defaults to once unless explicitly overridden with `-ApplyOnce:$false`. An explicit conflicting JSON value and cmdlet argument are rejected. Unknown keys and secondary tiles remain unsupported. The staged data is normalized; the source file is no longer needed at execution.
- The generated deployment script checks whether the loaded module supports an explicit `-ApplyOnce` parameter when needed. For an external JSON file, the module validates the file contents in WinPE.
- `Add-OSDStageTaskbarPins -Pins` accepts the same ordered pin objects. The list replaces the default app pins. Start, Search and Widgets stay unchanged.
- An empty array requests no app pins.
- Calling a command again replaces that entire setting, preserving the other desktop settings. Both share one `DesktopSettings` bundled Script queue entry, with SHA-256-validated script and configuration. No repository, cache synchronization, download or `Expand-Archive` is used.

## Start execution and support

Both Start modes require Windows 11 Pro, Enterprise, Education or IoT Enterprise, build **26100.4770 (24H2 + KB5062660)** or later. Older systems and Home/Server are refused. The target StartMenu.admx must contain the supported file-based Configure Start Pins policy. Both staging and runtime validate compatibility.

SetupComplete writes `%ProgramData%\OSDStage\Configuration\StartPins.json` with the selected Boolean `applyOnce` and enables the native machine policy (`ConfigureStartPins` DWORD and `ConfigureStartPinsJSON` file path). The mapping is verified against the target ADMX. The file deliberately remains outside temporary staging so Windows can initialize future user profiles. There is no Start2.bin copy, fake MDM provider, scheduled task, RunOnce or per-user script.

With the default `applyOnce: true`, Windows applies the list once per user; later user changes persist. With `applyOnce: false`, Windows reapplies the list at each sign-in and resets changes made between sign-ins. This is native Windows policy behavior, not a continuously locked menu. Apps must be installed and registered for their pins to appear; OSDStage does not install a missing app simply because it appears in this list. No automatic verification or correction occurs after sign-in.

### Start policy ownership

Choose one owner for Start pins. If Intune or Group Policy manages the layout, omit the Start command from the deployment. SetupComplete checks for a conflicting local policy or an existing `StartPins.json` that OSDStage does not own and refuses to replace it.

If management takes over after enrollment, a policy refresh can change the effective layout. OSDStage does not restore its settings after a refresh. Check the visible pins after enrollment and again at the next sign-in.

## Taskbar processing and ownership

Taskbar staging requires Windows 11 Pro, Enterprise, Education or IoT Enterprise, build **26100.4770** or later. OSDStage checks the target image and its StartMenu.admx file in WinPE.

OSDStage writes `Windows\OEM\OSDStage\TaskbarLayoutModification.xml` in the offline image. It sets `LockedStartLayout` and `StartLayoutFile` in the target SOFTWARE hive. The XML uses `PinListPlacement="Replace"` and adds `PinGeneration="1"` to each app pin.

Use a freshly applied image. OSDStage checks ownership before replacing the layout and restores the previous files and values if the change fails. `Remove-OSDStageStaging` cannot discard a prepared taskbar layout. Reapply the image to discard it.

## Results and validation

`DesktopSettings-Result.json` records the preparation result and pin count. The [delivery report](delivery-report.md#component-details) shows separate Start menu and Taskbar cards for this single package. For Start, inspect `Mode` (`ApplyOnce` or `ReapplyAtSignIn`) and `ApplyOnce`. For the taskbar, inspect `PinMode` (`Initial`) and `Mode` (`Replace`). `PreparedOffline` confirms that the image was configured. Check the visible layout after sign-in.

The [December x64 checks](testing.md#december-preview-checks) recorded recurring Start configuration on two PCs. A user export matched the selected pins on one PC and differed on the other. On a later x64 run, the selected Calculator pin returned to Start after removal and sign-in.

The existing deployment preflight validates script/configuration integrity and the generated taskbar XML. SetupComplete runs once; no restart is forced and no follow-up correction is scheduled.

Automated coverage uses disposable files/registry hives and mocks for unavailable Windows 11 shell behavior. The end-to-end test executes a prepared taskbar entry through preinstall and the packaged runner, then verifies that tampered payloads are rejected. Native policy writes and rollback are covered separately using disposable registry hives.

The [December x64 validation](testing.md#image-and-taskbar-validation) confirmed that Edge stayed unpinned from the taskbar after signing out and back in. Other device policies can change the layout.

The [combined test script](../Examples/Stage-OSDStageDesktopTest.ps1) requests Settings and Explorer on the taskbar, making unexpected pins visible. Normal first sign-in is sufficient for the initial visual test; no extra reboot is required.

## Reproducing the development test

On a full Windows preparation PC, run `tools/Prepare-OSDStageDesktopTest.ps1 -Revision <40-character commit SHA>`. It discovers exactly one volume labeled OSDCloud, downloads that immutable revision and copies it into a new `TestModules/OSDStage-Desktop-<short SHA>` folder. It does not replace the normal module or reset the cache. Existing test folders are not overwritten. ZIP extraction uses .NET ZipFile.

In WinPE, import `OSDStage.psd1` from that exact test folder and run its `Examples/Stage-OSDStageDesktopTest.ps1` after deployment completes.

## Microsoft references

- [Configure Start layout and applyOnce](https://learn.microsoft.com/windows/configuration/start/layout)
- [Start CSP and Group Policy mapping](https://learn.microsoft.com/windows/client-management/mdm/policy-csp-start#configurestartpins)
- [Taskbar app IDs and replacement layout](https://learn.microsoft.com/windows/configuration/taskbar/pinned-apps)
