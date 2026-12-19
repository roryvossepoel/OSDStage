<#
.SYNOPSIS
    Manually recover an unsuccessful OSDStage deployment before the first user signs in.
.DESCRIPTION
    Requires native Windows PowerShell running as an elevated administrator or Local SYSTEM.
    An elevated administrator explicitly confirms a single demand-only SYSTEM task.
    No triggers, recurring task, automatic retry or third-party tools. Does not launch
    SetupComplete, OSDCloud, change the deployment manifest or request a restart.
    Review the plan and type RETRY. -PlanOnly makes no changes.
#>
[CmdletBinding()]
param(
    [switch]$PlanOnly,
    [switch]$SystemWorker,
    [string]$PlanDigest,
    [string]$WorkerToken
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'OSDStageRecovery.ps1')
$lock = $null
$transcribing = $false
$attempt = $null
$attemptRecord = $null
$attemptPhase = "Preparation"

function Get-RecoveryPlanDigest {
    param([string[]]$Paths)
    $hashes = @(foreach ($path in $Paths) {
        if (Test-Path -LiteralPath $path -PathType Leaf) {
            (Get-FileHash -LiteralPath $path -Algorithm SHA256 -ErrorAction Stop).Hash
        } else { 'MISSING' }
    })
    $sha = [Security.Cryptography.SHA256]::Create()
    try {
        ([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes(($hashes -join '|'))))).Replace('-','')
    } finally { $sha.Dispose() }
}

function Initialize-RecoveryRoot {
    param([string]$Directory)
    $root = Join-Path $Directory 'Recovery'
    $item = New-Item -ItemType Directory -Path $root -Force
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Recovery directory must not be a reparse point.' }
    $acl = [Security.AccessControl.DirectorySecurity]::new()
    $acl.SetAccessRuleProtection($true,$false)
    foreach ($sid in @('S-1-5-18','S-1-5-32-544')) {
        $rule = [Security.AccessControl.FileSystemAccessRule]::new([Security.Principal.SecurityIdentifier]::new($sid),'FullControl','ContainerInherit,ObjectInherit','None','Allow')
        $acl.AddAccessRule($rule)
    }
    Set-Acl -LiteralPath $root -AclObject $acl -ErrorAction Stop
    return $root
}

function Show-RecoveryProgress {
    param([string]$Root,[string]$Token,[ref]$Read)
    try {
        $pointer=Join-Path $Root "Worker-$Token.attempt"
        if (-not (Test-Path -LiteralPath $pointer -PathType Leaf)) { return }
        $leaf=(Get-Content -LiteralPath $pointer -Raw -ErrorAction Stop).Trim()
        if ($leaf -notmatch '^Attempt-[0-9]{8}T[0-9]{6}Z-[a-f0-9]{8}$') { return }
        $path=Join-Path (Join-Path $Root $leaf) 'Progress.jsonl'
        if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { return }
        # A concurrent append can leave an incomplete final line. Do not advance
        # past it until it parses in a later poll.
        $lines=@(Get-Content -LiteralPath $path -Encoding UTF8 -ErrorAction Stop)
        for ($i=[int]$Read.Value; $i -lt $lines.Count; $i++) {
            try { $event=$lines[$i] | ConvertFrom-Json -ErrorAction Stop } catch { break }
            $line=Format-OSDStageRecoveryProgress $event
            Write-Host $line.Text -ForegroundColor $line.Color
            $Read.Value=$i+1
        }
    } catch { } # Read-only feedback; never stop the actual worker.
}

