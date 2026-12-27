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

If any catalog selection fails, **all** requested packages must be available in valid cache, matching the batch fallback of `Add-OSDStage -Name $RepositoryIds`. A mixed selection of an online-only package and a cache-only package therefore fails this conservative check. No stale or corrupted cache is accepted merely because the directory exists. A valid fallback is allowed even when the catalog is unreachable or no longer lists the package.

This is a point-in-time metadata and cache check. It does not prove that a later archive download will succeed, freeze a changing catalog, or validate future installer behavior. Built-in packages are outside this repository-only check and may still acquire their payloads during full-Windows PreInstall. Use `Test-OSDStageDeployment -RequireOfflineReady` after staging when the entire deployment must work offline.

## Regression coverage

`Tests/LauncherAvailability.Tests.ps1` executes the launcher in a child process
with the real availability check and cache-integrity helpers. The environment,
catalog transport and staging commands are isolated fixtures. A missing final
`NotepadPlusPlus` selection must report all missing IDs, exit nonzero before any
of the five built-ins or repository staging runs, and preserve the target file
hashes, including existing SetupComplete and deployment manifests. Further cases
cover online metadata, valid offline cache, corrupted cache and cached-only mode.
The isolated tests do not establish physical acceptance for every repository, device or architecture. See [release availability](release-status.md) for the recorded acceptance and remaining limits.
