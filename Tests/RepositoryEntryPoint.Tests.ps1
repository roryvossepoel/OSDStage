Describe 'Repository package entry point during deployment validation (issue 253)' {
    BeforeAll {
        $moduleRoot = Split-Path $PSScriptRoot -Parent
        Import-Module (Join-Path $moduleRoot 'OSDStage.psd1') -Force -ErrorAction Stop
        Add-Type -AssemblyName System.IO.Compression -ErrorAction Stop
        Add-Type -AssemblyName System.IO.Compression.FileSystem -ErrorAction Stop
        $target = Join-Path $TestDrive 'WindowsTarget'
        $stage = Join-Path $target 'Windows\Temp\OSDStage'
        $packageRoot = Join-Path $stage 'Packages\RunHiddenConsole'
        New-Item -ItemType Directory -Path $packageRoot -Force | Out-Null
        & (Get-Module OSDStage) { param($Path) Add-OSDStageSetupComplete -WindowsPath $Path } $target
        $archive = Join-Path $packageRoot 'Package.zip'
    }

    It 'validates <Kind> with <Layout> in normal and throwing mode' -TestCases @(
        @{ Kind='App';    Layout='Valid';     Expected=$true }
        @{ Kind='Script'; Layout='Valid';     Expected=$true }
        @{ Kind='App';    Layout='CmdOnly';   Expected=$false }
        @{ Kind='Script'; Layout='CmdOnly';   Expected=$false }
        @{ Kind='App';    Layout='Misplaced'; Expected=$false }
        @{ Kind='Script'; Layout='Folder';    Expected=$false }
        @{ Kind='App';    Layout='Windows';   Expected=$true }
        @{ Kind='App';    Layout='BadHash';   Expected=$false }
        @{ Kind='App';    Layout='Unreadable';Expected=$false }
        @{ Kind='Font';   Layout='Font';      Expected=$true }
        @{ Kind='Driver'; Layout='Driver';    Expected=$true }
    ) {
        param($Kind,$Layout,$Expected)
        $entryName = switch ($Layout) {
            'Valid'     { 'Package/Install.ps1' }
            'Windows'   { 'package\INSTALL.PS1' }
            'Misplaced' { 'Package/Tools/Install.ps1' }
            'Folder'    { 'Package/Install.ps1/' }
            'Font'      { 'Package/Font.ttf' }
            'Driver'    { 'Package/Driver.inf' }
            default     { 'Package/Install.cmd' }
        }
        if (Test-Path -LiteralPath $archive) { Remove-Item -LiteralPath $archive -Force }
        if ($Layout -eq 'Unreadable') {
            Set-Content -LiteralPath $archive -Value 'Not a ZIP' -Encoding ASCII
        } else {
            $zip = [IO.Compression.ZipFile]::Open($archive,[IO.Compression.ZipArchiveMode]::Create)
            try {
                $entry = $zip.CreateEntry($entryName)
                if ($Layout -ne 'Folder') {
                    $writer = [IO.StreamWriter]::new($entry.Open())
                    try { $writer.Write('# Test fixture') } finally { $writer.Dispose() }
                }
            } finally { $zip.Dispose() }
        }
        $hash = (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash
        if ($Layout -eq 'BadHash') { $hash = '0' * 64 }
        @{
            SchemaVersion = 2
            DeploymentId = [guid]::NewGuid().Guid
            Runtime = @{
                CleanupMode='OnSuccess'; CacheVolumeLabel='OSDCloud'
                LogPath='%ProgramData%\OSDStage\Logs\Runtime.log'
                ResultPath='%ProgramData%\OSDStage\Results\Latest.json'
            }
            Packages = @(@{
                Id='RunHiddenConsole'; Source='Repository'; Type='RepositoryPackage'; PackageType=$Kind
                Architecture='x64'; Version='1.0.0'; Payload=@{ Sha256=$hash }
            })
        } | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath (Join-Path $stage 'DeviceManifest.json') -Encoding UTF8
        $result = Test-OSDStageDeployment -WindowsPath $target
        $result.Valid | Should -Be $Expected
        $result.Packages[0].IntegrityValid | Should -Be ($Layout -ne 'BadHash')
        $result.Packages[0].PayloadReady | Should -Be $Expected
        $result.OfflineReady | Should -Be $Expected
        if ($Expected) {
            (Test-OSDStageDeployment -WindowsPath $target -ThrowOnFailure).Valid | Should -BeTrue
        } else {
            $reason = switch ($Layout) {
                'BadHash'    { 'SHA-256' }
                'Unreadable' { 'read' }
                default      { 'Package\Install.ps1' }
            }
            $result.Packages[0].Detail | Should -Match ([regex]::Escape($reason))
            if ($Layout -eq 'BadHash') { $result.Packages[0].Detail | Should -Not -Match 'Install\.ps1' }
            { Test-OSDStageDeployment -WindowsPath $target -ThrowOnFailure } | Should -Throw "*RunHiddenConsole*$reason*"
        }
        Test-Path -LiteralPath (Join-Path $packageRoot 'Package') | Should -BeFalse
    }
}
