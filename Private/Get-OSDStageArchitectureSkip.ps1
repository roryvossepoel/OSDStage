# Only an unambiguous, validated App or Script for the opposite architecture
# can be omitted. Everything else goes through the normal strict resolver.
function Get-OSDStageArchitectureSkip {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][AllowEmptyCollection()][object[]]$Package,
        [Parameter(Mandatory)][ValidateSet('x64','arm64')][string]$Architecture,
        [Parameter(Mandatory)][string]$RequestedName
    )

    if ($Package.Count -ne 1) { return }
    $entry = $Package[0]
    $opposite = if ($Architecture -eq 'arm64') { 'x64' } else { 'arm64' }
    if ($entry.Architecture -isnot [string] -or $entry.Architecture -ne $opposite -or
        $entry.PackageType -isnot [string] -or $entry.PackageType -notin @('App','Script') -or
        $entry.Version -isnot [string] -or [string]::IsNullOrWhiteSpace($entry.Version)) { return }
    Assert-OSDStageRepositorySelection -Name $entry.Id

    [pscustomobject]@{
        Id = [string]$entry.Id
        RequestedName = $RequestedName
        PackageType = [string]$entry.PackageType
        TargetArchitecture = $Architecture
        AvailableArchitectures = @($opposite)
        Status = 'Skipped'
        Reason = 'UnsupportedArchitecture'
    }
}
