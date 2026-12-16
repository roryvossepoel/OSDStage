function Write-OSDStageCacheMediaWarning {
    [CmdletBinding()]
    param(
        [AllowNull()][object]$Result,
        [AllowNull()][string]$CachePath
    )

    # A detected volume is not evidence that a package used its cache.
    # Staging usually copies a fallback to the target, so retaining the
    # USB medium is advice for continued cache reuse/refresh, not a claim
    # that SetupComplete cannot run without it.
    if (-not $CachePath -or $null -eq $Result -or $script:OSDStageCacheMediaWarningShown) { return }
    $available = $Result.PSObject.Properties['CacheAvailable']
    if ($null -eq $available -or $available.Value -isnot [bool] -or -not $available.Value) { return }
    Write-Warning ('[{0}] [WARN] Keep the USB flash drive connected until OOBE to retain USB cache use.' -f (Get-Date).ToString('yyyy-MM-ddTHH:mm:ss'))
    $script:OSDStageCacheMediaWarningShown = $true
}
