$script:OSDStageCacheMediaWarningShown = $false

function Get-OSDStageCacheWarningStyle {
    # Style only the host's rendering. The warning record stays plain text.
    if ($PSVersionTable.PSVersion.Major -lt 7 -or (Test-Path Env:NO_COLOR) -or $env:TERM -eq 'dumb') { return }
    try {
        $style = Get-Variable PSStyle -ValueOnly -ErrorAction Ignore
        if ($style -and [string]$style.OutputRendering -ne 'PlainText' -and
            $style.Formatting.PSObject.Properties['Warning'].IsSettable -and $style.Foreground.PSObject.Methods['FromRgb'] -and
            $Host.UI.SupportsVirtualTerminal -and ![Console]::IsOutputRedirected -and ![Console]::IsErrorRedirected) {
            return $style
        }
    }
    catch {
        # Embedded hosts can lack a console or an accessible style object.
        return
    }
}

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
    $message = '[{0}] [WARN] Keep the USB flash drive connected until OOBE to retain USB cache use.' -f (Get-Date).ToString('yyyy-MM-ddTHH:mm:ss')
    if ($WarningPreference -in @('Ignore','SilentlyContinue')) {
        # Windows PowerShell 5.1 rejects an inherited Ignore preference.
        # Explicit suppression still populates -WarningVariable without consuming the reminder.
        Write-Warning $message -WarningAction SilentlyContinue
        return
    }
    $style = Get-OSDStageCacheWarningStyle
    $restore = $false
    try {
        if ($style) {
            $previous = $style.Formatting.Warning
            $style.Formatting.Warning = $style.Foreground.FromRgb(255,165,0)
            $restore = $true
        }
        Write-Warning $message
        $script:OSDStageCacheMediaWarningShown = $true
    }
    finally {
        if ($restore) { $style.Formatting.Warning = $previous }
    }
}
