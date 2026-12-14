# Google Chrome Enterprise

[Documentation](README.md) · [Built-in apps](built-in-apps.md) · [Release availability](release-status.md)

**Stage in WinPE after OSDCloud; install during SetupComplete.** Sync examples are optional cache preparation on full Windows.

Google Chrome Enterprise uses Google's official Enterprise MSI directly from Google's download infrastructure. x64 is the default. x86 and native ARM64 are also supported using the matching vendor-hosted Enterprise MSI. ARM64 deployment still requires field validation.

```powershell
# x64 default
Add-OSDStageGoogleChromeEnterprise

# optional x86 or ARM64
Add-OSDStageGoogleChromeEnterprise -Architecture x86
Add-OSDStageGoogleChromeEnterprise -Architecture arm64
```

Cache layout:

```text
BuiltIn\GoogleChromeEnterprise\
├── x64\
│   ├── googlechromestandaloneenterprise64.msi
│   └── CacheInfo.json
├── x86\
│   ├── googlechromestandaloneenterprise.msi
│   └── CacheInfo.json
└── arm64\
    ├── googlechromestandaloneenterprise_arm64.msi
    └── CacheInfo.json
```

Installation uses Windows Installer:

```text
msiexec.exe /i "<vendor-installer>.msi" /qn /norestart
```

## Optional cache preparation

Run the matching Sync command on full Windows; choose the variant used by your deployment:

```powershell
Sync-OSDStageGoogleChromeEnterprise
Sync-OSDStageGoogleChromeEnterprise -Architecture x86
Sync-OSDStageGoogleChromeEnterprise -Architecture arm64
```

[Cache and validation details](built-in-acquisition.md) · [Troubleshooting](faq.md)
