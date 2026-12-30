"""Build local troubleshooting guides with the same reviewed inputs as the workflow."""
from collections import Counter
from html import escape
import json
import re
from workflow import block, documentation, guide_text


def diagnostics(root, examples):
    def read(name):
        return (root / 'docs' / name).read_text(encoding='utf-8-sig')

    guide = read('getting-started.md')
    # Only the read-only preview is offered as a copyable recovery command.
    plan = block(read('faq.md'), 'powershell', '& "$env:windir\\Temp\\OSDStage\\Retry-OSDStage.ps1" -PlanOnly')
    if plan.strip() != r'& "$env:windir\Temp\OSDStage\Retry-OSDStage.ps1" -PlanOnly':
        raise ValueError('The documented recovery preview has changed. Review it before publishing.')

    return {
        'target': ('List Windows volumes', r"""Get-Volume | Where-Object {
    $_.DriveLetter -and $_.DriveLetter -ne 'X' -and
    (Test-Path -LiteralPath "$($_.DriveLetter):\Windows\System32\Config\SYSTEM")
} | Select-Object DriveLetter, FileSystemLabel, Size"""),
        'repository': ('Check the selected repository IDs', r"""$ids = (Read-Host 'Package IDs separated by commas') -split '\s*,\s*'
$target = Read-Host 'Windows volume root in WinPE (for example D:\)'
$check = Test-OSDStageRepositoryAvailability -Name $ids -WindowsPath $target
$check.Packages | Format-List Name, Available, Source, CatalogStatus, CatalogDetail, CacheDetail"""),
        'validation-errors': ('List failed checks', r"""$target = Read-Host 'Windows volume root in WinPE (for example D:\)'
$check = Test-OSDStageDeployment -WindowsPath $target
$check | Format-List Valid, WindowsPath, PackageCount, OfflineReady
$check.Checks | Where-Object { $_.Required -and -not $_.Passed } |
    Format-List Name, AppId, Message"""),
        'offline': ('Inspect the USB cache', block(guide, 'powershell', 'Get-OSDStageCacheHealth -Offline')),
        'hook': ('Inspect the SetupComplete hook', r"""$hook = Join-Path $env:windir 'Setup\Scripts\SetupComplete.cmd'
if (Test-Path -LiteralPath $hook) {
    Select-String -LiteralPath $hook -Pattern 'OSDStage'
} else {
    Write-Warning "Missing $hook"
}"""),
        'events': ('Find acquisition events', block(guide, 'powershell', '$Log = Join-Path')),
        'runtime': ('Read the latest log entries', r"""$log = Join-Path $env:ProgramData 'OSDStage\Logs\Runtime.log'
Get-Content -LiteralPath $log -Tail 40"""),
        'packages': ('Inspect package outcomes', block(guide, 'powershell', '$Result = Get-Content -LiteralPath')),
        'updates': ('Inspect completed update results', examples['updates'][1]),
        'report-status': ('Read the report status', block(read('manual-recovery.md'), 'powershell', '$results = Join-Path')),
        'plan': ('Preview the recovery plan', plan),
    }


def icon(name):
    return f'<svg aria-hidden="true" viewBox="0 0 24 24"><use href="#ts-{name}"/></svg>'


def render_troubleshooting(template, root, steps):
    issues = json.loads((root / 'build/troubleshooting.json').read_text(encoding='utf-8'))
    paths, examples = documentation(root)
    commands = diagnostics(root, examples)
    by_step = {step['id']: (n, step) for n, step in enumerate(steps, 1)}
    primary = {}
    counts = Counter()
    cards = []
    for issue in issues:
        key, step_id = issue['id'], issue['step']
        number, step = by_step[step_id]
        phase = step['phase']
        counts[phase] += 1
        if not issue.get('secondary'):
            if step_id in primary:
                raise ValueError(f'Two primary symptoms for workflow step {step_id}')
            primary[step_id] = key
        if not re.fullmatch('[a-z-]+', key) or f'id="ts-{issue["icon"]}"' not in template:
            raise ValueError(f'Invalid symptom ID or missing artwork: {key}')
        url, label = issue['link']
        if not re.fullmatch(r'(?:[a-z-]+\.html(?:#[a-z-]+)?|#[a-z-]+)', url):
            raise ValueError(f'Expected a local troubleshooting link: {url}')
        name, code = commands[issue['command']]
        context = 'WinPE' if phase == 'WinPE' else 'Windows'
        note = 'Run in the same WinPE session with OSDStage loaded.' if context == 'WinPE' else (
            'Run in Windows PowerShell on the deployed device. Adjust any default paths to match your deployment.')
        if key == 'manual-recovery':
            note = 'This preview lists pending work without starting a retry.'
        checks = ''.join(f'<li>{guide_text(item, paths)}</li>' for item in issue['checks'])
        errors = escape('|'.join(issue.get('errors', [])))
        cards.append(f'''<details class="issue" id="{key}" data-phase="{escape(phase)}" name="symptoms" data-errors="{errors}">
          <summary>
            <span class="issue-icon">{icon(issue['icon'])}</span>
            <span class="issue-title"><strong>{escape(issue['title'])}</strong><small>{escape(issue['hint'])}</small></span>
            <span class="issue-phase">{escape(phase)}</span>
          </summary>
          <div class="issue-body">
            <h3>Likely cause</h3>
            <p>{guide_text(issue['cause'], paths)}</p>
            <h3>What to check</h3>
            <ol>{checks}</ol>
            <details class="check-command">
              <summary>{icon('terminal')}<span>{escape(name)}</span></summary>
              <p>{note}</p>
              <div class="code-block">
                <div class="code-heading"><span>PowerShell · {context}</span><button type="button" class="copy-code" hidden>Copy</button></div>
                <pre><code>{escape(code)}</code></pre>
              </div>
            </details>
            <div class="issue-action"><h3>Next step</h3><p>{guide_text(issue['action'], paths)}</p>
              <a class="text-link" href="{escape(url)}">{escape(label)}</a>
            </div>
            <div class="issue-tools">
              <a class="issue-workflow" href="deployment-workflow.html#{step_id}">{icon('flow')}<span>Step {number} · {escape(step['title'])}</span></a>
              <button type="button" class="issue-copy" hidden>{icon('link')}<span>Copy link</span></button>
            </div>
          </div>
        </details>''')

    if set(primary) != set(by_step):
        raise ValueError(f'Missing workflow guidance for {set(by_step) - set(primary)}')
    filters = []
    for phase, count in [('all', len(issues)), *counts.items()]:
        title = 'All symptoms' if phase == 'all' else phase
        filters.append(f'''<button type="button" data-phase-filter="{escape(phase)}" aria-pressed="{str(phase == 'all').lower()}">
          {icon(phase.lower().replace(' ', '-'))}<span>{escape(title)}</span><span class="phase-count">{count}</span></button>''')

    locations = [
        ('Runtime log', paths['runtime_log']),
        ('Deployment result', paths['latest']),
        ('Delivery report', paths['results'] + r'\DeliveryReport.html'),
        ('USB cache log', paths['client_log']),
    ]
    def wrap_path(path):
        return '\\<wbr>'.join(escape(path).split('\\'))

    files = ''.join(f'<div><dt>{label}</dt><dd><code>{wrap_path(path)}</code></dd></div>' for label, path in locations)
    page = (template.replace('<!-- symptom-filters -->', '\n'.join(filters))
            .replace('<!-- symptom-guides -->', '\n'.join(cards))
            .replace('<!-- symptom-files -->', files))
    return page, primary
