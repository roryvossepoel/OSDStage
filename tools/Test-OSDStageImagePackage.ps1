#requires -Version 5.1
# Uses an isolated local repository and cache. No changes to Windows settings.
[CmdletBinding()]
param([string]$ModuleRoot)

$ErrorActionPreference = 'Stop'
# Resolve the script directory after parameter binding for Windows PowerShell 5.1.
if (!$ModuleRoot) { $ModuleRoot = Split-Path -Parent $PSScriptRoot }
$module = Import-Module (Join-Path $ModuleRoot 'OSDStage.psd1') -PassThru -Force
$testRoot = Join-Path ([IO.Path]::GetTempPath()) ('OSDStage-ImagePackages-' + [guid]::NewGuid().ToString('N'))
$script:imageCheckCount = 0

function Assert-ImageCheck([bool]$Condition, [string]$Message) {
    if (!$Condition) { throw $Message }
    $script:imageCheckCount++
}
function Assert-ImageFailure([scriptblock]$Action, [string]$Message) {
    try { & $Action | Out-Null }
    catch { $script:imageCheckCount++; return }
    throw $Message
}

function New-ImageFixtureZip([string]$Path,[string[]]$Names,[byte[]]$Data,[switch]$Link) {
    $archive = [IO.Compression.ZipFile]::Open($Path,[IO.Compression.ZipArchiveMode]::Create)
    try {
        foreach ($name in $Names) {
            $entry = $archive.CreateEntry($name)
            if ($Link) { $entry.ExternalAttributes = -1610612736 } # Unix S_IFLNK
            $stream = $entry.Open()
            try { $stream.Write($Data,0,$Data.Length) }
            finally { $stream.Dispose() }
        }
    }
    finally { $archive.Dispose() }
}

