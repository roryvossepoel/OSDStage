# Releasing OSDStage

[Documentation](README.md) · [Getting started](getting-started.md) · [Release availability](release-status.md)

OSDStage uses GitHub Actions for validation and PowerShell Gallery publishing. See [release availability](release-status.md) for the distinction between the package, local test build and next release.

## Preparing 1.1.0

- Verify the local candidate with `./build/Get-ReleaseVersion.ps1 -ExpectedVersion 1.1.0-rc1`. Check [image and taskbar validation](testing.md#image-and-taskbar-validation) for evidence and outstanding hardware scenarios. Keep earlier records on their tested versions.
- For the final release build, set `ModuleVersion` to `1.1.0`, remove `Prerelease`, update the manifest release notes and change the draft heading to exactly `## 1.1.0`. Verify with `./build/Get-ReleaseVersion.ps1 -ExpectedVersion 1.1.0`. Rebuild and validate the final package.
- Keep the stable Gallery link on the published version until the new package is verified. For the public site, confirm the Builder and Catalog routes, replace preview links across the documentation with their public equivalents and remove the upcoming section and its shortcuts. Check the menu, the Builder version guidance and Get started against the actual Gallery package.
- Recheck exported scripts with the released module. Compare the image commands, initial taskbar, Start modes and driver class exclusions and the installer architecture and runtime variants with the [command reference](commands.md). Verify the release history link and [release availability](release-status.md).

## Public descriptions

The module description and Gallery tags live in `OSDStage.psd1`. Align their wording with the README when preparing the next module release. Updates reach the Gallery with that new version; an existing release is not republished in place. Documentation can be merged without publishing. The release workflow is manual-only; changing the manifest or merging a PR does not start a release.

Use this concise description for the GitHub repository's **About** field:

> PowerShell module for staging apps, settings and updates in WinPE after Windows has been applied, ready for SetupComplete before OOBE.

Keep the README focused on the first successful deployment. Use version-independent installation commands there; retain exact versions in release notes and test evidence. The Downloads badge uses Shields.io to sum Gallery-reported per-version downloads directly, without a workflow or separate branch. It shows `unavailable` rather than an incomplete total when the feed is paginated. See [badge maintenance](../CONTRIBUTING.md#gallery-download-badge).

## Continuous integration

CI runs on pushes to `main` and `preview/platform-navigation`, pull requests and manual dispatch. The [change classifier](../build/ci_changes.py) validates icons and can skip both PowerShell jobs for website-only changes. Full validation covers the following areas.

- Module manifest, PSScriptAnalyzer and the complete Pester suite.
- Documentation syntax, local links and public command/parameter names.
- Distributable module build and packaged `Get-Help` in a fresh process.
- Example catalog metadata.

Both Windows PowerShell 5.1 and PowerShell 7 run independently. Their module artifacts are named `OSDStage-Windows-PowerShell-5.1` and `OSDStage-PowerShell-7`; validation reports are uploaded separately. These jobs do not run physical WinPE deployments.

## Required GitHub secret

PowerShell Gallery publishing uses the repository secret:

```text
PSGALLERY_API_KEY
```

The value must be a valid PowerShell Gallery API key with permission to publish the `OSDStage` package.

## Release process

The version in `OSDStage.psd1` and the corresponding top-level section in `CHANGELOG.md` are prepared in a pull request. The release workflow reads the changelog section and uses it for the GitHub Release notes.

1. Update `ModuleVersion`, optional `PrivateData.PSData.Prerelease`, `ReleaseNotes` and `CHANGELOG.md` together.
2. Run and review CI on the pull request.
3. When approved for production, merge into `main` and verify CI. Changes matching the [Pages workflow](../.github/workflows/pages.yml) publish the website automatically. Module publication requires a separate action.
4. When publication is intended, manually dispatch **Create GitHub Release** from `main`, with `expected_version` matching the complete reviewed version, such as `1.0.0-rc1`.
5. The release workflow validates the current main commit, re-runs the test suite, and creates the immutable `v<version>` tag with version-specific release notes.
6. After successful release creation, the workflow automatically dispatches **Publish PowerShell Gallery**.
7. The publish workflow builds from the immutable tag, runs tests, publishes, downloads the Gallery package, and compares SHA256 hashes against all packaged release files.

Both workflows expose manual dispatch. Starting the release workflow can automatically dispatch Gallery publication after it creates a new release; it is not just a build-only check. A manually dispatched publish requires an already existing matching release tag. A Gallery version is immutable: never attempt to overwrite a published version. Pre-existing versions are treated as explicit conflicts, while a post-push 409 is reconciled only when the published files match the release.

### Preview and GA versions

For example, the first public candidate used `ModuleVersion = '1.0.0'`
and `PrivateData.PSData.Prerelease = 'rc1'`. The shared release-version resolver
produces `1.0.0-rc1` for the changelog section, `expected_version`, Gallery and
immutable tag `v1.0.0-rc1`. GitHub releases with a suffix are marked prerelease
and are not promoted to latest. Creating a GitHub release can also start the Gallery workflow.

Gallery discovery and download verification use `-AllowPrerelease` for a
candidate. PowerShellGet saves its module under the numeric `OSDStage/1.0.0`
folder; the verification compares every built file, including its manifest,
against that downloaded package. This checks the prerelease label as well as
the payload bytes. The read-only maintenance tool's Release mode currently
checks stable releases only; use the publish workflow's verification for RCs.

After a verified RC publication, test installation from Gallery in WinPE and
complete the normal deployment once. The [RC4 Gallery acceptance record](rc4-gallery-acceptance.md)
documents that path on two x64 devices and separates the maintainer's successful
OOBE/sign-in confirmation from the machine-readable execution evidence. Monthly
cumulative Windows/.NET servicing was not offered in those original runs. The
later [PC2 validation](testing.md#pc2-windows-update-and-firmware-validation--12-november-2026)
records November Windows cumulative servicing, drivers and post-restart BIOS
evidence. The [combined 12 November acceptance](testing.md#combined-10-preparation-acceptance--12-november-2026)
adds the pinned development build with successful Reboot/Shutdown final actions,
warm cache, updated reports and cleanup. Separate .NET cumulative servicing and
the remaining architecture/variant limits are still unrecorded; retain these
limits in the GA scope decision.

Before dispatch, confirm main CI is green, the exact version and tag are unused and the repository's `PSGALLERY_API_KEY` can publish OSDStage. Never put the key in code or logs.

### Gallery verification delays

After a push, Gallery search can expose the version before `Save-Module` can
retrieve it. The publish workflow therefore uses the exact-version download as
the readiness check. It tries up to 12 downloads, waits 10 seconds between
failed attempts, and starts each attempt in an empty verification directory.
The total duration also includes the individual Gallery request durations.

Only retrieval is retried; `Publish-Module` is called once. A downloaded package
with a missing file or a different SHA256 hash fails immediately. Exhausting the
download attempts leaves the workflow failed and explicitly unverified, even if
the push succeeded. No content mismatch is accepted as a propagation delay.

A failed verification does not prove that publication failed. Check whether the
exact version is available and compare it to the tagged build before taking
further action. Do not republish or retag an existing version; the pre-existing
version guard still rejects that operation. This workflow-only change does not
publish a new module version or alter an already completed workflow run.

No `main` push triggers release creation, including a manifest version change. The module release requires an explicit dispatch. Check for an existing `v<version>` tag before dispatch. Never overwrite or move a tag.

## Release documentation checklist

- Update version, changelog, and manifest release notes before tagging
- Confirm release notes describe behavior changes and compatibility restrictions
- Confirm Pester and GitHub CI pass
- Verify GitHub Release notes and PowerShell Gallery publication
- Record published-package WinPE/SetupComplete acceptance, subsequent operator checks and remaining field-coverage limits
- Keep examples and public metadata aligned with the exported parameters
- Verify the public `metadata/builtins.json` (`SchemaVersion: 2`) has entries for new apps with correct exported commands, cache paths and public icons
- When a viewer reads the JSON from `main`, verify both JSON and icon assets after merge; do not break the schema without updating consumers
- Distinguish supported architectures from field-validated architectures

For a reusable read-only check of an existing release, use the [maintenance tool](maintenance.md#check-a-published-release). It reports workflow status and exact Gallery visibility without publishing or downloading packages.

## Local validation

The same validation used by CI can be run locally:

```powershell
./build/Test-Module.ps1
```

Requirements:

```powershell
Install-Module Pester -RequiredVersion 6.2.0 -Scope CurrentUser -Force -SkipPublisherCheck
Install-Module PSScriptAnalyzer -Scope CurrentUser -Force
```

Build the distributable module without publishing it:

```powershell
./build/Build-Module.ps1
```

The default output is:

```text
dist/OSDStage
```

That directory is the exact module directory supplied to `Publish-Module`.

## Safety

The CI workflow never publishes a package.

The PowerShell Gallery API key is only exposed to the publish job through the GitHub Actions secret. Normal CI never has access to the Gallery publishing step.
