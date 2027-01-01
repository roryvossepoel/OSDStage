# Check repository selections before staging

[Documentation](README.md) · [Online staging](../Examples/WinPE-Online.md)

The [Builder](https://osdstage.com/builder/) includes this check in the generated script for a selection with repository packages. It checks all requested repository IDs together before staging. Browser metadata validation and WinPE availability are separate checks. See [release availability](release-status.md).

For a launcher, use [Stage-OSDStage.ps1](../Examples/Stage-OSDStage.ps1) with
`-RepositoryApp` and `-CatalogUri`. It automatically runs this check before its
first built-in and uses the same complete selection for repository staging. Use
`-ModulePath` to test a pinned local checkout. See the
[launcher integration](../Examples/Launcher-Integration.md) for the exit-code gate.
The direct API below is for custom runners.

Run `Test-OSDStageRepositoryAvailability` **before the first Add command**, including built-in Add commands. It checks all requested repository IDs and declared aliases, selected package manifests and host-compatible architecture. It does not download installers, refresh cache, stage content or alter SetupComplete.

In WinPE after applying Windows, import the intended module. Replace the sample catalog URL, IDs and Windows drive below. Use the same selection for checking and staging.

```powershell
$ErrorActionPreference = 'Stop'
$RepositoryIds = @('ExampleApp', 'ExampleScript') # Replace with IDs from your catalog.
Set-OSDStageConfiguration -CatalogUri 'https://example.invalid/osdstage/catalog.json'

Test-OSDStageRepositoryAvailability -Name $RepositoryIds -WindowsPath 'C:\' -ThrowOnFailure

Add-OSDStageGoogleChromeEnterprise -WindowsPath 'C:\'
Add-OSDStage -Name $RepositoryIds -WindowsPath 'C:\'
Test-OSDStageDeployment -WindowsPath 'C:\' -ThrowOnFailure
```

The first check prevents a missing final repository item from being discovered only after earlier built-ins have been staged. The final deployment check still validates the actual staged queue. Independent Add calls cannot know what a later script line will request; the preflight must receive the complete selection and run before those calls. This does not make arbitrary staging scripts transactional.

After staging, `Test-OSDStageDeployment` verifies the archive hash and checks the ZIP directory for `Package/Install.ps1` in each repository App or Script. It uses the staged copy without downloading it again or running its contents. If the script is missing, `Valid` is false and the error identifies the package and expected path. A package containing only `Package/Install.cmd` fails this check even if its hash matches. Fix the source, rebuild the package and stage it again before rebooting.

For cached-only staging, use `-SkipCacheRefresh` on both the availability check and repository Add calls. If no USB cache is found, an explicit `-WindowsPath` lets the check inspect the existing target-local `Windows\Temp\OSDStage\RepositoryCache`. It does not create that directory.

Without `-ThrowOnFailure`, inspect `Valid` and `Packages`. Each package contains its requested `Name`, resolved `Id`, `Available`, `Source`, `CatalogStatus`, `CatalogDetail` and `CacheDetail`. `PackageNotFound` distinguishes a missing ID from `CatalogUnavailable`; invalid manifests or incompatible variants report `CatalogPackageUnavailable` with the underlying reason.

With the default `Fail` policy, if any catalog selection fails, **all** requested packages must be available in valid cache, matching the batch fallback of `Add-OSDStage -Name $RepositoryIds`. A mixed selection of an online-only package and a cache-only package therefore fails this conservative check. No stale or corrupted cache is accepted merely because the directory exists. A valid fallback is allowed even when the catalog is unreachable or no longer lists the package.

This is a point-in-time metadata and cache check. It does not prove that a later archive download will succeed, freeze a changing catalog, or validate future installer behavior. Built-in packages are outside this repository-only check and may still acquire their payloads during full-Windows PreInstall. Use `Test-OSDStageDeployment -RequireOfflineReady` after staging when the entire deployment must work offline.

## Optional architecture exclusions in WinPE

The default `Fail` policy requires a compatible variant for each selected ID.
Use `Skip` to reuse an app list across ARM64 and x64 devices when some apps
are optional. This session setting applies to **every repository App and Script**
in the selection. Keep `Fail` for required software. Set the option after
importing the local preview module and before running preflight or any Add command.

```powershell
Set-OSDStageConfiguration -RepositoryArchitectureMismatchAction Skip
$plan = Test-OSDStageRepositoryAvailability -Name $RepositoryIds -WindowsPath 'C:\' -ThrowOnFailure
$plan.SkippedRepositoryPackages | Format-Table Id, TargetArchitecture, AvailableArchitectures, Reason
Add-OSDStage -Name $RepositoryIds -WindowsPath 'C:\'
Test-OSDStageDeployment -WindowsPath 'C:\' -ThrowOnFailure
```

The example launcher accepts the same parameter with `-ModulePath`. In the
Builder, select **Local module** and connect a catalog in **Content sources**.
A module without this parameter cannot run a script requesting `Skip`.

- WinPE prefers an exact architecture, followed by `any`. A validated x64-only
  App or Script on ARM64, or an ARM64-only one on x64, may be skipped. An
  excluded online archive is never downloaded or inspected. Built-ins, fonts,
  drivers, certificates, wallpaper, lock screens and repository synchronization
  keep their own rules.
- With `Skip`, a reachable catalog is authoritative. Missing IDs, ambiguous
  variants, invalid manifests, failed downloads and hash mismatches still block
  staging. Stale cache entries cannot override those errors. If the catalog
  cannot be reached, no URI is configured, or `-SkipCacheRefresh` is used,
  every requested ID must be present in the cache and pass integrity checks.
  A cached app excluded by architecture must also contain `Package/Install.ps1`.
- Check `Skipped` and `Reason` on individual rows. A skipped row has
  `Available = $false`. A plan with only compatible and skipped entries is
  valid. `SkippedCount` counts distinct canonical IDs including aliases.
- `Add-OSDStage` warns for each exclusion and returns only staged packages.
  `Test-OSDStageDeployment` lists `SkippedRepositoryPackages` and
  `SkippedRepositoryPackageCount` separately from `PackageCount`. With only
  exclusions, OSDStage stages the reporting runtime and an empty queue.
  An empty queue without valid exclusions still fails deployment validation.
- Inspect `Latest.json` or the Delivery Report to see the reason and the target
  and available architectures. These exclusions are outside the execution
  queue and recovery does not retry them. Set the option back to `Fail`
  before staging required packages in the same session.

## Regression coverage

`Tests/LauncherAvailability.Tests.ps1` executes the launcher in a child process
with the real availability check and cache-integrity helpers. The environment,
catalog transport and staging commands are isolated fixtures. A missing final
`NotepadPlusPlus` selection must report all missing IDs, exit nonzero before any
of the five built-ins or repository staging runs, and preserve the target file
hashes, including existing SetupComplete and deployment manifests. Further cases
cover online metadata, valid offline cache, corrupted cache and cached-only mode.
The isolated tests do not establish physical acceptance for every repository, device or architecture. See [release availability](release-status.md) for the recorded acceptance and remaining limits.
