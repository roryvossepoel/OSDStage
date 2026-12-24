Describe 'Image repository packages and personalization' {
    It 'passes <Check> in the current PowerShell edition' -ForEach @(
        @{ Check = 'Test-OSDStageImagePackage.ps1' }
        @{ Check = 'Test-OSDStagePersonalization.ps1' }
        @{ Check = 'Test-OSDStageImageIntegration.ps1' }
    ) {
        # Isolate test providers, environment changes and expected child process failures.
        $engine = (Get-Process -Id $PID).Path
        $file = Join-Path (Split-Path -Parent $PSScriptRoot) "tools/$Check"
        $output = & $engine -NoLogo -NoProfile -NonInteractive -File $file 2>&1
        $LASTEXITCODE | Should -Be 0 -Because ($output -join [Environment]::NewLine)
    }
}
