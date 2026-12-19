# Inspection and diagnostics

[Documentation](README.md) · [Getting started](getting-started.md) · [Maintenance](maintenance.md)

Use PowerShell to inspect staging and cache state. The [delivery report](delivery-report.md) provides offline HTML and JSON results on the deployed PC. No separate Windows viewer is required.

## Staging before reboot

In WinPE, inspect the prepared deployment after the Add commands finish:

```powershell
Test-OSDStageDeployment -ThrowOnFailure |
    Format-List Valid, OfflineReady, NetworkRequired, PackageCount, WindowsPath
```

This checks prepared state, not installation success. Use `-RequireOfflineReady` for a deliberately disconnected deployment. To read exact package order and settings, inspect `Windows/Temp/OSDStage/DeviceManifest.json` on the target Windows volume.

## Cache and available packages

```powershell
Get-OSDStage -Offline
Get-OSDStageCache | Format-List *
Get-OSDStageCacheHealth -Offline | Format-List *
```

These commands inspect state; the Add and Sync commands modify deployment or cache content. `Get-OSDStage -Offline` skips repository lookup, not deployment networking. On full Windows, opt in to supported signature and version inspection:

```powershell
Get-OSDStageCache -ResolveVersions -VerifySignatures |
    Select-Object Id, Version, Valid, SignatureStatus, SignatureScope
```

Cache validity and publisher trust are separate results. Certificate validation can need network access; Windows trust inspection is unavailable in WinPE. See [built-in acquisition](built-in-acquisition.md).

## Remove pending staging

In WinPE, preview removing a package from an existing offline target:

```powershell
Remove-OSDStageStaging -Name MicrosoftTeams -WindowsPath 'C:\' -WhatIf
```

Choose the actual target volume. This command removes pending staging, not installed software or USB cache. Full Windows requires `-TestMode` and uses only the existing isolated TEMP test folder.

## Logs and results

After SetupComplete, use [delivery reports](delivery-report.md), `Get-OSDStageDeploymentResult`, or the original JSON results. Default logs are under `%ProgramData%/OSDStage/Logs`; cache logs are under `OSDStage/Logs` on the cache volume. Custom paths can be set in session configuration. See [maintenance diagnostics](maintenance.md) for collection.

## Web catalog

The [Catalog preview](https://preview.osdstage.com/workspace-preview/index.html#/browse) lists built-in components and lets you connect a schema 2 repository. It checks metadata in the browser. Local cache inspection, payload verification and staging run separately in PowerShell. See [repository checks](repository.md#use-a-repository-in-the-builder).
