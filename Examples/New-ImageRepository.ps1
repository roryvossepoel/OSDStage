#requires -Version 5.1
<#
.SYNOPSIS
Creates a new, local OSDStage repository containing either or both image packages.
.DESCRIPTION
Run on the preparation PC with the matching 1.1.0 module. Use local paths and a new
destination. This script builds the repository without changing Windows settings.
.EXAMPLE
.\Examples\New-ImageRepository.ps1 -ModulePath 'C:\Tools\OSDStage\OSDStage.psd1' -RepositoryPath 'C:\Build\Images' -WallpaperPath 'C:\Artwork\Desktop.png'
#>
[CmdletBinding(SupportsShouldProcess)]
param(
    [Parameter(Mandatory)][string]$ModulePath,
    [Parameter(Mandatory)][string]$RepositoryPath,
    [string]$WallpaperPath,
    [string]$LockScreenPath,
    [ValidatePattern('\A(?!.*\.\.)[A-Za-z0-9][A-Za-z0-9._-]*\z')][string]$WallpaperId = 'OfficeDesktop',
    [ValidatePattern('\A(?!.*\.\.)[A-Za-z0-9][A-Za-z0-9._-]*\z')][string]$LockScreenId = 'OfficeLock',
    [ValidatePattern('\A\d+\.\d+\.\d+\z')][string]$Version = '1.0.0'
)
$ErrorActionPreference = 'Stop'
if (-not ($WallpaperPath -or $LockScreenPath)) { throw 'Supply -WallpaperPath, -LockScreenPath or both.' }
if ($WallpaperPath -and $LockScreenPath -and $WallpaperId -eq $LockScreenId) { throw 'Choose distinct package IDs.' }
if (Test-Path -LiteralPath $RepositoryPath) { throw 'Choose a new repository folder. This example preserves existing repositories.' }
$module = Import-Module -Name $ModulePath -PassThru -Force
$types = $module.ExportedFunctions['New-OSDStagePackage'].Parameters['PackageType'].Attributes |
    Where-Object { $_ -is [Management.Automation.ValidateSetAttribute] } | Select-Object -ExpandProperty ValidValues
if ('Wallpaper' -notin $types -or 'LockScreen' -notin $types) { throw 'Load an OSDStage build that supports native image packages.' }
$images = @(
    if ($WallpaperPath) { @{ Type='Wallpaper'; Id=$WallpaperId; File=(Get-Item -LiteralPath $WallpaperPath) } }
    if ($LockScreenPath) { @{ Type='LockScreen'; Id=$LockScreenId; File=(Get-Item -LiteralPath $LockScreenPath) } }
)
foreach ($image in $images) {
    if ($image.File -isnot [IO.FileInfo] -or $image.File.Extension -notin @('.png','.jpg','.jpeg') -or
        ($image.File.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'Supply a regular local PNG or JPEG file for each selected image.'
    }
}
if (-not $PSCmdlet.ShouldProcess($RepositoryPath, "Create a local repository with $($images.Count) image package(s)")) { return }

$work = Join-Path ([IO.Path]::GetTempPath()) ('OSDStage-Images-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $work -Confirm:$false | Out-Null
try {
    foreach ($image in $images) {
        $source = Join-Path $work $image.Type
        $output = Join-Path $work ($image.Type + '-archive')
        New-Item -ItemType Directory -Path $source -Confirm:$false | Out-Null
        $name = $image.Type + $image.File.Extension.ToLowerInvariant()
        Copy-Item -LiteralPath $image.File.FullName -Destination (Join-Path $source $name) -Confirm:$false
        $image.Artifact = New-OSDStagePackage -Id $image.Id -Version $Version -PackageType $image.Type `
            -SourcePath $source -OutputPath $output -Confirm:$false
    }

    New-Item -ItemType Directory -Path $RepositoryPath -Confirm:$false | Out-Null
    New-OSDStageRepository -Path $RepositoryPath -Confirm:$false | Out-Null
    foreach ($image in $images) {
        Add-OSDStagePackage -Id $image.Id -DisplayName $image.Id -Version $Version -Architecture x64 `
            -PackageType $image.Type -SuccessCodes 0 -PackagePath $image.Artifact.PackagePath `
            -RepositoryPath $RepositoryPath -Confirm:$false | Out-Null
    }
    $checks = @(Test-OSDStageRepository -RepositoryPath $RepositoryPath)
    if ($checks.Count -ne $images.Count -or @($checks | Where-Object { -not $_.Valid }).Count) {
        throw 'Image repository validation failed. Inspect the new folder before use.'
    }
    $checks | Select-Object Id, PackageType, Version, Architecture, HashValid, Valid
}
finally {
    Remove-Item -LiteralPath $work -Recurse -Force -Confirm:$false
}
