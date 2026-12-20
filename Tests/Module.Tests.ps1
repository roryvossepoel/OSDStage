Describe 'OSDStage module' {
    BeforeAll {
        $script:moduleRoot = Split-Path -Path $PSScriptRoot -Parent
        $script:manifestPath = Join-Path $script:moduleRoot 'OSDStage.psd1'
        Remove-Module OSDStage -Force -ErrorAction SilentlyContinue
        Import-Module $script:manifestPath -Force
        $manifest = Test-ModuleManifest -Path $script:manifestPath
    }

    It 'has a valid module manifest' {
        $manifest | Should -Not -BeNullOrEmpty
        $manifest.Name | Should -Be 'OSDStage'
    }

    It 'imports successfully' {
        Get-Module OSDStage | Should -Not -BeNullOrEmpty
    }

    It 'exports exactly the functions declared in the manifest' {
        $declared = @((Import-PowerShellDataFile -Path $script:manifestPath).FunctionsToExport | Sort-Object)
        $exported = @(Get-Command -Module OSDStage -CommandType Function | Select-Object -ExpandProperty Name | Sort-Object)
        Compare-Object -ReferenceObject $declared -DifferenceObject $exported | Should -BeNullOrEmpty
    }

    It 'uses the Runtime.log default' {
        $configuration = Get-OSDStageConfiguration
        $configuration.LogPath | Should -Be '%ProgramData%\OSDStage\Logs\Runtime.log'
        $configuration.ResultPath | Should -Be '%ProgramData%\OSDStage\Results\Latest.json'
    }

    It 'uses safe default runtime configuration' {
        $configuration = Get-OSDStageConfiguration
        $configuration.CleanupMode | Should -Be 'OnSuccess'
        $configuration.CacheVolumeLabel | Should -Be 'OSDCloud'
        $configuration.Scope | Should -Be 'Session'
    }
}

Describe 'Windows PowerShell 5.1 module compatibility' {
    It 'avoids unterminated conditional values before the next hashtable key' {
        # PowerShell 7 accepts a newline after an if without else in a hash.
        # Windows PowerShell can consume that newline while looking for else.
        $root = Split-Path -Parent $PSScriptRoot
        $problems = @(
            foreach ($folder in 'Public','Private','Runtime') {
                foreach ($file in Get-ChildItem (Join-Path $root $folder) -Filter '*.ps1' -File -Recurse) {
                    $tokens = $null
                    $parseErrors = $null
                    $tree = [System.Management.Automation.Language.Parser]::ParseFile($file.FullName, [ref]$tokens, [ref]$parseErrors)
                    foreach ($parseError in $parseErrors) { "$($file.Name) $parseError" }
                    foreach ($table in $tree.FindAll({param($n) $n -is [System.Management.Automation.Language.HashtableAst]}, $true)) {
                        $pairs = $table.KeyValuePairs
                        for ($i = 0; $i + 1 -lt $pairs.Count; $i++) {
                            $value = $pairs[$i].Item2
                            if ($value -isnot [System.Management.Automation.Language.IfStatementAst] -or $value.ElseClause) { continue }
                            $start = $value.Extent.EndOffset
                            $length = $pairs[$i+1].Item1.Extent.StartOffset - $start
                            if ($tree.Extent.Text.Substring($start, $length) -notmatch '^\s*;') {
                                "$($file.Name) line $($value.Extent.StartLineNumber) key $($pairs[$i].Item1.Extent.Text)"
                            }
                        }
                    }
                }
            }
        )
        $problems | Should -BeNullOrEmpty
    }
}
