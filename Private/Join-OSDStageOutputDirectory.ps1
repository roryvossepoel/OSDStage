function Join-OSDStageOutputDirectory {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][string]$Directory,
        [Parameter(Mandatory)][ValidateSet('Runtime.log','Latest.json')][string]$FileName
    )

    $directoryPath = $Directory.Trim().Replace('/','\')
    # This is a target Windows path. Do not resolve PSDrives, expand target
    # environment variables or inspect/create directories on the staging PC.
    $driveRoot = $directoryPath -match '^[A-Za-z]:\\'
    $variableRoot = $directoryPath -match '^%[^%\\:]+%(?:\\|$)'
    $uncRoot = $directoryPath -match '^\\\\[^\\]+\\[^\\]+(?:\\|$)'
    $tail = if ($driveRoot) { $directoryPath.Substring(2) } else { $directoryPath }
    if ((-not ($driveRoot -or $variableRoot -or $uncRoot)) -or
        $tail -match '[<>:"|?*\x00-\x1f]') {
        throw 'Specify a fully qualified Windows output directory or a directory rooted at a target environment variable (for example %ProgramData%\OSDStage\Logs).'
    }

    $directoryPath.TrimEnd([char]'\') + '\' + $FileName
}
