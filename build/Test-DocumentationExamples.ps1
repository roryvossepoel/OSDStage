# Parse published examples against the actual public command signatures. Never run the snippets.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$manifest = Import-PowerShellDataFile (Join-Path $root 'OSDStage.psd1')
$common = @('Verbose','Debug','ErrorAction','WarningAction','InformationAction','ProgressAction',
    'ErrorVariable','WarningVariable','InformationVariable','OutVariable','OutBuffer','PipelineVariable','WhatIf','Confirm')
$paths = @('site/get-started.html','site/guides.html','site/faq.html','site/report.html',
    'Examples/WinPE-Online.md','docs/getting-started.md','docs/repository-availability.md')
$count = 0
$checkedCommands = 0
foreach ($relative in $paths) {
    $source = Get-Content -LiteralPath (Join-Path $root $relative) -Raw -Encoding UTF8
    $pattern = if ($relative.EndsWith('.html')) { '(?s)<pre(?:\s[^>]*)?><code>(.*?)</code></pre>' }
        else { '(?s)```powershell\s*\r?\n(.*?)\r?\n```' }
    foreach ($match in [regex]::Matches($source, $pattern)) {
        $snippet = if ($relative.EndsWith('.html')) { [Net.WebUtility]::HtmlDecode($match.Groups[1].Value) } else { $match.Groups[1].Value }
        $tokens = $null; $errors = $null
        $ast = [System.Management.Automation.Language.Parser]::ParseInput($snippet, [ref]$tokens, [ref]$errors)
        if ($errors.Count) { throw ('Invalid PowerShell example in {0}: {1}' -f $relative, ($errors.Message -join '; ')) }
        $count++
        $commands = $ast.FindAll({param($node) $node -is [System.Management.Automation.Language.CommandAst]}, $true)
        foreach ($command in $commands) {
            $name = $command.GetCommandName()
            if ($name -notmatch '^[A-Za-z]+-OSDStage') { continue }
            if ($manifest.FunctionsToExport -notcontains $name) { throw "Non-exported command $name in $relative" }
            $commandPath = Join-Path $root "Public/$name.ps1"
            $tokens = $null; $errors = $null
            $functionAst = [System.Management.Automation.Language.Parser]::ParseFile($commandPath, [ref]$tokens, [ref]$errors)
            if ($errors.Count) { throw "Could not parse $name" }
            $definition = $functionAst.Find({param($node) $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq $name},$true)
            if (-not $definition) { throw "Missing public function $name" }
            $names = @($definition.Body.ParamBlock.Parameters | ForEach-Object {$_.Name.VariablePath.UserPath})
            foreach ($paramAst in $command.CommandElements) {
                if ($paramAst -isnot [System.Management.Automation.Language.CommandParameterAst]) { continue }
                if (@($names + $common) -notcontains $paramAst.ParameterName) {
                    throw "Unknown parameter -$($paramAst.ParameterName) on $name in $relative"
                }
            }
            $checkedCommands++
        }
    }
}
if ($count -lt 20 -or $checkedCommands -lt 20) { throw 'Documentation fixture count unexpectedly low.' }
Write-Host "Parsed $count PowerShell examples and checked $checkedCommands OSDStage command calls without executing any deployment commands."
