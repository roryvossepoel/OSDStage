function Add-OSDStageStartPins {
    [CmdletBinding(SupportsShouldProcess, DefaultParameterSetName='Pins')]
    param(
        [Parameter(Mandatory,ParameterSetName='Pins')][AllowEmptyCollection()][object[]]$Pins,
        [Parameter(Mandatory,ParameterSetName='Json')][ValidateNotNullOrEmpty()][string]$JsonPath,
        [bool]$ApplyOnce = $true,
        [string]$WindowsPath
    )
    Assert-OSDStageSourceEnabled -Source BuiltIn
    if (-not (Test-OSDStageWinPE)) { throw 'Stage desktop settings in WinPE after OSDCloud, not on the preparation PC.' }
    if ($PSCmdlet.ParameterSetName -eq 'Json') {
        $rawJson = Get-Content -LiteralPath $JsonPath -Raw -Encoding UTF8 -ErrorAction Stop
        if ($rawJson -notmatch '^\s*\{') { throw 'Start JSON must contain a top-level object with a pinnedList array.' }
        $json = $rawJson | ConvertFrom-Json -ErrorAction Stop
        # PowerShell can accept repeated JSON properties by retaining only the last
        # value. Refuse ambiguous pin objects or application modes, including escaped keys.
        $scopes = [Collections.Generic.Stack[object]]::new()
        foreach ($token in [regex]::Matches($rawJson, '"(?:\\.|[^"\\])*"|[{}\[\]]')) {
            switch ($token.Value) {
                '{' { $scopes.Push([Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)); break }
                '[' { $scopes.Push($null); break }
                '}' { [void]$scopes.Pop(); break }
                ']' { [void]$scopes.Pop(); break }
                default {
                    if ($scopes.Count -eq 0 -or $null -eq $scopes.Peek()) { break }
                    if ($rawJson.Substring($token.Index + $token.Length) -notmatch '^\s*:') { break }
                    $decoded = ('{"key":' + $token.Value + '}') | ConvertFrom-Json -ErrorAction Stop
                    if (-not $scopes.Peek().Add([string]$decoded.key)) { throw 'Duplicate Start JSON property.' }
                }
            }
        }
        if ($null -eq $json -or $json.PSObject.Properties.Name -notcontains 'pinnedList' -or $null -eq $json.pinnedList) { throw 'Start JSON must contain a pinnedList array.' }
        if (@($json.PSObject.Properties.Name | Where-Object { $_ -notin @('applyOnce','pinnedList') }).Count) { throw 'Only applyOnce and pinnedList are supported in Start JSON.' }
        if ($json.PSObject.Properties.Name -contains 'applyOnce') {
            if ($json.applyOnce -isnot [bool]) { throw 'Start JSON applyOnce must be Boolean.' }
            if ($PSBoundParameters.ContainsKey('ApplyOnce') -and $ApplyOnce -ne $json.applyOnce) {
                throw 'ApplyOnce conflicts with the explicit applyOnce value in Start JSON.'
            }
            $ApplyOnce = $json.applyOnce
        }
        if ($json.pinnedList -isnot [System.Collections.IList]) { throw 'pinnedList must be an array.' }
        $Pins = @($json.pinnedList)
    }
    $normalized = @(ConvertTo-OSDStageDesktopPins -Pins $Pins)
    $operation = [pscustomobject]@{Kind='StartPins';Pins=$normalized;ApplyOnce=$ApplyOnce}
    Assert-OSDStageDesktopOperation -Operation $operation
    if ($PSCmdlet.ShouldProcess('Offline Windows',$(if ($ApplyOnce) {'Configure Start pins for first sign-in'} else {'Configure Start pins to reapply at each sign-in'}))) {
        Save-OSDStageDesktopStaging -Operation $operation -WindowsPath $WindowsPath -Confirm:$false
    }
}
