# Retry a failed deployment

> **Planned for 1.1.0.** [Check release availability](release-status.md). The staging module includes recovery support automatically in compatible builds. The original deployment must have `Runtime.ManualRecovery` set to `true` in `DeviceManifest.json`. Installing a newer module on the deployed PC cannot enable recovery retrospectively.

Use the recovery script on the deployed PC after SetupComplete finishes and before the first user signs in. It preserves completed package results and shows which packages it would try again. A restart never starts recovery automatically.

## Check the result first

Open the [delivery report](delivery-report.md) and review the execution status, package results and runtime log. The default paths are `%ProgramData%\OSDStage\Results\DeliveryReport.html` and `%ProgramData%\OSDStage\Logs\Runtime.log`. For custom paths, the report sits beside the runtime result specified by `Runtime.ResultPath` in the staged `DeviceManifest.json`. The log path is in `Runtime.LogPath`.

| Recorded state | Next step |
| --- | --- |
| Execution succeeded and the report shows **Attention** | Review the summary and evidence checks. A recorded restart, a follow-up scan or missing evidence can explain the warning. These alone do not require a retry. |
| Execution failed | Identify the failed or skipped packages and correct the cause. Check whether a partially completed installer or custom script can safely run again. |
| PreInstall failed before Runner started | Verify the acquisition failure. The plan can include the whole queue because there are no confirmed installation results. |
| Still running, interrupted or unclear | Check the log and running processes. Wait for active work to finish. Investigate an incomplete result before attempting recovery. |

The retry unit is a **package**. The plan preserves successful packages except a deferred Windows Update pass. Failed and skipped packages, plus any missing package in an otherwise valid failed run, remain pending. A configuration package can contain several operations. Review all of them before repeating it.

Keep the original staging folder, results and logs intact. Restore required network access and any source media. For a manifest mismatch, invalid signature or unexpected hash, establish which source is trustworthy before continuing. Never edit evidence to force the retry.

## Review and run the plan

On the deployed PC, open **native 64-bit Windows PowerShell** as an administrator or Local SYSTEM. In OOBE, where available, press **Shift+F10**, then enter `powershell.exe -NoProfile`. No module import is required.

1. Preview the plan without changing the device.

   ```powershell
   & "$env:windir\Temp\OSDStage\Retry-OSDStage.ps1" -PlanOnly
   ```

2. Check the deployment ID, the number of preserved packages and each ID listed for retry. A deferred Windows Update pass still counts as pending. If the script is missing, verify the staging version and cleanup status. Do not copy a script from another deployment.

3. When each listed action is safe to repeat, run the script again.

   ```powershell
   & "$env:windir\Temp\OSDStage\Retry-OSDStage.ps1"
   ```

4. Review the current plan and type **RETRY** to confirm one attempt. Any other response cancels it. If the script reports `No recovery is needed.`, there is no pending work.

An administrator starts a temporary, on-demand SYSTEM task. A Local SYSTEM session runs the attempt directly. Recovery skips the configured final power action. It never repeats Windows Setup.

### If the script stops

| Message or symptom | What to check |
| --- | --- |
| The script or helper is missing | Verify the original module version and retained files under `%windir%\Temp\OSDStage`. A successful run with normal cleanup can remove them. |
| An active runtime or an incomplete result is detected | Check the log and running processes. Never start overlapping attempts. |
| The evidence changed after planning | Verify the deployment ID and the latest results, then run `-PlanOnly` again. |
| The SYSTEM worker reports a failure or stops showing progress | Inspect the task state, `Recovery\Worker-*.log` and the matching `Recovery\Attempt-*\Attempt.json`. A task with unconfirmed completion can remain registered without triggers. |

Use the configured result directory for these relative paths. If no attempt folder exists, inspect the original log and console error before proceeding.

## Verify the outcome

Reopen the report and compare **Original deployment**, **Manual attempts** and **Original vs current package outcomes**. For example, when four of five packages succeeded initially, a successful retry of the remaining package should show five successes, four preserved results and one recovered package. The original failure stays in the history.

If the HTML report is unavailable, inspect the JSON. Adjust the first line for a custom result directory.

```powershell
$results = Join-Path $env:ProgramData 'OSDStage\Results'
$report = Get-Content -LiteralPath (Join-Path $results 'DeliveryReport.json') -Raw | ConvertFrom-Json
$report | Format-List DeploymentId, Phase, ExecutionStatus, Status, RebootRequired
$report.RecoveryHistory.Attempts |
    Format-Table Status, PreservedCount, RetryCount, RecoveredCount, FailurePhase
```

Each recorded attempt has a folder under `Recovery\Attempt-*` in the result directory. Start with `Attempt.json` if an attempt failed. When preparation fails before Runner starts, the previous Runner result can remain in place. Compare attempt IDs and timestamps before relying on `Latest.json`. Preserve the logs and review them for sensitive information before sharing.

## What stays on disk?

Each attempt saves the previous Runner result as `PreviousRunner.json`, the preparation result as `PreInstall.json` and the configured log as `PreviousRuntime.log` when available. It also keeps matching delivery reports and package results for this deployment. Each optional JSON or HTML report can be up to 10 MiB. Files from other tools, unrelated subfolders and component reports without a matching deployment ID stay out of the snapshot. Use regular files and directories for recovery evidence. Recovery stops if a selected file or its parent redirects through a symbolic link or junction.

A normal successful deployment with `CleanupMode OnSuccess` removes temporary staging. OSDStage retains staging after a manual recovery, including a successful one. A Wi-Fi import can remove its credential-bearing configuration even on failure. Confirm that required inputs still exist before another attempt. See [runtime and cleanup](runtime.md#cleanup-policy).
