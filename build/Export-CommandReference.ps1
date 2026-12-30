#requires -Version 7.0
using namespace System.Management.Automation.Language

# Build static reference data without importing OSDStage or invoking its examples.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$manifest = Import-PowerShellDataFile -LiteralPath (Join-Path $root 'OSDStage.psd1')
$help = Import-PowerShellDataFile -LiteralPath (Join-Path $root 'help/CommandHelp.psd1')
if ($help.SchemaVersion -ne 2) { throw 'Review the new command help format.' }

# The task index supplies the labels and order. The manifest determines coverage.
$labels = @{}
$index = [ordered]@{}
$category = $null
foreach ($line in Get-Content -LiteralPath (Join-Path $root 'docs/commands.md') -Encoding UTF8) {
    foreach ($link in [regex]::Matches($line, '\[([^\]]+)\]\(#([a-z0-9-]+)\)')) {
        $anchor = $link.Groups[2].Value
        if (!$labels.ContainsKey($anchor)) { $labels[$anchor] = $link.Groups[1].Value }
    }
    if ($line -match '^## (.+)$') {
        $category = $labels[$Matches[1].ToLowerInvariant().Replace(' ', '-')]
    }
    if ($line -match '^\|\s*`([A-Za-z]+-OSDStage\w*)`\s*\|') {
        if (-not $category) { throw "No task group for $line" }
        $index.Add($Matches[1], $category)
    }
}
$exports = @($manifest.FunctionsToExport)
if (!$exports.Count -or !$index.Count -or !$help.Commands.Count) { throw 'Missing command reference inputs.' }
foreach ($source in @{'docs/commands.md' = $index.Keys; 'CommandHelp.psd1' = $help.Commands.Keys}.GetEnumerator()) {
    $diff = Compare-Object $exports @($source.Value) -CaseSensitive
    if ($diff) { throw "$($source.Key) disagrees with FunctionsToExport for $($diff.InputObject -join ', ')." }
}

function Get-ReferenceSignature([string]$Name) {
    $path = Join-Path $root "Public/$Name.ps1"
    $errors = $null
    $tree = [Parser]::ParseFile($path, [ref]$null, [ref]$errors)
    if ($errors) { throw "Invalid source for $Name. $($errors.Message -join ' ')" }
    $fn = $tree.EndBlock.Statements[0]
    if ($tree.EndBlock.Statements.Count -ne 1 -or $fn -isnot [FunctionDefinitionAst] -or
        $fn.Name -cne $Name -or !$fn.Body.ParamBlock -or $fn.Body.DynamicParamBlock) {
        throw "Expected one static function declaration in $path."
    }
    # Let PowerShell resolve the actual parameter sets, including default sets
    # with no dedicated parameter. The temporary function is local and never run.
    Set-Item Function:local:Get-ReferenceStub -Value $fn.Body.GetScriptBlock() -PassThru
}

function Get-ReferenceExamples([string]$Name, $Spec) {
    if (!$Spec.Examples.Count) { throw "No examples for $Name." }
    foreach ($example in $Spec.Examples) {
        if ([string]::IsNullOrWhiteSpace($example.Code) -or [string]::IsNullOrWhiteSpace($example.Remarks)) {
            throw "Incomplete example for $Name."
        }
        $errors = $null
        $ast = [Parser]::ParseInput($example.Code, [ref]$null, [ref]$errors)
        if ($errors) { throw "Invalid example for $Name. $($errors.Message -join ' ')" }
        $calls = $ast.FindAll({param($node) $node -is [CommandAst]}, $true)
        if ($Name -notin @($calls.GetCommandName())) { throw "Example must mention $Name." }
        foreach ($call in $calls) {
            $target = $call.GetCommandName()
            if ($target -notmatch '^[A-Za-z]+-OSDStage') { continue }
            if ($target -notin $exports) { throw "Unknown command $target in example for $Name." }
            foreach ($arg in $call.CommandElements) {
                if ($arg -is [CommandParameterAst] -and !$signatures[$target].Parameters.ContainsKey($arg.ParameterName)) {
                    throw "Unknown parameter $target -$($arg.ParameterName) in example for $Name."
                }
            }
        }
        [ordered]@{code = $example.Code; remarks = $example.Remarks}
    }
}

