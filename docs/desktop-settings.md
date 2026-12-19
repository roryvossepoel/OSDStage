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
Test-OSDStageDeployment -RequireOfflineReady -ThrowOnFailure
```

## Taskbar mode

In the Builder, select **Taskbar** and choose how to apply the selected pins.

| Mode | What OSDStage configures |
| --- | --- |
| **Initial** (default) | Sets the starting layout. Users can remove pins. |
| **Enforced** | Sets the layout and restores removed pins. |

Existing scripts and projects use **Initial**. For **Enforced**, select at least one app and use the local OSDStage 1.0.1-preview6 module. In PowerShell, add `-Mode Enforced` to the taskbar command above.

## Configuration contract

- `Add-OSDStageStartPins -Pins` accepts ordered objects with exactly one `desktopAppId`, `packagedAppId` or `desktopAppLink`. IDs identify installed Windows apps, not OSDStage repository packages. Prefer IDs for international deployments. Literal local .lnk paths with supported Windows environment variables are also accepted. No new shortcuts are created.
- `Add-OSDStageStartPins -JsonPath` accepts an existing exported JSON containing `pinnedList` and optionally `applyOnce: true`. `applyOnce: false`, unknown keys and website secondary tiles are rejected in this first version. The staged data is normalized, so the source file is not needed at execution.
- `Add-OSDStageTaskbarPins -Pins` accepts the same ordered pin objects. The list replaces the default app pins. Start, Search and Widgets stay unchanged.
- An empty array requests no app pins. For the taskbar this requires **Initial**.
- Calling a command again replaces that entire setting, preserving the other desktop settings. Both share one `DesktopSettings` bundled Script queue entry, with SHA-256-validated script and configuration. No repository, cache synchronization, download or `Expand-Archive` is used.

## Start execution and support

One-time Start configuration requires Windows 11 Pro, Enterprise, Education or IoT Enterprise, build **26100.4770 (24H2 + KB5062660)** or later. Older systems and Home/Server are refused. The target StartMenu.admx must contain the supported file-based Configure Start Pins policy. Both staging and runtime validate compatibility.

SetupComplete writes `%ProgramData%\OSDStage\Configuration\StartPins.json` with `applyOnce: true` and enables the native machine policy (`ConfigureStartPins` DWORD and `ConfigureStartPinsJSON` file path). The mapping is verified against the target ADMX. The file deliberately remains outside temporary staging so Windows can initialize future user profiles. There is no Start2.bin copy, fake MDM provider, scheduled task, RunOnce or per-user script.

Windows applies the list when the user signs in. Users can then change their pins. Apps must be installed and registered for their pins to appear; OSDStage does not install a missing app simply because it appears in this list. No automatic verification or correction occurs after sign-in.

## Taskbar processing and ownership

Both modes require Windows 11 Pro, Enterprise, Education or IoT Enterprise, build **26100.4770** or later. OSDStage checks the target image and its StartMenu.admx file in WinPE.

OSDStage writes `Windows\OEM\OSDStage\TaskbarLayoutModification.xml` in the offline image. It sets `LockedStartLayout` and `StartLayoutFile` in the target SOFTWARE hive. Both modes use `PinListPlacement="Replace"`. **Initial** adds `PinGeneration="1"` to each app pin. **Enforced** omits that attribute.

Use a freshly applied image. OSDStage checks ownership before replacing the layout and restores the previous files and values if the change fails. `Remove-OSDStageStaging` cannot discard a prepared taskbar layout. Reapply the image to discard it.

## Results and validation

`DesktopSettings-Result.json` records the preparation result and pin count. The preview module records the taskbar choice in `PinMode` and the layout operation in `Mode` (`Replace`). `PreparedOffline` confirms that the image was configured. Check the visible layout after sign-in.

The existing deployment preflight validates script/configuration integrity and the generated taskbar XML. SetupComplete runs once; no restart is forced and no follow-up correction is scheduled.

Automated coverage uses disposable files/registry hives and mocks for unavailable Windows 11 shell behavior. The end-to-end test executes a prepared taskbar entry through preinstall and the packaged runner, then verifies that tampered payloads are rejected. Native policy writes and rollback are covered separately using disposable registry hives.

The initial layout was tested on hardware with Settings and Explorer. Outlook also appeared. Enforced mode still needs a hardware test.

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
