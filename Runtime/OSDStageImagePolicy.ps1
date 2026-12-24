# The offline validation and runtime must agree on the exact image and decision.
function Assert-OSDStageImageSelection {
    param([Parameter(Mandatory)]$Manifest, [Parameter(Mandatory)]$Package)

    $policy = $Package.ImagePolicy
    $deployment = [guid]::Empty
    if ($Package.Source -cne 'Repository' -or $Package.Type -cne 'RepositoryPackage' -or
        $Package.PackageType -isnot [string] -or $Package.PackageType -cnotin @('Wallpaper','LockScreen') -or
        $Package.Id -isnot [string] -or $Package.Id -notmatch '\A[A-Za-z0-9][A-Za-z0-9._-]*\z' -or
        $Package.Id -match '\.\.|\.$|\A(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\.|$)' -or
        ![guid]::TryParse([string]$Manifest.DeploymentId,[ref]$deployment) -or $deployment -eq [guid]::Empty -or
        $policy -isnot [pscustomobject] -or $policy -is [array] -or
        ($policy.SchemaVersion -isnot [int] -and $policy.SchemaVersion -isnot [long]) -or $policy.SchemaVersion -ne 1 -or
        $policy.Setting -isnot [string] -or $policy.Setting -cne $Package.PackageType -or
        $policy.DeploymentId -isnot [string] -or $policy.DeploymentId -cne $Manifest.DeploymentId -or
        $policy.PackageId -isnot [string] -or $policy.PackageId -cne $Package.Id -or
        $policy.PayloadSHA256 -isnot [string] -or $policy.PayloadSHA256 -notmatch '\A[a-f0-9]{64}\z' -or
        $Package.Payload.Sha256 -isnot [string] -or $policy.PayloadSHA256 -ne $Package.Payload.Sha256 -or
        $policy.AllowRegistryFallback -isnot [bool] -or
        @($Manifest.Packages | Where-Object { $_.Id -eq $Package.Id -or $_.PackageType -eq $Package.PackageType }).Count -ne 1) {
        throw 'Missing, duplicate or mismatched image package selection in DeviceManifest.json.'
    }
}
