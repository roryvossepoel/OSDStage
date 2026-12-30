"""Use the Builder's own Windows presets for the component pages."""
from html import escape
import json
import subprocess


def read_presets(root):
    script = "JSON.stringify(require('./site/builders/core.js').registryPresets)"
    return json.loads(subprocess.check_output(['node', '-p', script], cwd=root))


def update_timing():
    return '''
        <p><a href="windows-update.html">Windows Update</a> runs at the end of SetupComplete.
        The <strong>OOBE updates</strong> preset sets a policy for the next stage.
        If the policy allows it, Windows can install eligible updates during the
        out-of-box experience (OOBE).</p>
        <div class="component-table update-timing">
          <table aria-label="Builder settings for each update stage">
            <thead><tr><th scope="col">Stage</th><th scope="col">Windows Update</th><th scope="col">OOBE updates</th></tr></thead>
            <tbody>
              <tr><td>Setup<wbr>Complete only</td><td>Install updates</td><td>No</td></tr>
              <tr><td>OOBE only</td><td>Leave out</td><td>Yes</td></tr>
              <tr><td>Both stages</td><td>Install updates</td><td>Yes</td></tr>
            </tbody>
          </table>
        </div>
        <p>Choose <strong>Scan only</strong> in Windows Update to check for updates during
        SetupComplete without installing them. With both stages enabled, Windows may find
        nothing left to install during OOBE.</p>'''


def managed_updates():
    return '''
        <p>A successful registry write confirms the policy was set. Installation depends on
        device eligibility, available updates and the policies in effect during OOBE.</p>
        <p>Microsoft supports <a href="https://techcommunity.microsoft.com/blog/windows-itpro-blog/get-ready-for-windows-quality-updates-out-of-the-box/4434498">monthly security updates during OOBE</a>
        on eligible Microsoft Entra joined or hybrid joined Windows 11 devices with the
        January 2026 security update or later.</p>
        <p>For Intune, check <strong>Install Windows quality updates</strong> in the
        <a href="https://learn.microsoft.com/en-us/intune/device-enrollment/windows/setup-status-page#supported-configurations">device Enrollment Status Page (ESP) profile</a>.</p>
        <ul>
          <li><strong>Windows Autopilot</strong> applies the device ESP setting. When enabled,
          Windows checks for monthly security updates after the ESP finishes.</li>
          <li><strong>Without Autopilot registration</strong>, assign the ESP profile and
          update rings to <strong>All Devices</strong> in Intune.</li>
          <li><strong>Autopilot device preparation</strong> skips the ESP. This monthly
          update step is unavailable in that flow.</li>
        </ul>'''


def preset_content(preset):
    row = preset['row']
    if row['type'] != 'DWord' or row['view'] != 'Registry64' or row['value'] not in ('0', '1'):
        raise ValueError(f'Unsupported Windows preset in {preset["id"]}')
    headings = []

    def heading(key, label):
        headings.append((key, label))
        return f'<h2 id="{key}">{label}</h2>'

    oobe = preset['id'] == 'oobe-updates'
    note = f'<p>{escape(preset["note"])}</p>' if preset.get('note') else ''
    support = ''
    if preset.get('support'):
        support = f'<p><strong>Supported versions</strong> · {escape(preset["support"])}</p>'
    note += heading('update-timing', 'When to install updates') + update_timing() if oobe else support
    detail = (escape(preset['detail']) if preset.get('detail') else
              'Leave this preset out to keep the current setting. Choosing <strong>No</strong> explicitly writes <code>0</code>.')
    choices = ''.join(
        f'<li><strong>{label}</strong> ({value}) — {escape(preset["choices"][value])}.</li>'
        for value, label in [(1, 'Yes'), (0, 'No')])

    value = int(row['value'])
    path = row['path'].replace("'", "''")
    name = row['name'].replace("'", "''")
    example = (f"# {preset['comments'][value]}\n"
               f"Add-OSDStageRegistryValue -Path '{path}' `\n"
               f"    -Name '{name}' -Type DWord -Value {value} -Registry64")
    body = f'''
        {note}
        {heading('builder-settings', 'Builder options')}
        <p>In <strong>Components</strong>, open <strong>{escape(preset["title"])}</strong>.
        Choose an option and select <strong>Add to deployment</strong>.</p>
        <p><strong>{escape(preset["question"])}</strong></p>
        <ul>{choices}</ul>
        <p>{detail}</p>
        {support + heading('enrollment', 'With or without Autopilot') + managed_updates() if oobe else ''}
        {heading('powershell-example', 'PowerShell example')}
        <p>To apply the <strong>{"Yes" if value else "No"}</strong> option with PowerShell,
        run this command in WinPE after applying the Windows image.</p>
        <div class="code-block"><div class="code-heading"><span>PowerShell</span>
          <button class="copy-code" type="button" hidden>Copy</button></div>
          <pre><code data-language="powershell">{escape(example, quote=False)}</code></pre></div>
        <p>SetupComplete writes <code>{escape(row["name"])}</code> as a DWORD in the
        64-bit registry view. See <a href="registry-staging.html">Registry settings</a>
        for details about staging and verification.</p>'''
    return body, headings
