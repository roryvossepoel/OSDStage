$ErrorActionPreference='Stop'
$root = Split-Path $PSScriptRoot -Parent
. (Join-Path $root 'Runtime/OSDStageRecovery.ps1')
. (Join-Path $root 'Runtime/OSDStageDeliveryReport.ps1')
$script:n=0
function Check($condition,[string]$message) {
    if (-not $condition) { throw "FAIL: $message" }
    $script:n++; Write-Host "PASS: $message"
}
function Reject([scriptblock]$body,[string]$message) {
    $rejected=$false
    try { & $body | Out-Null } catch { $rejected=$true }
    Check $rejected $message
}
function Clone($object) { $object | ConvertTo-Json -Depth 20 | ConvertFrom-Json }
function Get-OSDStageReportDevice { [pscustomobject]@{ComputerName='Synthetic';Manufacturer='Test';Model='Test';WindowsVersion='25H2';Build='26200';Revision='0';CollectionStatus='Available'} }
$start=[datetime]::UtcNow.AddMinutes(-20).ToString('o')
$end=[datetime]::UtcNow.AddMinutes(-10).ToString('o')
$id=[guid]::NewGuid().Guid
$manifest=[pscustomobject]@{DeploymentId=$id;Runtime=[pscustomobject]@{ModuleVersion='1.0.1-preview4';ManualRecovery=$true};Packages=@(
    [pscustomobject]@{Id='Chrome';DisplayName='Chrome';Source='BuiltIn';Type='VendorMsi'},
    [pscustomobject]@{Id='7Zip';DisplayName='7-Zip';Source='BuiltIn';Type='7ZipExe'},
    [pscustomobject]@{Id='Zoom';DisplayName='Zoom';Source='BuiltIn';Type='VendorMsi'}
)}
$prior=[pscustomobject]@{SchemaVersion='2.0';DeploymentId=$id;Status='Failed';StartedAtUtc=$start;CompletedAtUtc=$end;ExpectedPackageCount=3;Packages=@(
    [pscustomobject]@{Id='Chrome';Status='Succeeded';RebootRequired=$false},
    [pscustomobject]@{Id='7Zip';Status='Failed'},
    [pscustomobject]@{Id='Zoom';Status='Skipped'}
);RebootRequired=$false}
$pre=[pscustomobject]@{SchemaVersion='2.0';DeploymentId=$id;Status='CompletedWithErrors';StartedAtUtc=$start;CompletedAtUtc=$end;Packages=@(
    [pscustomobject]@{Id='Chrome';Status='Succeeded';AcquisitionOutcome='CacheReused'},
    [pscustomobject]@{Id='7Zip';Status='Failed';AcquisitionOutcome='Failed'},
    [pscustomobject]@{Id='Zoom';Status='Succeeded';AcquisitionOutcome='Downloaded'}
)}
$plan=Get-OSDStageRecoveryPlan $manifest $prior $pre
Check ($plan.PreservedIds.Count -eq 1 -and $plan.PreservedIds[0] -eq 'Chrome') 'Prior successful package is preserved'
Check (($plan.PendingIds -join ',') -eq '7Zip,Zoom') 'Only failed/skipped packages are selected'
Check ($plan.PreservedPreInstallRows.Count -eq 1 -and $plan.PreservedPreInstallRows[0].AcquisitionOutcome -eq 'CacheReused') 'Earlier successful acquisition is preserved'
Check ($plan.PreservedRows[0].EvidenceStartedAtUtc -eq $start) 'Original evidence window retained'
$bad=Clone $prior; $bad.DeploymentId=[guid]::NewGuid().Guid
Reject {Get-OSDStageRecoveryPlan $manifest $bad $pre} 'Foreign deployment rejected'
$bad=Clone $prior; $bad.Status='Running'
Reject {Get-OSDStageRecoveryPlan $manifest $bad $pre} 'Interrupted or in-progress outcome rejected'
$bad=Clone $prior; $bad.Packages+= $bad.Packages[0]
Reject {Get-OSDStageRecoveryPlan $manifest $bad $pre} 'Duplicate package result rejected'
$bad=Clone $prior; $bad.Status='Succeeded'
Reject {Get-OSDStageRecoveryPlan $manifest $bad $pre} 'Inconsistent terminal success rejected'
$bad=Clone $pre; $bad.Status='Failed'
$initial=Get-OSDStageRecoveryPlan $manifest $null $bad
Check ($initial.PreservedIds.Count -eq 0 -and $initial.PendingIds.Count -eq 3 -and $initial.InitialStatus -eq 'PreInstallFailed') 'Confirmed fatal acquisition failure permits full manual retry'
Reject {Get-OSDStageRecoveryPlan $manifest $null $pre} 'Ambiguous absence of Runner evidence rejected'
$recovered=Clone $prior
$recovered.Status='Succeeded'; $recovered.StartedAtUtc=[datetime]::UtcNow.AddMinutes(-3).ToString('o'); $recovered.CompletedAtUtc=[datetime]::UtcNow.ToString('o')
$recovered.Packages=@($plan.PreservedRows)+@([pscustomobject]@{Id='7Zip';Status='Succeeded';RecoveryDisposition='Retried'},[pscustomobject]@{Id='Zoom';Status='Succeeded';RecoveryDisposition='Retried'})
$recovered | Add-Member -NotePropertyName Recovery -NotePropertyValue ([pscustomobject]@{Attempt='Attempt-test';InitialStatus='Failed';PreviousStatus='Failed';InitialSucceededCount=1;PreservedCount=1;RetryCount=2;RecoveredCount=2})
$plan2=Get-OSDStageRecoveryPlan $manifest $recovered $pre
Check ($plan2.PendingIds.Count -eq 0 -and $plan2.PreservedRows.Count -eq 3) 'A successful combined result is a no-op'
Check ($plan2.InitialStatus -eq 'Failed' -and $plan2.InitialSucceededCount -eq 1 -and $plan2.PreservedRows[0].EvidenceStartedAtUtc -eq $start) 'Repeated manual attempts retain original failure and evidence window'
$dir=Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().Guid)
New-Item -ItemType Directory -Path $dir | Out-Null
try {
    $failedReport=New-OSDStageDeliveryReport $prior $manifest $dir
    Check ($failedReport.Status -eq 'Failed' -and $failedReport.RecoveryAvailable) 'Failure report offers manual recovery'
    $failedHtml=ConvertTo-OSDStageReportHtml $failedReport
    Check ($failedHtml -match 'Manual recovery available' -and $failedHtml -match 'Retry-OSDStage.ps1') 'Failure HTML includes operator recovery instructions'
    $report=New-OSDStageDeliveryReport $recovered $manifest $dir -Phase ManualRecovery
    Check ($report.Status -eq 'Succeeded' -and $report.Counts.Succeeded -eq 3 -and $report.Recovery.InitialStatus -eq 'Failed') 'Combined report shows recovered success without hiding original failure'
    Write-OSDStageDeliveryReport $recovered $manifest $dir -Phase ManualRecovery
    $html=Get-Content (Join-Path $dir 'DeliveryReport.html') -Raw
    Check ($html -match 'Manual recovery' -and $html -match 'Original execution: Failed' -and $html -match 'Current execution: Succeeded') 'Actual generated HTML shows original and current execution'
    $j=Get-Content (Join-Path $dir 'DeliveryReport.json') -Raw | ConvertFrom-Json
    Check ($j.Recovery.RecoveredCount -eq 2 -and $j.Packages[0].RecoveryDisposition -eq 'Preserved') 'Actual generated JSON records preserved and recovered packages'
    # Real Windows Runner assembles a nested ordered dictionary before report generation,
    # unlike a record read back from JSON (which is a PSCustomObject).
    $recovered.Recovery=[ordered]@{
        Attempt='Attempt-test';InitialStatus='Failed';PreviousStatus='Failed'
        InitialSucceededCount=1;PreservedCount=1;RetryCount=2;RecoveredCount=2
    }
    Write-OSDStageDeliveryReport $recovered $manifest $dir -Phase ManualRecovery
    $j=Get-Content (Join-Path $dir 'DeliveryReport.json') -Raw | ConvertFrom-Json
    $html=Get-Content (Join-Path $dir 'DeliveryReport.html') -Raw
    Check ($j.Recovery.Attempt -eq 'Attempt-test' -and $j.Recovery.InitialStatus -eq 'Failed' -and $j.Recovery.PreviousStatus -eq 'Failed' -and $j.Recovery.InitialSucceededCount -eq 1 -and $j.Recovery.PreservedCount -eq 1 -and $j.Recovery.RetryCount -eq 2 -and $j.Recovery.RecoveredCount -eq 2) 'Real Runner ordered-dictionary recovery fields survive JSON projection'
    Check ($html -match 'Original execution: Failed' -and $html -match 'Preserved: 1' -and $html -match 'Recovered: 2') 'Real Runner ordered-dictionary recovery fields appear in HTML'
    $safe=Select-OSDStageReportField ([ordered]@{Count=0;Flag=$false;Secret='do-not-export'}) @('Count','Flag','Missing')
    Check ($safe.Count -eq 0 -and $safe.Flag -eq $false -and $null -eq $safe.Missing -and -not $safe.PSObject.Properties['Secret']) 'Dictionary projection preserves false and zero and exports only allowlisted keys'
    # Simulate the recorded first failure, failed manual preparation, then successful retry.
    $prior | Add-Member -NotePropertyName SuccessfulPackageCount -NotePropertyValue 1
    $prior | Add-Member -NotePropertyName FailedPackageCount -NotePropertyValue 1
    $prior | Add-Member -NotePropertyName SkippedPackageCount -NotePropertyValue 1
    $a1='Attempt-20261218T150000Z-12345678'
    $a2='Attempt-20261218T160000Z-23456789'
    $path1=Join-Path $dir "Recovery/$a1"
    $path2=Join-Path $dir "Recovery/$a2"
    New-Item -ItemType Directory -Path $path1,$path2 -Force | Out-Null
    $prior | ConvertTo-Json -Depth 10 | Set-Content (Join-Path $path1 'PreviousRunner.json')
    $rec=[ordered]@{SchemaVersion=1;DeploymentId=$id;Attempt=$a1;Trigger='Manual';Status='Failed';StartedAtUtc='2026-12-18T15:00:00Z';CompletedAtUtc='2026-12-18T15:01:00Z';InitialStatus='Failed';PreviousStatus='Failed';PreservedCount=1;RetryCount=2;RecoveredCount=0;PreInstallStatus='Failed';RunnerStatus='NotRun';FailurePhase='PreInstall'}
    Save-OSDStageRecoveryAttempt $path1 $rec
    $failedRetry=New-OSDStageDeliveryReport $prior $manifest $dir
    Check ($failedRetry.Status -eq 'Failed' -and $failedRetry.RecoveryHistory.Attempts.Count -eq 1 -and $failedRetry.RecoveryHistory.Attempts[0].RunnerStatus -eq 'NotRun') 'Failed preparation recorded separately from original Runner results'
    $rec.Attempt=$a2; $rec.StartedAtUtc='2026-12-18T16:00:00Z';$rec.CompletedAtUtc=$null;$rec.Status='Running';$rec.PreInstallStatus='NotRun';$rec.FailurePhase=$null
    Save-OSDStageRecoveryAttempt $path2 $rec
    $recovered.Recovery.Attempt=$a2
    $checkpoint=New-OSDStageDeliveryReport $recovered $manifest $dir -Phase ManualRecovery
    Check ($checkpoint.Status -eq 'Attention' -and $checkpoint.Summary -match 'no terminal' -and (ConvertTo-OSDStageReportHtml $checkpoint) -notmatch 'Deployment complete\.') 'Unfinalized attempt never claims deployment complete'
    $rec.CompletedAtUtc='2026-12-18T16:05:00Z';$rec.Status='Succeeded';$rec.PreInstallStatus='Succeeded';$rec.RunnerStatus='Succeeded';$rec.RecoveredCount=2
    Save-OSDStageRecoveryAttempt $path2 $rec
    Write-OSDStageDeliveryReport $recovered $manifest $dir -Phase ManualRecovery
    $j=Get-Content (Join-Path $dir 'DeliveryReport.json') -Raw | ConvertFrom-Json
    $html=Get-Content (Join-Path $dir 'DeliveryReport.html') -Raw
    Check ($j.Status -eq 'Succeeded' -and $j.RecoveryHistory.Original.Status -eq 'Failed' -and $j.RecoveryHistory.Original.SuccessfulPackageCount -eq 1 -and $j.RecoveryHistory.Attempts.Count -eq 2 -and ($j.RecoveryHistory.Attempts.Status -join ',') -eq 'Failed,Succeeded') 'Final report retains original failure and both manual attempts'
    Check ($j.RecoveryHistory.Packages[1].OriginalStatus -eq 'Failed' -and $j.RecoveryHistory.Packages[1].CurrentStatus -eq 'Succeeded' -and $j.RecoveryHistory.Packages[1].RecoveryDisposition -eq 'Retried') 'Report shows per-package original vs current outcome'
    Check ($html -match 'Original deployment' -and $html -match 'Manual attempts' -and $html -match 'Original vs current package outcomes' -and $html -match $a1 -and $html -match $a2) 'Rendered report contains permanent recovery history'
    $foreign='Attempt-20261218T170000Z-34567890';$foreignPath=Join-Path $dir "Recovery/$foreign"
    New-Item -ItemType Directory -Path $foreignPath | Out-Null
    $rec.Attempt=$foreign;$rec.DeploymentId=[guid]::NewGuid().Guid
    Save-OSDStageRecoveryAttempt $foreignPath $rec
    Check ((New-OSDStageDeliveryReport $recovered $manifest $dir -Phase ManualRecovery).RecoveryHistory.Attempts.Count -eq 2) 'Foreign attempt excluded from report'
    Write-OSDStageRecoveryProgress -AttemptPath $path2 -Phase Preparation -Package '7-Zip' -State Succeeded -Index 1 -Total 2 -Outcome OfflineCacheUsed
    Write-OSDStageRecoveryProgress -AttemptPath $path2 -Phase WindowsUpdate -Package 'Installing' -State Running -Installed 2 -Selected 6
    $events=@(Get-Content (Join-Path $path2 'Progress.jsonl') | ForEach-Object { $_ | ConvertFrom-Json })
    Check ($events.Count -eq 2 -and (Format-OSDStageRecoveryProgress $events[0]).Text -match 'Prepare \[1/2\].*offline cache reused' -and (Format-OSDStageRecoveryProgress $events[0]).Color -eq 'Yellow' -and (Format-OSDStageRecoveryProgress $events[1]).Text -match '2/6 updates installed') 'Live feedback uses actual correlated cache and Windows Update counts'
} finally { Remove-Item -LiteralPath $dir -Recurse -Force }
Write-Host "$script:n checks passed."
