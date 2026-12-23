# Standalone helpers shared by manual recovery, PreInstall and Runner.
function Assert-OSDStageRecoveryContext {
    if ((Test-Path -LiteralPath 'HKLM:\SYSTEM\CurrentControlSet\Control\MiniNT') -or
        -not [Environment]::Is64BitProcess -or
        [Security.Principal.WindowsIdentity]::GetCurrent().User.Value -ne 'S-1-5-18') {
        throw 'Manual recovery requires native 64-bit Windows PowerShell running as Local SYSTEM in deployed Windows.'
    }
}

function Get-OSDStageRecoveryPlan {
    param([Parameter(Mandatory)]$Manifest, $PreviousResult, $PreviousPreInstall)
    if ($Manifest.Runtime.ManualRecovery -ne $true) { throw 'This deployment did not stage manual recovery support.' }
    $id = [guid]::Empty
    if (-not [guid]::TryParse([string]$Manifest.DeploymentId, [ref]$id) -or $id -eq [guid]::Empty) {
        throw 'Invalid deployment identity.'
    }
    $ids = @($Manifest.Packages | ForEach-Object { [string]$_.Id })
    if ($ids.Count -eq 0 -or @($ids | Where-Object { $_ -notmatch '^[A-Za-z0-9][A-Za-z0-9._-]*$' -or $_ -match '\.\.' }).Count -gt 0 -or
        @($ids | Sort-Object -Unique).Count -ne $ids.Count) { throw 'Empty, invalid or duplicate manifest package IDs.' }
    foreach ($record in @($PreviousResult,$PreviousPreInstall)) {
        if ($null -eq $record) { continue }
        if ([string]$record.DeploymentId -ne [string]$Manifest.DeploymentId -or [string]$record.SchemaVersion -ne '2.0') { throw 'Previous evidence belongs to another deployment or an unsupported schema.' }
        if ($record.Status -eq 'Running' -or -not $record.CompletedAtUtc -or -not $record.StartedAtUtc -or
            ([datetime]$record.CompletedAtUtc) -lt ([datetime]$record.StartedAtUtc)) { throw 'Previous execution has no confirmed terminal outcome. Inspect the logs; automatic selection is unsafe.' }
        $rows = @($record.Packages | Where-Object { $null -ne $_ })
        $rowIds = @($rows | ForEach-Object { [string]$_.Id })
        if (@($rowIds | Where-Object { $_ -notin $ids }).Count -gt 0 -or @($rowIds | Sort-Object -Unique).Count -ne $rowIds.Count) { throw 'Unknown or duplicate package results in prior evidence.' }
    }
    if ($PreviousPreInstall -and $PreviousPreInstall.Status -notin @('Succeeded','CompletedWithErrors','Failed')) { throw 'Unknown PreInstall outcome.' }
    if ($PreviousResult) {
        if ($PreviousResult.Status -notin @('Failed','Succeeded') -or [int]$PreviousResult.ExpectedPackageCount -ne $ids.Count) { throw 'Previous Runner result is not a terminal full deployment.' }
        if (@($PreviousResult.Packages | Where-Object { $_.Status -notin @('Succeeded','Failed','Skipped') }).Count -gt 0) { throw 'Unknown prior package outcome.' }
        # A missing row is not proof of failure; refuse inconsistent success results.
        if ($PreviousResult.Status -eq 'Succeeded' -and (@($PreviousResult.Packages).Count -ne $ids.Count -or @($PreviousResult.Packages | Where-Object Status -ne 'Succeeded').Count -gt 0)) { throw 'Inconsistent successful deployment result.' }
    }
    elseif (-not $PreviousPreInstall -or $PreviousPreInstall.Status -ne 'Failed') {
        throw 'No terminal Runner result or confirmed fatal PreInstall failure. Inspect logs before any retry.'
    }
    $preserved = @(foreach ($row in @($PreviousResult.Packages | Where-Object { $_.Status -eq 'Succeeded' })) {
        # A deferred Windows Update is not a completed installation pass.
        if ($row.WindowsUpdateStatus -eq 'Deferred') { continue }
        $copy = $row | ConvertTo-Json -Depth 20 | ConvertFrom-Json
        if (-not $copy.EvidenceStartedAtUtc) {
            $copy | Add-Member -NotePropertyName EvidenceStartedAtUtc -NotePropertyValue $PreviousResult.StartedAtUtc -Force
            $copy | Add-Member -NotePropertyName EvidenceCompletedAtUtc -NotePropertyValue $PreviousResult.CompletedAtUtc -Force
            $copy | Add-Member -NotePropertyName EvidencePhase -NotePropertyValue $(if ($PreviousResult.Recovery) {'ManualRecovery'} else {'LastWithinSetupComplete'}) -Force
        }
        $copy | Add-Member -NotePropertyName RecoveryDisposition -NotePropertyValue 'Preserved' -Force
        $copy
    })
    $preservedIds = @($preserved | ForEach-Object Id)
    $pending = @($ids | Where-Object { $_ -notin $preservedIds })
    $initialStatus = if ($PreviousResult.Recovery.InitialStatus) { [string]$PreviousResult.Recovery.InitialStatus } elseif ($PreviousResult) { [string]$PreviousResult.Status } else { 'PreInstallFailed' }
    [pscustomobject]@{
        PendingIds=$pending; PreservedIds=$preservedIds; PreservedRows=$preserved
        PreviousStatus=$(if ($PreviousResult) { [string]$PreviousResult.Status } else { 'PreInstallFailed' })
        InitialStatus=$initialStatus
        InitialSucceededCount=$(if ($PreviousResult.Recovery) { [int]$PreviousResult.Recovery.InitialSucceededCount } else { $preservedIds.Count })
        PreservedPreInstallRows=@($PreviousPreInstall.Packages | Where-Object { $_.Id -in $preservedIds -and $_.Status -eq 'Succeeded' })
    }
}

