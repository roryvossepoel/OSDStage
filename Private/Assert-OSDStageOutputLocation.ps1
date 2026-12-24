# Compare Windows paths without resolving PSDrives or expanding WinPE's environment.
function ConvertTo-OSDStageOutputKey {
    param([Parameter(Mandatory)][string]$Path)
    $value = $Path.Trim().Replace('/','\')
    $prefix = ''
    if ($value -match '^(\\\\[^\\]+\\[^\\]+|[a-z]:|%[^%\\]+%)(?:\\|$)') {
        $prefix = $Matches[1]
        $value = $value.Substring($prefix.Length)
    }
    $parts = [Collections.Generic.List[string]]::new()
    foreach ($segment in $value.Split('\')) {
        $part = $segment.TrimEnd(' ')
        if (!$part -or $part -eq '.') { continue }
        if ($part -eq '..') {
            if ($parts.Count -and $parts[$parts.Count - 1] -ne '..') { $parts.RemoveAt($parts.Count - 1) }
            elseif ($prefix -like '%*%' -and $prefix -ne '%SystemDrive%') { $parts.Add($part) }
        }
        else { $parts.Add($part.TrimEnd('.')) }
    }
    $prefix + '\' + ($parts -join '\')
}

function Assert-OSDStageOutputLocation {
    param([Parameter(Mandatory)]$Runtime)
    if ($Runtime.CleanupMode -ne 'OnSuccess') { return }
    foreach ($name in 'LogPath','ResultPath') {
        # The target drive letter may differ between WinPE and first boot.
        $path = [string]$Runtime.$name
        $candidate = $path.Replace('/','\') -replace '^(%windir%|%systemroot%)(?=\\)', '%SystemDrive%\Windows'
        $candidate = $candidate -replace '^%(temp|tmp)%(?=\\)', '%SystemDrive%\Windows\Temp'
        $candidate = $candidate -replace '^%(ProgramData|ALLUSERSPROFILE)%(?=\\)', '%SystemDrive%\ProgramData'
        if ((ConvertTo-OSDStageOutputKey -Path $candidate) -match '^(?:[a-z]:|%SystemDrive%)?\\Windows\\Temp\\OSDStage(?:\\|$)') {
            throw "$name must be outside the OSDStage staging directory when CleanupMode is OnSuccess. Choose a persistent location before staging."
        }
    }
}

# Check before any Add command copies a payload, edits a manifest or stages SetupComplete.
# Inspection and removal must remain available even if the session has different settings.
function Resolve-OSDStageStagingTarget {
    [CmdletBinding()]
    param([string]$WindowsPath)
    $target = Resolve-OSDStageWindowsPath -WindowsPath $WindowsPath
    $manifestPath = Join-Path $target 'Windows\Temp\OSDStage\DeviceManifest.json'
    if (Test-Path -LiteralPath $manifestPath -PathType Leaf) {
        $previous = Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 -ErrorAction Stop | ConvertFrom-Json -ErrorAction Stop
        if ($previous.Runtime.ResultPath -and $previous.Packages) {
            # Components embed the destination directory in their hashed payloads.
            $old = ConvertTo-OSDStageOutputKey -Path $previous.Runtime.ResultPath
            $new = ConvertTo-OSDStageOutputKey -Path (Get-OSDStageConfiguration).ResultPath
            if (($old -replace '\\[^\\]+$','') -ne ($new -replace '\\[^\\]+$','')) {
                throw 'The results directory has changed since staging began. Restore the original results directory or restage the deployment with the new directory.'
            }
        }
    }
    $target
}
