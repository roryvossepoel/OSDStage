function Add-OSDStageTaskbarPins {
    [CmdletBinding(SupportsShouldProcess, DefaultParameterSetName='Pins')]
    param(
        [Parameter(Mandatory,ParameterSetName='Pins')][AllowEmptyCollection()][object[]]$Pins,
        [string]$WindowsPath,
        [ValidateSet('Initial','Enforced')][string]$Mode = 'Initial'
    )
    Assert-OSDStageSourceEnabled -Source BuiltIn
    if (-not (Test-OSDStageWinPE)) { throw 'Stage desktop settings in WinPE after OSDCloud, not on the preparation PC.' }
    $normalized = @(ConvertTo-OSDStageDesktopPins -Pins $Pins)
    $pinMode = if ($Mode -eq 'Enforced') { 'Enforced' } else { 'Initial' }
    $operation = [pscustomobject]@{Kind='TaskbarPins';Pins=$normalized;PinMode=$pinMode}
    Assert-OSDStageDesktopOperation -Operation $operation
    if ($PSCmdlet.ShouldProcess('Offline Windows',"Configure taskbar pins ($pinMode)")) {
        Save-OSDStageDesktopStaging -Operation $operation -WindowsPath $WindowsPath -Confirm:$false
    }
}
