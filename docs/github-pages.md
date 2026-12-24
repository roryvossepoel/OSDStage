# GitHub Pages

[Documentation](README.md) · [Inspection and diagnostics](viewer.md)

The site lives in `site/` and builds to `dist/site/`. The PowerShell module stages components in WinPE after Windows has been applied. The web Builder generates PowerShell that the operator reviews and runs on the target PC.

## Website structure

| Destination | Purpose |
| --- | --- |
| Get started | Use a stable Gallery example in WinPE, check staging and locate the final report. |
| [Builder](https://osdstage.com/builder/) | Choose Foundation, Content sources and Components, then review and download the PowerShell script. |
| Documentation | Find guides, the [command reference](commands.md), delivery report, troubleshooting, FAQ and release notes. |
| [Catalog](https://osdstage.com/builder/#/browse) | Browse built-ins, connect an optional repository and open the Builder. The catalog is under Documentation. |

The Builder opens at `/builder/` and the Catalog at `/builder/#/browse`. Both use `site/builder/`. The former `/workspace-preview/` location forwards existing links and preserves query parameters and linked views. The older `site/catalog/` and `site/builders/` routes have separate entry points. Check the current workspace when reviewing changes to the main navigation.

The website and module ship separately. The documentation menu takes its module version from the OSDStage version shown on Get started. Keep that text aligned with the module manifest. Link to the [Gallery package](https://www.powershellgallery.com/packages/OSDStage) for published versions. In a preview build, `OSDSTAGE_DOCS_REF` can pin GitHub guide and example links to the full 40-character source revision. Check [release availability](release-status.md) for the version required by each example.

## Review and publish

1. Open the website pull request and wait for **GitHub Pages / Build and check website** and the normal module CI checks.
2. Download the **OSDStage-Website** artifact to review the generated files with a local HTTP server.
3. In repository **Settings → Pages → Build and deployment**, select **GitHub Actions** as the source.
4. Merge the reviewed pull request. The main-branch website workflow builds and publishes through the `github-pages` environment.
5. Open the URL reported by **Publish website**. Repository/environment protection rules still apply.

Pull requests build an artifact; they do not publish. A manual **GitHub Pages**
workflow run on `main` can rebuild the site after enabling Pages. Changes to
website sources, the builder or bundled metadata also trigger publication.
This workflow does not publish the PowerShell module to the Gallery.

## Build and check locally

From the repository root, with Python 3.9+ and Node.js installed:

```sh
python3 build/build_pages.py
python3 -m unittest discover -s build -p test_pages.py -v
node build/test_catalog.cjs
node build/test_builders.cjs
node --test build/test_workspace.cjs build/test_workspace_code.cjs
node --check site/assets/site.js
node --check site/catalog/app.js
python3 -m http.server 8000 --directory dist/site
```

Open `http://localhost:8000/`. Use an HTTP server rather than opening HTML through
`file://`: the catalog fetches JSON. The generated output is `dist/site` and is
not committed. The builder copies the current `metadata/builtins.json` and its
icons into the site, and rewrites icon URLs to those local assets.

The Python checks cover markup, relative links, anchors, documentation links and bundled icons. Node checks cover metadata validation, repository selection and generated scripts. With Playwright and Chromium installed as in the [Pages workflow](../.github/workflows/pages.yml), run `node build/test_workspace_browser.cjs` and `node build/test_personalization_browser.cjs` to check the workspace, image selection and fallback permissions in a browser. The module CI also parses the site’s PowerShell examples. These checks do not install packages.

## Catalog behavior

The browser reads bundled built-in metadata. For a [custom repository](repository.md#use-a-repository-in-the-builder) it fetches the schema 2 catalog and referenced manifests over HTTPS, with credentials omitted. All hosts need to allow cross-origin requests from the site. A connection error can indicate a browser restriction or timeout. Verify WinPE access separately.

The workspace checks a maximum of 500 catalog IDs and 1,000 architecture variants, with a 5 MiB limit per JSON file. It checks IDs, aliases, architecture, package type and payload metadata. The browser never downloads the ZIP to check its contents. Use [PowerShell availability checks](repository-availability.md) and the deployment preflight before reboot.

### Save catalog validation results

After checking a catalog, choose **Download report** to save JSON or **Copy summary** for a short text summary. Both actions are also available in the connected Catalog. You can inspect a completed metadata scan before adding anything to a deployment.

Results include the scan time, counts and metadata findings. The JSON uses entry and variant numbers in catalog order, starting at 1. This keeps private package names, source addresses and access tokens out of the report. An unchecked variant needs further investigation. These results cover metadata only. Use `Test-OSDStageRepository` and `Test-OSDStagePackage` to validate the actual packages.

## Content maintenance

- Keep command examples explicit about the environment. Separate the preparation PC, target WinPE and installed Windows.
- Keep primary links relative. Check that external documentation links point to the intended source revision.
- Review keyboard navigation, focused controls, code copying and responsive layouts in both color themes.
- Keep the [source register](sources.md) in GitHub as the shared reference.

[Back to documentation](README.md)