function Get-OSDStageRecoveryFile {
    param([Parameter(Mandatory)][string]$Path)
    # Reject redirected files and ancestors before hashing, reading or copying evidence.
    $file = [IO.FileInfo]::new($Path)
    for ($parent = $file.Directory; $null -ne $parent; $parent = $parent.Parent) {
        if ($parent.Exists -and ($parent.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw "Recovery evidence must not use a reparse point: $($parent.FullName)"
        }
    }
    if ($file.Exists) {
        if ($file.Attributes -band [IO.FileAttributes]::ReparsePoint) {
            throw "Recovery evidence must not use a reparse point: $Path"
        }
        $file
    }
}

function Read-OSDStageRecoveryJson {
    param([string]$Path)
    if (Get-OSDStageRecoveryFile -Path $Path) {
        Get-Content -LiteralPath $Path -Raw -Encoding UTF8 -ErrorAction Stop | ConvertFrom-Json -ErrorAction Stop
    }
}

function Copy-OSDStageRecoveryEvidence {
    param([Parameter(Mandatory)]$Manifest, [Parameter(Mandatory)][string]$AttemptPath)
    $resultPath = [IO.Path]::GetFullPath([Environment]::ExpandEnvironmentVariables([string]$Manifest.Runtime.ResultPath))
    $directory = Split-Path $resultPath -Parent
    $logPath = [Environment]::ExpandEnvironmentVariables([string]$Manifest.Runtime.LogPath)

    # These are the confirmed plan inputs. Fixed archive names also keep custom
    # file names from colliding with Attempt.json or other recovery metadata.
    $sources = @{
        'PreviousRunner.json' = $resultPath
        'PreInstall.json' = Join-Path $directory 'PreInstall.json'
        'PreviousRuntime.log' = $logPath
    }
    foreach ($name in $sources.Keys) {
        $path = $sources[$name]
        if ($path -and (Get-OSDStageRecoveryFile -Path $path)) {
            [IO.File]::Copy($path, (Join-Path $AttemptPath $name))
        }
    }

    # Never enumerate a shared results folder. Only consider files that this
    # deployment can produce, without following a path supplied by a package.
    $builtIns = @('Certificates','Services','FileSystem','EnvironmentVariables','DesktopSettings',
        'WindowsFeatures','WindowsCapabilities','DefaultAssociations','WiFiProfiles','WindowsUpdate')
    $names = @{ 'DeliveryReport.json' = $null }
    foreach ($package in $Manifest.Packages) {
        $id = [string]$package.Id
        if ($package.Source -eq 'BuiltIn' -and $id -in $builtIns) {
            $names["$id-Result.json"] = $null
        }
        elseif ($package.Source -eq 'Repository' -and $id -eq 'RegistrySettings' -and $package.RegistryStageSchema -eq 1) {
            $names['Registry-Result.json'] = $null
        }
        elseif ($package.Source -eq 'Repository' -and $package.PackageType -in @('Font','Certificate','Driver','Wallpaper','LockScreen') -and
            $id -match '^[A-Za-z0-9][A-Za-z0-9_.-]*$') {
            $names[('{0}-{1}-Result.json' -f $package.PackageType,$id)] = $id
        }
    }
    foreach ($name in $names.Keys) {
        $path = Join-Path $directory $name
        $file = Get-OSDStageRecoveryFile -Path $path
        if (-not $file -or $file.Length -gt 10MB) { continue }
        try { $record = Read-OSDStageRecoveryJson $path }
        catch { continue } # An unreadable optional report is not evidence for the plan.
        if (-not $record -or [string]$record.DeploymentId -ne [string]$Manifest.DeploymentId) { continue }
        if ($name -eq 'DeliveryReport.json') {
            $reportId = [guid]::Empty
            if (-not [guid]::TryParse([string]$record.ReportId, [ref]$reportId) -or $reportId -eq [guid]::Empty) { continue }
        }
        elseif ($record.SchemaVersion -ne 2) { continue }
        if ($names[$name]) {
            $packageId = if ($name -like 'Font-*') { $record.Id } else { $record.PackageId }
            if ($packageId -ne $names[$name]) { continue }
        }
        [IO.File]::Copy($path, (Join-Path $AttemptPath $name))

        if ($name -eq 'WindowsUpdate-Result.json') {
            $log = Join-Path $directory 'WindowsUpdate-Result.log'
            if ($record.LogPath -eq $log -and (Get-OSDStageRecoveryFile -Path $log)) {
                [IO.File]::Copy($log, (Join-Path $AttemptPath 'WindowsUpdate-Result.log'))
            }
        }
        elseif ($name -eq 'DeliveryReport.json') {
            $html = Get-OSDStageRecoveryFile -Path (Join-Path $directory 'DeliveryReport.html')
            if ($html -and $html.Length -le 10MB) {
                $text = [IO.File]::ReadAllText($html.FullName)
                if ($text.Contains([string]$record.ReportId) -and $text.Contains([string]$Manifest.DeploymentId)) {
                    [IO.File]::Copy($html.FullName, (Join-Path $AttemptPath 'DeliveryReport.html'))
                }
            }
        }
    }
}

function Get-OSDStageRecoverySnapshotPlan {
    param([string]$StagedPath,[string]$AttemptPath,[switch]$Prepared)
    Assert-OSDStageRecoveryContext
    $manifestPath = Join-Path $StagedPath 'DeviceManifest.json'
    $manifest = Read-OSDStageRecoveryJson $manifestPath
    $resultPath = [IO.Path]::GetFullPath([Environment]::ExpandEnvironmentVariables([string]$manifest.Runtime.ResultPath))
    $root = Join-Path (Split-Path $resultPath -Parent) 'Recovery'
    $full = [IO.Path]::GetFullPath($AttemptPath)
    if ((Split-Path $full -Parent) -ne $root -or (Split-Path $full -Leaf) -notmatch '^Attempt-[0-9]{8}T[0-9]{6}Z-[a-f0-9]{8}$') { throw 'Invalid recovery snapshot location.' }
    $originalHash = (Get-Content -LiteralPath (Join-Path $full 'Manifest.sha256') -Raw).Trim()
    if ($originalHash -notmatch '^[a-fA-F0-9]{64}$') { throw 'Invalid original recovery manifest digest.' }
    $currentHash = (Get-FileHash -LiteralPath $manifestPath -Algorithm SHA256).Hash
    if ($Prepared) {
        # PreInstall is the authorized writer of refreshed payload paths and hashes.
        # Runner must verify the exact prepared manifest, not the pre-acquisition bytes.
        $preparedResult = Read-OSDStageRecoveryJson (Join-Path (Split-Path $resultPath -Parent) 'PreInstall.json')
        if (-not $preparedResult -or $preparedResult.SchemaVersion -ne '2.0' -or
            $preparedResult.DeploymentId -ne $manifest.DeploymentId -or
            $preparedResult.RecoveryAttempt -ne (Split-Path $full -Leaf) -or
            $preparedResult.Status -notin @('Succeeded','CompletedWithErrors') -or
            -not $preparedResult.CompletedAtUtc -or -not $preparedResult.StartedAtUtc -or
            ([datetime]$preparedResult.CompletedAtUtc) -lt ([datetime]$preparedResult.StartedAtUtc) -or
            $preparedResult.RecoveryOriginalManifestSha256 -ne $originalHash -or
            $preparedResult.PreparedManifestSha256 -ne $currentHash) {
            throw 'Prepared manifest does not match confirmed recovery PreInstall evidence.'
        }
    } elseif ($originalHash -ne $currentHash) {
        throw 'Staged manifest has changed since the recovery snapshot.'
    }
    $plan = Get-OSDStageRecoveryPlan -Manifest $manifest -PreviousResult (Read-OSDStageRecoveryJson (Join-Path $full 'PreviousRunner.json')) -PreviousPreInstall (Read-OSDStageRecoveryJson (Join-Path $full 'PreInstall.json'))
    $plan | Add-Member -NotePropertyName OriginalManifestSha256 -NotePropertyValue $originalHash -Force
    $plan
}

# Attempt-local progress is diagnostic only. Never let a display or log failure
# interrupt acquisition, installation or Windows Update servicing.
function Format-OSDStageRecoveryProgress {
    param($Event)
    $prefix = switch ($Event.Phase) {
        'Preparation' { 'Prepare' }
        'Installation' { 'Install' }
        'WindowsUpdate' { 'Windows Update' }
        default { 'Recovery' }
    }
    $position = if ($Event.Total -gt 0) { ' [{0}/{1}]' -f $Event.Index,$Event.Total } else { '' }
    $subject = ([string]$Event.Package -replace '[\x00-\x1f\x7f]',' ').Trim()
    if ($subject.Length -gt 130) { $subject=$subject.Substring(0,130) }
    $state = [string]$Event.State
    $detail = switch ($Event.Outcome) {
        'CacheReused' { 'validated cache reused' }
        'OfflineCacheUsed' { 'offline cache reused' }
        'FallbackCacheUsed' { 'fallback cache reused' }
        'Downloaded' { 'downloaded' }
        'Failed' { 'acquisition failed' }
        default { $null }
    }
    if ($Event.Phase -eq 'WindowsUpdate' -and $null -ne $Event.Selected) {
        $detail = '{0}/{1} updates installed' -f $Event.Installed,$Event.Selected
    }
    if ($Event.FailureType -match '^[A-Za-z0-9._-]{1,80}$') {
        $detail = @($detail,$Event.FailureType | Where-Object { $_ }) -join '; '
    }
    $line = ('{0}{1} {2}: {3}' -f $prefix,$position,$subject,$state).Trim()
    if ($detail) { $line += ' (' + $detail + ')' }
    if ($null -ne $Event.DurationSeconds) { $line += ' - {0:0.0}s' -f [double]$Event.DurationSeconds }
    $color = switch ($state) {
        { $_ -in @('Failed','Skipped') } { 'Red' }
        { $_ -in @('Deferred','CompletedWithErrors') -or $Event.Outcome -in @('OfflineCacheUsed','FallbackCacheUsed') } { 'Yellow' }
        { $_ -in @('Succeeded','Preserved') } { 'Green' }
        default { 'Cyan' }
    }
    [pscustomobject]@{ Text=$line; Color=$color }
}

function Write-OSDStageRecoveryProgress {
    param([string]$AttemptPath,[string]$Phase,[string]$Package,[string]$State,
        [int]$Index=0,[int]$Total=0,[string]$Outcome,[string]$FailureType,
        $DurationSeconds=$null,$Installed=$null,$Selected=$null)
    if (-not $AttemptPath) { return }
    try {
        $event=[pscustomobject][ordered]@{
            AtUtc=[datetime]::UtcNow.ToString('o')
            Phase=$Phase;Package=$Package;State=$State;Index=$Index;Total=$Total
            Outcome=$Outcome;FailureType=$FailureType;DurationSeconds=$DurationSeconds
            Installed=$Installed;Selected=$Selected
        }
        $json=$event | ConvertTo-Json -Compress -Depth 3
        # One writer at a time: wrapper -> acquisition -> runner -> wrapper.
        [IO.File]::AppendAllText((Join-Path $AttemptPath 'Progress.jsonl'),$json+[Environment]::NewLine,[Text.UTF8Encoding]::new($false))
        $line=Format-OSDStageRecoveryProgress $event
        Write-Host $line.Text -ForegroundColor $line.Color
    } catch { } # Diagnostics do not change the execution result.
}

function Save-OSDStageRecoveryAttempt {
    param([string]$AttemptPath,[Parameter(Mandatory)]$Record)
    $path=Join-Path $AttemptPath 'Attempt.json'
    $temp=$path+'.'+[guid]::NewGuid().ToString('N')+'.tmp'
    try {
        $Record | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $temp -Encoding UTF8 -ErrorAction Stop
        Move-Item -LiteralPath $temp -Destination $path -Force -ErrorAction Stop
    } finally {
        if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp -Force -ErrorAction SilentlyContinue }
    }
}
