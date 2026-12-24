function Add-OSDStageLockScreen {
    [CmdletBinding(SupportsShouldProcess)]
    param(
        [Parameter(Mandatory)][ValidatePattern('^[a-zA-Z0-9][a-zA-Z0-9._-]*$')][string]$PackageId,
        [switch]$AllowRegistryFallback,
        [string]$WindowsPath,
        [switch]$SkipCacheRefresh
    )
    Assert-OSDStageSourceEnabled -Source Repository
    Assert-OSDStageRepositorySelection -Name $PackageId
    $allow = $PSBoundParameters.ContainsKey('AllowRegistryFallback') -and $AllowRegistryFallback.IsPresent
    if ($allow) { Assert-OSDStageExplicitFallback -Command $MyInvocation.MyCommand.Name }
    if ($PSCmdlet.ShouldProcess($PackageId, "Stage LockScreen for SetupComplete (allow registry fallback = $allow)")) {
        if (-not (Test-OSDStageWinPE)) { throw 'Stage images in WinPE after applying the Windows image.' }
        $choice = [pscustomobject]@{ Setting='LockScreen'; PackageId=$PackageId; AllowRegistryFallback=$allow }
        Save-OSDStageRepositorySelection -Apps $PackageId -WindowsPath $WindowsPath -SkipCacheRefresh:$SkipCacheRefresh -ImageSelection $choice -Confirm:$false -ErrorAction Stop
    }
}