$signatures = @{}
foreach ($name in $exports) { $signatures[$name] = Get-ReferenceSignature $name }
$help.CommonParameters.WhatIf = 'Preview operations that support ShouldProcess. Read the command description for limitations.'
$help.CommonParameters.Confirm = 'Request confirmation for operations that support ShouldProcess.'
$commands = foreach ($name in $index.Keys) {
    $spec = $help.Commands[$name]
    foreach ($field in 'Synopsis','Description','Environment','Output','Link') {
        if ([string]::IsNullOrWhiteSpace($spec[$field])) { throw "Missing $field for $name." }
    }
    $cmd = $signatures[$name]
    if (!$cmd.ParameterSets.Count) { throw "Cannot resolve the signature of $name." }
    $declared = [ordered]@{}
    foreach ($p in $cmd.ScriptBlock.Ast.ParamBlock.Parameters) { $declared.Add($p.Name.VariablePath.UserPath, $p) }
    foreach ($control in 'WhatIf','Confirm') {
        if ($cmd.Parameters.ContainsKey($control)) { $declared.Add($control, $null) }
    }
    foreach ($key in $spec.Parameters.Keys) {
        if (!$declared.Contains($key)) { throw "Unknown help parameter $name -$key." }
    }
    $parameters = foreach ($key in $declared.Keys) {
        $p = $declared[$key]
        $meta = $cmd.Parameters[$key]
        $text = if ($spec.Parameters -and $spec.Parameters.ContainsKey($key)) {
            $spec.Parameters[$key]
        } else { $help.CommonParameters[$key] }
        if ([string]::IsNullOrWhiteSpace($text)) { throw "Missing help for $name -$key." }
        $type = if (!$p) { 'switch' } else { ($p.Attributes | Where-Object { $_ -is [TypeConstraintAst] }).TypeName.FullName }
        $range = $p.Attributes | Where-Object { $_.TypeName.Name -eq 'ValidateRange' }
        $allowed = $meta.Attributes | Where-Object { $_ -is [System.Management.Automation.ValidateSetAttribute] }
        $pattern = $meta.Attributes | Where-Object { $_ -is [System.Management.Automation.ValidatePatternAttribute] }
        [ordered]@{
            name = $key
            type = $type
            description = $text.Replace(' Allowed values and source defaults are included below.', '')
            default = $p.DefaultValue.Extent.Text
            values = @(if ($allowed) { $allowed.ValidValues })
            range = @(if ($range) { $range.PositionalArguments.Extent.Text })
            pattern = $pattern.RegexPattern
            aliases = @($meta.Aliases)
        }
    }
    $sets = foreach ($set in $cmd.ParameterSets) {
        $members = foreach ($member in $set.Parameters) {
            if ($declared.Contains($member.Name)) {
                [ordered]@{name = $member.Name; required = $member.IsMandatory}
            }
        }
        [ordered]@{
            name = if ($set.Name -eq '__AllParameterSets') { '' } else { $set.Name }
            parameters = @($members)
        }
    }
    [ordered]@{
        name = $name
        category = $index[$name]
        synopsis = $spec.Synopsis
        description = $spec.Description.Replace(' Physical acceptance of this candidate remains required.', '')
        environment = $spec.Environment.Replace('after Windows image app and before first boot', 'after applying Windows and before first boot')
        output = $spec.Output
        link = $spec.Link
        examples = @(Get-ReferenceExamples $name $spec)
        parameters = @($parameters)
        sets = @($sets)
    }
}
$out = New-Item -ItemType Directory -Path (Join-Path $root 'dist') -Force
[ordered]@{version = $manifest.ModuleVersion; commands = @($commands)} |
    ConvertTo-Json -Depth 10 | Set-Content -LiteralPath (Join-Path $out.FullName 'command-reference.json') -Encoding utf8NoBOM
Write-Host "Verified $($commands.Count) commands and $($commands.examples.Count) examples."
