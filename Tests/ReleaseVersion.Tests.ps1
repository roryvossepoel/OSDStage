Describe 'Release identity' {
    BeforeAll {
        $script:root = Split-Path $PSScriptRoot -Parent
        $script:resolver = Join-Path $script:root 'build/Get-ReleaseVersion.ps1'
    }
    It 'resolves the current source manifest consistently' {
        $manifest = Import-PowerShellDataFile -LiteralPath (Join-Path $script:root 'OSDStage.psd1')
        $numeric = [string]$manifest.ModuleVersion
        $label = [string]$manifest.PrivateData.PSData.Prerelease
        $expected = if ($label) { "$numeric-$label" } else { $numeric }
        $result = & $script:resolver -ExpectedVersion $expected
        $result.ModuleVersion | Should -Be $numeric
        $result.Version | Should -Be $expected
        $result.Tag | Should -Be "v$expected"
        $result.IsPrerelease | Should -Be ([bool]$label)
    }
    It 'resolves stable release manifests consistently' {
        $path = Join-Path $TestDrive 'stable.psd1'
        Set-Content $path "@{ModuleVersion='1.0.0';PrivateData=@{PSData=@{}}}"
        $result = & $script:resolver -ManifestPath $path -ExpectedVersion '1.0.0'
        $result.ModuleVersion | Should -Be '1.0.0'
        $result.Version | Should -Be '1.0.0'
        $result.Tag | Should -Be 'v1.0.0'
        $result.IsPrerelease | Should -BeFalse
    }
    It 'still resolves prerelease manifests with a suffix' {
        $path = Join-Path $TestDrive 'candidate.psd1'
        Set-Content $path "@{ModuleVersion='1.0.0';PrivateData=@{PSData=@{Prerelease='rc4'}}}"
        $result = & $script:resolver -ManifestPath $path -ExpectedVersion '1.0.0-rc4'
        $result.Tag | Should -Be 'v1.0.0-rc4'
        $result.IsPrerelease | Should -BeTrue
    }
    It 'rejects the wrong channel or candidate' {
        $path = Join-Path $TestDrive 'expected.psd1'
        Set-Content $path "@{ModuleVersion='1.0.0';PrivateData=@{PSData=@{Prerelease='rc4'}}}"
        { & $script:resolver -ManifestPath $path -ExpectedVersion '1.0.0' } | Should -Throw '*does not match*'
        { & $script:resolver -ManifestPath $path -ExpectedVersion '1.0.0-rc1' } | Should -Throw '*does not match*'
        { & $script:resolver -ManifestPath $path -ExpectedVersion '1.0.1-rc4' } | Should -Throw '*does not match*'
    }
    It 'rejects invalid prerelease manifests' -ForEach @(
        @{ Version='1.0.0.0'; Label='rc1' },
        @{ Version='1.0.0'; Label='rc.1' },
        @{ Version='1.0.0'; Label='rc+1' }
    ) {
        $path = Join-Path $TestDrive 'invalid.psd1'
        Set-Content $path "@{ModuleVersion='$Version';PrivateData=@{PSData=@{Prerelease='$Label'}}}"
        { & $script:resolver -ManifestPath $path } | Should -Throw '*Prerelease requires*'
    }
    It 'prepares the GitHub release for <Version> with the right notes and channel' -ForEach @(
        @{ Version = '1.0.0-rc1'; IsCandidate = $true }
        @{ Version = '1.1.0'; IsCandidate = $false }
    ) {
        $workflow = Get-Content (Join-Path $script:root '.github/workflows/release.yml') -Raw
        $step = $workflow.Substring($workflow.IndexOf('      - name: Create GitHub release'))
        $step = ($step -split '\r?\n      - name:')[0]
        $source = $step.Substring($step.IndexOf('        run: |') + '        run: |'.Length)
        $source = ($source -split '\r?\n' | ForEach-Object { $_ -replace '^          ', '' }) -join "`n"
        function gh { $script:ghArgs = @($args); $global:LASTEXITCODE = 0 }
        $previous = @{}
        foreach ($key in @('TAG','RELEASE_VERSION','TAG_EXISTS','IS_PRERELEASE','RUNNER_TEMP','GITHUB_REPOSITORY','GITHUB_SHA')) {
            $previous[$key] = [Environment]::GetEnvironmentVariable($key)
        }
        try {
            $env:TAG="v$Version"; $env:RELEASE_VERSION=$Version
            $env:TAG_EXISTS='false'; $env:IS_PRERELEASE=$IsCandidate.ToString().ToLowerInvariant()
            $env:RUNNER_TEMP=$TestDrive; $env:GITHUB_REPOSITORY='fixture/repository'; $env:GITHUB_SHA='fixture'
            Push-Location $script:root
            try { & ([scriptblock]::Create($source)) } finally { Pop-Location }
            $script:ghArgs | Should -Contain "v$Version"
            $notes = Get-Content (Join-Path $TestDrive 'release-notes.md') -Raw -Encoding UTF8
            if ($IsCandidate) {
                $script:ghArgs | Should -Contain '--prerelease'
                $script:ghArgs | Should -Contain '--latest=false'
                $notes | Should -Match 'Not a GA release'
            }
            else {
                $script:ghArgs | Should -Not -Contain '--prerelease'
                $script:ghArgs | Should -Not -Contain '--latest=false'
                $script:ghArgs | Should -Contain '--target'
                $script:ghArgs | Should -Contain 'fixture'
                $notes | Should -Match '^# OSDStage v1\.1\.0\r?\n'
                $notes | Should -Match 'Windows 11 24H2'
                $notes | Should -Match 'manual recovery'
                $notes | Should -Not -Match '(?m)^## '
            }
        }
        finally { foreach ($key in $previous.Keys) { [Environment]::SetEnvironmentVariable($key,$previous[$key]) } }
    }
}
