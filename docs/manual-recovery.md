# Retry a failed deployment

> **OSDStage 1.0.1 Preview 5** · This procedure applies only to deployments that staged manual recovery. OSDStage 1.0.0 does not include it. Installing a newer module in Windows cannot add recovery to an earlier deployment.

Use the recovery script on the deployed PC after SetupComplete finishes and before the first user signs in. It preserves completed package results and shows which packages it would try again. A restart never starts recovery automatically.

## Check the result first

Open the [delivery report](delivery-report.md) and review the execution status, package results and runtime log. The default paths are `%ProgramData%\OSDStage\Results\DeliveryReport.html` and `%ProgramData%\OSDStage\Logs\Runtime.log`. For custom paths, the report sits beside the runtime result specified by `Runtime.ResultPath` in the staged `DeviceManifest.json`. The log path is in `Runtime.LogPath`.

| Recorded state | Next step |
| --- | --- |
| Execution succeeded and the report shows **Attention** | Review the summary and evidence checks. A recorded restart, a follow-up scan or missing evidence can explain the warning. A restart after completion does not update the recorded result. |
| Execution failed | Identify the failed or skipped packages and correct the cause. Check whether a partially completed installer or custom script can safely run again. |
| PreInstall failed before Runner started | Verify the acquisition failure. The plan can include the whole queue because there are no confirmed installation results. |
| Still running, interrupted or unclear | Check the log and running processes. Wait for active work to finish. Investigate an incomplete result before attempting recovery. |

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

An administrator starts a temporary, on-demand SYSTEM task. A Local SYSTEM session can run the attempt directly. Recovery does not repeat Windows Setup or request a restart. If a task stops reporting progress, inspect its state and worker log before taking further action.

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

A normal successful deployment with `CleanupMode OnSuccess` removes temporary staging. Preview 5 retains staging after a manual recovery, including a successful one. A Wi-Fi import can remove its credential-bearing configuration even on failure. Confirm that required inputs still exist before another attempt. See [runtime and cleanup](runtime.md#cleanup-policy).