function Complete-RecoveryAttempt {
    param([string]$Status,[string]$FailurePhase)
    if (-not $attemptRecord -or -not $attempt) { return }
    $leaf=Split-Path $attempt -Leaf
    $freshPre=$null; $freshRunner=$null
    try { $freshPre=Read-OSDStageRecoveryJson $prePath } catch { }
    try { $freshRunner=Read-OSDStageRecoveryJson $resultPath } catch { }
    $attemptRecord.Status=$Status
    $attemptRecord.CompletedAtUtc=[datetime]::UtcNow.ToString('o')
    $attemptRecord.FailurePhase=$FailurePhase
    if ($attemptRecord.PreInstallStatus -eq 'NotRun' -and $FailurePhase -eq 'PreInstall') { $attemptRecord.PreInstallStatus='Unconfirmed' }
    if ($attemptRecord.RunnerStatus -eq 'NotRun' -and $FailurePhase -in @('Runner','Finalization')) {
        $attemptRecord.RunnerStatus='Unconfirmed'
        $attemptRecord.RecoveredCount=$null
    }
    if ($freshPre -and $freshPre.DeploymentId -eq $manifest.DeploymentId -and $freshPre.RecoveryAttempt -eq $leaf) {
        $attemptRecord.PreInstallStatus=$freshPre.Status
    }
    if ($freshRunner -and $freshRunner.DeploymentId -eq $manifest.DeploymentId -and $freshRunner.Recovery.Attempt -eq $leaf) {
        $attemptRecord.RunnerStatus=$freshRunner.Status
        $attemptRecord.RecoveredCount=$null
        if ($freshRunner.Status -in @('Succeeded','Failed')) {
            $attemptRecord.RecoveredCount=$freshRunner.Recovery.RecoveredCount
            $attemptRecord.SuccessfulPackageCount=$freshRunner.SuccessfulPackageCount
            $attemptRecord.FailedPackageCount=$freshRunner.FailedPackageCount
            $attemptRecord.SkippedPackageCount=$freshRunner.SkippedPackageCount
            $attemptRecord.RebootRequired=$freshRunner.RebootRequired
        }
    }
    Save-OSDStageRecoveryAttempt -AttemptPath $attempt -Record $attemptRecord
    # Current result remains authoritative. Never manufacture a terminal Runner
    # record when a recovery stopped before Runner or during an unknown outcome.
    try {
        if ($freshPre -and $freshPre.DeploymentId -eq $manifest.DeploymentId -and $freshPre.RecoveryAttempt -eq $leaf) {
            Copy-Item -LiteralPath $prePath -Destination (Join-Path $attempt 'OutcomePreInstall.json') -ErrorAction Stop
        }
        if ($freshRunner -and $freshRunner.DeploymentId -eq $manifest.DeploymentId -and $freshRunner.Recovery.Attempt -eq $leaf) {
            Copy-Item -LiteralPath $resultPath -Destination (Join-Path $attempt 'OutcomeRunner.json') -ErrorAction Stop
        }
        . (Join-Path $stage 'OSDStageDeliveryReport.ps1')
        $currentManifest=Read-OSDStageRecoveryJson $manifestPath
        $reportRecord=if ($freshRunner -and $freshRunner.DeploymentId -eq $manifest.DeploymentId) { $freshRunner } else { $freshPre }
        if ($reportRecord) {
            $reportPhase=if ($reportRecord.Phase -eq 'PreInstall') { 'PreInstall' } elseif ($reportRecord.Recovery) { 'ManualRecovery' } else { 'SetupComplete' }
            Write-OSDStageDeliveryReport -Result $reportRecord -Manifest $currentManifest -Directory $directory -Phase $reportPhase
            foreach ($name in @('DeliveryReport.json','DeliveryReport.html')) {
                Copy-Item -LiteralPath (Join-Path $directory $name) -Destination (Join-Path $attempt ('Outcome'+$name)) -ErrorAction Stop
            }
        }
    } catch {
        Write-Warning 'Recovery outcome recorded, but report/archive refresh failed. Inspect Attempt.json and runtime results.'
    }
}

