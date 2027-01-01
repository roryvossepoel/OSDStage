# Inspect the ZIP directory only after checking the archive's SHA-256.
function Test-OSDStageRepositoryEntryPoint {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$ArchivePath)

    Add-Type -AssemblyName System.IO.Compression -ErrorAction Stop
    Add-Type -AssemblyName System.IO.Compression.FileSystem -ErrorAction Stop
    $archive = [IO.Compression.ZipFile]::OpenRead($ArchivePath)
    try {
        foreach ($entry in $archive.Entries) {
            if ([string]::Equals($entry.FullName.Replace('\','/'), 'Package/Install.ps1', [StringComparison]::OrdinalIgnoreCase)) {
                return $true
            }
        }
        return $false
    }
    finally { $archive.Dispose() }
}
