function Get-OSDStageManifest {
    [CmdletBinding(DefaultParameterSetName = 'Path')]
    param(
        [Parameter(Mandatory, ParameterSetName = 'Path')]
        [string]$Path,

        [Parameter(Mandatory, ParameterSetName = 'Uri')]
        [uri]$Uri
    )

    if ($PSCmdlet.ParameterSetName -eq 'Uri') {
        # Read the bytes ourselves: Invoke-RestMethod can return BOM-prefixed
        # JSON as a string instead of deserializing it, even for application/json.
        $response = Invoke-WebRequest -Uri $Uri -Method Get -UseBasicParsing -ErrorAction Stop
        try {
            $stream = $response.RawContentStream
            if ($stream.CanSeek) { $stream.Position = 0 }
            $reader = [IO.StreamReader]::new($stream, [Text.UTF8Encoding]::new($false, $true), $true)
            try { $json = $reader.ReadToEnd() }
            finally { $reader.Dispose() }
            $manifest = ConvertFrom-Json -InputObject $json -ErrorAction Stop
        }
        catch {
            $failure = [System.IO.InvalidDataException]::new('Repository manifest response is not valid JSON.')
            $failure.Data['OSDStageAvailabilityStatus'] = 'InvalidCatalog'
            throw $failure
        }
        if (-not $json.TrimStart().StartsWith('{')) {
            $failure = [System.IO.InvalidDataException]::new('Repository manifest response must contain a JSON object.')
            $failure.Data['OSDStageAvailabilityStatus'] = 'InvalidCatalog'
            throw $failure
        }
        return $manifest
    }

    if (-not (Test-Path -LiteralPath $Path)) {
        throw "Manifest not found: $Path"
    }

    Get-Content -LiteralPath $Path -Raw -Encoding UTF8 | ConvertFrom-Json
}