function Invoke-ManualSystemRecovery {
    param([string]$Stage,[string]$Directory,[string]$DeploymentId,[string]$Digest)
    $root = Initialize-RecoveryRoot $Directory
    $taskName = 'OSDStage-ManualRecovery-' + ([guid]$DeploymentId).ToString('N')
    $token = [guid]::NewGuid().ToString('N')
    $workerLog = Join-Path $root "Worker-$token.log"
    if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) {
        throw "An existing demand-only recovery task must be inspected first: $taskName"
    }
    $scriptFile = Join-Path $Stage 'Retry-OSDStage.ps1'
    $exe = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $args = '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "{0}" -SystemWorker -PlanDigest {1} -WorkerToken {2}' -f $scriptFile,$Digest,$token
    $action = New-ScheduledTaskAction -Execute $exe -Argument $args -WorkingDirectory $Stage
    $principal = New-ScheduledTaskPrincipal -UserId 'S-1-5-18' -LogonType ServiceAccount -RunLevel Highest
    $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
    $registered = $false
    $started = $false
    $terminal = $false
    $read = 0
    $lastFeedback=[datetime]::UtcNow
    $watch=[Diagnostics.Stopwatch]::StartNew()
    try {
        Register-ScheduledTask -TaskName $taskName -Action $action -Principal $principal -Settings $settings -Description 'Manually requested OSDStage recovery. No triggers or automatic retries.' -ErrorAction Stop | Out-Null
        $registered = $true
        $before = (Get-ScheduledTaskInfo -TaskName $taskName).LastRunTime
        Start-ScheduledTask -TaskName $taskName -ErrorAction Stop
        $started = $true
        Write-Host "Manual SYSTEM worker started. No automatic retry or reboot. Log: $workerLog" -ForegroundColor Cyan
        $deadline = [datetime]::UtcNow.AddSeconds(90)
        do {
            Start-Sleep -Seconds 2
            $previousRead=$read
            Show-RecoveryProgress -Root $root -Token $token -Read ([ref]$read)
            if ($read -ne $previousRead) { $lastFeedback=[datetime]::UtcNow }
            $task = Get-ScheduledTask -TaskName $taskName -ErrorAction Stop
            $info = Get-ScheduledTaskInfo -TaskName $taskName -ErrorAction Stop
            if ($task.State -notin @('Running','Queued') -and $info.LastRunTime -gt $before) { $terminal = $true; break }
            if ($task.State -notin @('Running','Queued') -and [datetime]::UtcNow -gt $deadline) { throw 'No confirmed task execution. Inspect the task and logs; do not retry automatically.' }
            if (([datetime]::UtcNow-$lastFeedback).TotalSeconds -ge 15) {
                Write-Host ('Worker {0} | elapsed {1} | waiting for next progress event' -f $task.State,$watch.Elapsed.ToString('hh\:mm\:ss')) -ForegroundColor DarkCyan
                $lastFeedback=[datetime]::UtcNow
            }
        } while ($true)
        Show-RecoveryProgress -Root $root -Token $token -Read ([ref]$read)
        try {
        $pointer=Join-Path $root "Worker-$token.attempt"
        if (Test-Path -LiteralPath $pointer -PathType Leaf) {
            $leaf=(Get-Content -LiteralPath $pointer -Raw).Trim()
            if ($leaf -match '^Attempt-[0-9]{8}T[0-9]{6}Z-[a-f0-9]{8}$') {
                $outcome=Read-OSDStageRecoveryJson (Join-Path (Join-Path $root $leaf) 'Attempt.json')
                if ($outcome -and $outcome.DeploymentId -eq $DeploymentId -and $outcome.Attempt -eq $leaf) {
                    Write-Host ("Recovery: {0} | Preserved: {1} | Recovered: {2}/{3} | Restart recorded: {4}" -f $outcome.Status,$outcome.PreservedCount,$outcome.RecoveredCount,$outcome.RetryCount,$outcome.RebootRequired)
                    Write-Host "Current report: $(Join-Path $Directory 'DeliveryReport.html')"
                }
            }
        }
        } catch { Write-Warning "Unable to display final attempt summary; inspect $Directory." }
        Write-Host "Recovery task result: $($info.LastTaskResult)"
        if ($info.LastTaskResult -ne 0) { throw "Recovery worker returned $($info.LastTaskResult). Inspect its log and Latest.json. Details: $workerLog" }
    } finally {
        if ($registered -and ($terminal -or -not $started)) {
            Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction Stop
        } elseif ($registered) {
            Write-Warning "Task execution is not confirmed complete; inspect $taskName. It has no triggers."
        }
    }
}