# Tiny 3x3 images permit a completely offline run on a clean worker.
$png = [Convert]::FromBase64String('iVBORw0KGgoAAAANSUhEUgAAAAMAAAADCAIAAADZSiLoAAAAF0lEQVR42mPkEpFjYGBgYGBgYoABBAsABvQAQjzXjRMAAAAASUVORK5CYII=')
$jpeg = [Convert]::FromBase64String('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAADAAMDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAA//EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AIiAYT//2Q==')
$repo = Join-Path $testRoot 'Repo'
$cache = Join-Path $testRoot 'Cache'
try {
    New-OSDStageRepository -Path $repo | Out-Null
    foreach ($case in @(
        @{ Type='Wallpaper'; Name='Office east.png'; Data=$png }
        @{ Type='LockScreen'; Name='Visitors.JPEG'; Data=$jpeg }
    )) {
        $kind = $case.Type
        $id = 'Custom' + $kind
        $folder = Join-Path $testRoot ('Input ' + $kind)
        $work = Join-Path $testRoot ('Work ' + $kind)
        $outputPath = Join-Path $testRoot ('Output ' + $kind)
        New-Item -ItemType Directory -Path $folder,$work | Out-Null
        $source = Join-Path $folder $case.Name
        [IO.File]::WriteAllBytes($source,$case.Data)
        $make = @{ Id=$id; PackageType=$kind; Version='1.0.0'; SourcePath=$folder; OutputPath=$outputPath }
        New-OSDStagePackage @make -WhatIf
        Assert-ImageCheck (!(Test-Path -LiteralPath $outputPath)) 'WhatIf wrote output.'
        $package = New-OSDStagePackage @make
        $archive = $package.PackagePath
        $test = Test-OSDStagePackage -PackagePath $archive -PackageType $kind
        Assert-ImageCheck ($test.Valid -and !$test.InstallPs1Exists -and $test.ImageFileName -ceq $case.Name) ("Image validation failed for $id. " + $test.Error)
        Assert-ImageCheck ($test.ImageSha256 -eq (Get-FileHash -LiteralPath $source).Hash) 'Image digest mismatch.'
        Assert-ImageCheck (!(Test-OSDStagePackage -PackagePath $archive -PackageType Script).Valid) 'Data-only archive classified as a script.'
        $extract = @{ PackagePath=$archive; DestinationDirectory=$work; ExpectedArchiveSha256=('0'*64) }
        Assert-ImageFailure { & $module { param($Options) Get-OSDStageImageEntry @Options } $extract } 'Bad hash accepted.'
        Assert-ImageCheck (@(Get-ChildItem -LiteralPath $work -Force).Count -eq 0) 'Files written before archive verification.'
        $extract.ExpectedArchiveSha256 = $package.Sha256
        $result = & $module { param($Options) Get-OSDStageImageEntry @Options } $extract
        Assert-ImageCheck ($result.ImagePath -eq (Join-Path $work $case.Name) -and $result.Sha256 -eq (Get-FileHash -LiteralPath $result.ImagePath).Hash) 'Extracted bytes incorrect.'
        Assert-ImageFailure { & $module { param($Options) Get-OSDStageImageEntry @Options } $extract } 'Existing file was overwritten.'
        $publish = @{ Id=$id; DisplayName="Corporate $kind"; Version='1.0.0'; PackagePath=$archive; RepositoryPath=$repo; Architecture='any' }
        $published = Add-OSDStagePackage @publish -PackageType $kind.ToLowerInvariant()
        Assert-ImageCheck ($published.PackageType -ceq $kind) 'Package type casing lost.'
        Assert-ImageCheck ((Add-OSDStagePackage @publish).PackageType -ceq $kind) 'Package type lost on republication.'
        $stored = Join-Path $repo $published.ManifestPath
        $cached = Join-Path (Join-Path $cache 'Packages') $id
        New-Item -Path $cached -ItemType Directory | Out-Null
        Copy-Item -LiteralPath $archive -Destination $cached
        Assert-ImageCheck ((Get-Content -LiteralPath $stored -Raw | ConvertFrom-Json).PackageType -ceq $kind) 'Bad manifest type.'
        [IO.File]::WriteAllText((Join-Path $folder 'Install.ps1'),'throw "Do not execute"')
        Assert-ImageFailure { New-OSDStagePackage @make } 'Source with extra code accepted.'
        Remove-Item -LiteralPath (Join-Path $folder 'Install.ps1')
        [IO.File]::WriteAllText($source,'wrong bytes')
        Assert-ImageFailure { New-OSDStagePackage @make } 'Invalid format was packaged.'
        Assert-ImageCheck ((Get-FileHash -LiteralPath $archive).Hash -eq $package.Sha256) 'Build failure overwrote a valid package.'
    }
    $checks = @(Test-OSDStageRepository -RepositoryPath $repo)
    Assert-ImageCheck ($checks.Count -eq 2 -and @($checks | Where-Object { !$_.Valid }).Count -eq 0) 'Repository validation failed.'
    $catalog = & $module { param($Path) Get-OSDStageCatalogPackages -CatalogPath $Path } (Join-Path $repo 'catalog.json')
    Assert-ImageCheck ($catalog.Packages[0].PackageType -is [string] -and ($catalog.Packages.PackageType -join ',') -ceq 'Wallpaper,LockScreen') 'Catalog classification failed.'
    $cacheManifest = Join-Path $cache 'CacheCatalog.json'
    $catalog | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath $cacheManifest -Encoding UTF8
    $cacheResults = @(& $module { param($Path) Test-OSDStageRepositoryCache -CachePath $Path } $cache)
    Assert-ImageCheck ($cacheResults.Count -eq 2 -and $cacheResults.Valid -notcontains $false) 'Valid cache rejected.'
    foreach ($bad in @(
        @{ Names=@('Package/../escape.png') }
        @{ Names=@('Package\..\escape.png') }
        @{ Names=@('/Package/escape.png') }
        @{ Names=@('Package/C:evil.png') }
        @{ Names=@('Package/AUX.png') }
        @{ Names=@('Package/unsafe.png:other.png') }
        @{ Names=@('Package/image.png','Package/image.png') }
        @{ Names=@('Package/image.png','Package/Install.ps1') }
        @{ Names=@('Package/image.png','Extra/other.png') }
        @{ Names=@('Package/nested/file.png') }
        @{ Names=@('Package/link.png'); Link=$true }
        @{ Names=@('Package/fake.jpg') }
        @{ Names=@('Package/fake.png'); Data=$jpeg }
        @{ Names=@('Package/bad.png'); Data=$png[0..50] }
        @{ Names=@('Package/bad.jpg'); Data=$jpeg[0..50] }
        @{ Names=@('Package/large.png'); Data=[byte[]]::new(32MB+1) }
    )) {
        if (!$bad.Data) { $bad.Data=$png }
        $zip = Join-Path $testRoot ([guid]::NewGuid().ToString('N')+'.zip')
        New-ImageFixtureZip -Path $zip @bad
        $check = Test-OSDStagePackage -PackagePath $zip -PackageType Wallpaper
        Assert-ImageCheck (!$check.Valid -and $check.Error) ("Invalid archive accepted. " + ($bad.Names -join ', '))
    }
    $badCache = Join-Path $cache 'Packages/CustomWallpaper/Package.zip'
    Copy-Item -LiteralPath $zip -Destination $badCache -Force
    $catalog.Packages[0].Payload.Sha256 = (Get-FileHash -LiteralPath $badCache).Hash
    $catalog | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath $cacheManifest -Encoding UTF8
    $result = & $module { param($Path) Test-OSDStageRepositoryCache -CachePath $Path -Name CustomWallpaper } $cache
    Assert-ImageCheck ($result.Valid -eq $false) 'Invalid image with matching cache hash accepted.'
    "Image packages passed $script:imageCheckCount checks."
}
finally {
    Remove-Item -LiteralPath $testRoot -Recurse -Force -ErrorAction SilentlyContinue
}
