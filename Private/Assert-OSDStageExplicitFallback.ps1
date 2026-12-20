function Assert-OSDStageExplicitFallback {
    param([Parameter(Mandatory)][string]$Command)

    # PowerShell adds active profile defaults to PSBoundParameters. Decline
    # matching defaults rather than mistaking them for an operator's opt-in.
    $sources = @($PSDefaultParameterValues, $global:PSDefaultParameterValues)
    foreach ($frame in (Get-PSCallStack)) {
        $pref = $frame.GetFrameVariables()['PSDefaultParameterValues']
        if ($null -ne $pref) { $sources += @($pref.Value) }
    }
    foreach ($defaults in $sources) {
        if ($null -eq $defaults -or $defaults['Disabled']) { continue }
        foreach ($name in $defaults.Keys) {
            $pair = $name -split ':',2
            if ($pair.Count -ne 2 -or !$defaults[$name]) { continue }
            if ('AllowRegistryFallback' -like $pair[1].Trim() -and
                ($Command -like $pair[0].Trim() -or "OSDStage\$Command" -like $pair[0].Trim())) {
                throw 'Remove AllowRegistryFallback defaults and opt in explicitly for each image.'
            }
        }
    }
}