try {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = [Security.Principal.WindowsPrincipal]::new($identity)
    $isSystem = $identity.User.Value -eq 'S-1-5-18'
    if ((Test-Path -LiteralPath 'HKLM:\SYSTEM\CurrentControlSet\Control\MiniNT') -or -not [Environment]::Is64BitProcess -or
        ($env:PROCESSOR_ARCHITEW6432 -and $env:PROCESSOR_ARCHITEW6432 -ne $env:PROCESSOR_ARCHITECTURE) -or
        (-not $isSystem -and -not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator))) {
        throw 'Manual recovery requires native 64-bit Windows PowerShell in deployed Windows, elevated as an administrator or SYSTEM.'
    }
    if ($SystemWorker) {
        Assert-OSDStageRecoveryContext
        if ($PlanOnly -or $PlanDigest -notmatch '^[A-Fa-f0-9]{64}$' -or $WorkerToken -notmatch '^[a-f0-9]{32}$') {
            throw 'Invalid manual SYSTEM worker invocation.'
        }
    } elseif ($PlanDigest -or $WorkerToken) { throw 'Worker arguments are reserved for the manual SYSTEM worker.' }
    $stage = $PSScriptRoot
    $manifestPath = Join-Path $stage 'DeviceManifest.json'
    $manifest = Read-OSDStageRecoveryJson $manifestPath
    if (-not $manifest.Runtime -or -not $manifest.Runtime.ResultPath) { throw 'Deployment runtime configuration is missing.' }
    $resultPath = [IO.Path]::GetFullPath([Environment]::ExpandEnvironmentVariables([string]$manifest.Runtime.ResultPath))
    $directory = Split-Path $resultPath -Parent
    $prePath = Join-Path $directory 'PreInstall.json'
    $active = @(Get-CimInstance Win32_Process -ErrorAction Stop | Where-Object {
        $_.ProcessId -ne $PID -and $_.CommandLine -and
        ($_.CommandLine -match '(?i)Invoke-OSDStage(?:PreInstall|Runner|FinalAction)\.ps1' -or
        ($_.Name -eq 'cmd.exe' -and $_.CommandLine -match '(?i)SetupComplete\.cmd'))
    })
    if ($active.Count) { throw 'SetupComplete or an OSDStage runtime is still active. Wait for it to finish.' }
    if ($isSystem -and -not $PlanOnly) {
        $recoveryRoot = Initialize-RecoveryRoot $directory
        $lock = [IO.File]::Open((Join-Path $recoveryRoot 'Recovery.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
        if ($SystemWorker) {
            Start-Transcript -LiteralPath (Join-Path $recoveryRoot "Worker-$WorkerToken.log") -ErrorAction Stop | Out-Null
            $transcribing = $true
        }
    }
    $digestFiles = @($manifestPath,$resultPath,$prePath)
    $digest = Get-RecoveryPlanDigest $digestFiles
    if ($SystemWorker -and $digest -ne $PlanDigest) { throw 'Deployment evidence changed after operator confirmation. Review a new plan manually.' }
    $previous = Read-OSDStageRecoveryJson $resultPath
    $previousPre = Read-OSDStageRecoveryJson $prePath
    $plan = Get-OSDStageRecoveryPlan -Manifest $manifest -PreviousResult $previous -PreviousPreInstall $previousPre
    if ((Get-RecoveryPlanDigest $digestFiles) -ne $digest) { throw 'Deployment evidence changed while planning. Review a new plan manually.' }
    Write-Host "Deployment: $($manifest.DeploymentId) | Original: $($plan.InitialStatus) | Last: $($plan.PreviousStatus)"
    Write-Host "Preserve $($plan.PreservedIds.Count); retry $($plan.PendingIds.Count)." -ForegroundColor Cyan
    $plan.PendingIds | ForEach-Object { Write-Host "  $_" }
    if ($plan.PendingIds.Count -eq 0) { Write-Host 'No recovery is needed.' -ForegroundColor Green; exit 0 }
    if ($PlanOnly) { exit 0 }
    Write-Warning 'Failed/custom actions may have partially changed the device. Confirm prerequisites and review those actions before retrying.'
    if (-not $SystemWorker -and (Read-Host 'Type RETRY to continue') -cne 'RETRY') { Write-Host 'Recovery cancelled.'; exit 0 }
    if ((Get-RecoveryPlanDigest $digestFiles) -ne $digest) { throw 'Deployment evidence changed after planning. Review a new plan manually.' }
    if (-not $isSystem) {
        Invoke-ManualSystemRecovery -Stage $stage -Directory $directory -DeploymentId $manifest.DeploymentId -Digest $digest
        exit 0
    }
    $attempt = Join-Path (Join-Path $directory 'Recovery') ('Attempt-' + [datetime]::UtcNow.ToString('yyyyMMddTHHmmssZ') + '-' + [guid]::NewGuid().ToString('N').Substring(0,8))
    New-Item -ItemType Directory -Path $attempt -Force | Out-Null
    # Immutable local evidence for the preceding attempt; keep logs with results.
    Get-ChildItem -LiteralPath $directory -File | Where-Object Name -ne 'Recovery.lock' | ForEach-Object {
        Copy-Item -LiteralPath $_.FullName -Destination $attempt -ErrorAction Stop
    }
    if ($previous) { Copy-Item -LiteralPath $resultPath -Destination (Join-Path $attempt 'PreviousRunner.json') }
    (Get-FileHash -LiteralPath $manifestPath -Algorithm SHA256).Hash | Set-Content -LiteralPath (Join-Path $attempt 'Manifest.sha256') -Encoding ASCII
    $logPath = [Environment]::ExpandEnvironmentVariables([string]$manifest.Runtime.LogPath)
    if (Test-Path -LiteralPath $logPath -PathType Leaf) { Copy-Item -LiteralPath $logPath -Destination (Join-Path $attempt 'PreviousRuntime.log') }
    $plan = Get-OSDStageRecoverySnapshotPlan -StagedPath $stage -AttemptPath $attempt
    $attemptRecord=[ordered]@{
        SchemaVersion=1;DeploymentId=[string]$manifest.DeploymentId;Attempt=(Split-Path $attempt -Leaf)
        Trigger='Manual';Status='Running';StartedAtUtc=[datetime]::UtcNow.ToString('o');CompletedAtUtc=$null
        InitialStatus=$plan.InitialStatus;PreviousStatus=$plan.PreviousStatus
        InitialSucceededCount=$plan.InitialSucceededCount;PreservedCount=$plan.PreservedIds.Count
        RetryCount=$plan.PendingIds.Count;RecoveredCount=0
        PreInstallStatus='NotRun';RunnerStatus='NotRun';FailurePhase=$null
        SuccessfulPackageCount=$null;FailedPackageCount=$null;SkippedPackageCount=$null;RebootRequired=$null
    }
    Save-OSDStageRecoveryAttempt -AttemptPath $attempt -Record $attemptRecord
    if ($SystemWorker) {
        (Split-Path $attempt -Leaf) | Set-Content -LiteralPath (Join-Path $recoveryRoot "Worker-$WorkerToken.attempt") -Encoding ASCII -ErrorAction Stop
    }
    Write-OSDStageRecoveryProgress -AttemptPath $attempt -Phase Recovery -Package "Preserving $($plan.PreservedIds.Count) packages; retrying $($plan.PendingIds.Count)" -State Started
    $attemptPhase='PreInstall'
    $powerShell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $started = [datetime]::UtcNow
    & $powerShell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $stage 'Invoke-OSDStagePreInstall.ps1') -StagedPath $stage -RecoveryAttemptPath $attempt
    $preExit = $LASTEXITCODE
    $newPre = Read-OSDStageRecoveryJson $prePath
    if ($preExit -ne 0 -or -not $newPre -or $newPre.Status -notin @('Succeeded','CompletedWithErrors') -or
        $newPre.DeploymentId -ne $manifest.DeploymentId -or $newPre.RecoveryAttempt -ne (Split-Path $attempt -Leaf) -or
        ([datetime]$newPre.StartedAtUtc).ToUniversalTime() -lt $started) {
        throw "Recovery acquisition did not complete successfully. Original Runner result is retained; inspect $attempt and PreInstall.json."
    }
    $attemptPhase='Runner'
    Write-OSDStageRecoveryProgress -AttemptPath $attempt -Phase Preparation -Package 'Content preparation' -State $newPre.Status
    & $powerShell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $stage 'Invoke-OSDStageRunner.ps1') -StagedPath $stage -RecoveryAttemptPath $attempt
    $code = $LASTEXITCODE
    $latest = Read-OSDStageRecoveryJson $resultPath
    if (-not $latest -or $latest.DeploymentId -ne $manifest.DeploymentId -or $latest.Recovery.Attempt -ne (Split-Path $attempt -Leaf) -or $latest.Status -notin @('Succeeded','Failed')) { throw 'Recovery has no matching terminal Runner result.' }
    $attemptPhase='Finalization'
    $attemptStatus=if ($latest.Status -eq 'Succeeded' -and $code -eq 0) { 'Succeeded' } else { 'Failed' }
    $terminalFailurePhase=if ($attemptStatus -eq 'Failed') { 'Runner' } else { $null }
    Complete-RecoveryAttempt -Status $attemptStatus -FailurePhase $terminalFailurePhase
    Write-OSDStageRecoveryProgress -AttemptPath $attempt -Phase Recovery -Package 'Manual attempt' -State $attemptStatus
    Write-Host "Recovery: $($latest.Status) | Succeeded: $($latest.SuccessfulPackageCount)/$($latest.ExpectedPackageCount) | Restart needed (recorded): $($latest.RebootRequired)"
    Write-Host "Current report: $(Join-Path $directory 'DeliveryReport.html')"
    Write-Host "Previous attempt evidence: $attempt"
    if ($latest.Status -ne 'Succeeded' -or $code -ne 0) { exit 1 }
    exit 0
}
catch {
    $message=$_.Exception.Message
    if ($attemptRecord) {
        try {
            Complete-RecoveryAttempt -Status Failed -FailurePhase $attemptPhase
            Write-OSDStageRecoveryProgress -AttemptPath $attempt -Phase Recovery -Package 'Manual attempt' -State Failed -FailureType $attemptPhase
        } catch { Write-Warning 'Could not finalize recovery evidence; inspect the retained attempt and worker log.' }
    }
    Write-Host "Recovery stopped: $message" -ForegroundColor Red
    exit 1
}
finally { if ($transcribing) { try { Stop-Transcript | Out-Null } catch {} }; if ($lock) { $lock.Dispose() } }
