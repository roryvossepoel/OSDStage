"""Build the workflow as accessible HTML from the reviewed module docs and guide copy."""
from html import escape
from pathlib import PureWindowsPath
import re


def block(source, language, starts_with):
    """Match a documented example by its start, never by its order on the page."""
    pattern = rf'^```{language}\n(.*?)\n```[ \t]*$'
    matches = [s for s in re.findall(pattern, source, re.M | re.S) if s.startswith(starts_with)]
    if len(matches) != 1:
        raise ValueError(f'Workflow needs one documented {language} example starting with {starts_with!r}')
    return matches[0]


def documentation(root):
    def read(name):
        return (root / 'docs' / name).read_text(encoding='utf-8-sig')

    runtime = read('runtime.md')
    guide = read('getting-started.md')
    updates = read('windows-update.md')
    latest = block(runtime, 'text', '%ProgramData%\\OSDStage\\Results\\').strip()
    paths = {
        'staging': block(runtime, 'text', '<Windows target>').splitlines()[0].rstrip('\\'),
        'client_log': block(runtime, 'text', '<cache volume>').strip(),
        'runtime_log': block(runtime, 'text', '%ProgramData%\\OSDStage\\Logs\\').strip(),
        'latest': latest,
        'results': str(PureWindowsPath(latest).parent),
    }
    examples = {
        'validation': ('Check the deployment in WinPE', block(guide, 'powershell', 'Test-OSDStageDeployment -ThrowOnFailure')),
        'updates': ('Inspect update results in Windows', block(updates, 'powershell', '$wu = Get-Content')),
        'report': ('Open the default report in Windows', block(guide, 'powershell', '$results = Join-Path')),
    }
    return paths, examples


def guide_text(text, paths):
    # Both guides allow only inline code and named path references.
    return re.sub(r'`([^`]+)`', r'<code>\1</code>', escape(text.format(**paths)))


def render_workflow(template, root, steps, symptoms):
    paths, examples = documentation(root)

    def example(key):
        if not key:
            return ''
        label, code = examples[key]
        return f'''<details class="flow-example">
          <summary>{escape(label)}</summary>
          <div class="code-block"><div class="code-heading"><span>PowerShell</span>
            <button type="button" class="copy-code" hidden>Copy</button></div>
            <pre><code>{escape(code)}</code></pre>
          </div>
        </details>'''

    def icon(name):
        return f'<svg aria-hidden="true" viewBox="0 0 24 24"><use href="#flow-{name}"/></svg>'

    groups = []
    articles = []
    for index, step in enumerate(steps, 1):
        key = step['id']
        if not re.fullmatch(r'[a-z][a-z-]*', key) or f'id="art-{key}"' not in template:
            raise ValueError(f'Invalid workflow step or missing illustration: {key}')
        phase, title = escape(step['phase']), escape(step['title'])
        url, label = map(escape, step['link'])
        if not re.fullmatch(r'[a-z-]+\.html(?:#[a-z-]+)?', url):
            raise ValueError(f'Workflow links should point to a local guide: {url}')
        optional = '<span class="flow-optional">Optional</span>' if step.get('optional') else ''
        if not groups or groups[-1][0] != phase:
            groups.append((phase, index, []))
        groups[-1][2].append(
            f'<li><a href="#{key}"><span class="flow-number">{index}</span>'
            f'<span>{title}</span>{icon("arrow")}</a></li>')
        automatic = phase == 'SetupComplete'
        action = 'What runs' if automatic else 'What to do'
        articles.append(f'''<article class="flow-step" id="{key}" aria-labelledby="title-{key}">
          <header class="flow-head">
            <div>
              <p class="flow-meta">Step {index} of {len(steps)} <span>·</span> {phase} {optional}</p>
              <h2 tabindex="-1" id="title-{key}">{title}</h2>
              <p class="flow-intro">{guide_text(step['intro'], paths)}</p>
            </div>
            <svg class="flow-art" viewBox="0 0 228 154" aria-hidden="true">
              <use href="#flow-device"/>
              <use href="#art-{key}" x="94" y="46" width="40" height="40"/>
            </svg>
          </header>
          <div class="flow-info">
            <section>{icon('action')}<div><h3>{action}</h3><p>{guide_text(step['action'], paths)}</p></div></section>
            <section>{icon('check')}<div><h3>Where to check</h3><p>{guide_text(step['check'], paths)}</p>
              {example(step.get('example'))}</div></section>
            <section>{icon('alert')}<div><h3>If something goes wrong</h3><p>{guide_text(step['failure'], paths)}</p></div></section>
          </div>
          <div class="flow-links">
            <a class="flow-guide" href="{url}">{label}{icon('arrow')}</a>
            <a class="flow-troubleshoot" href="troubleshooting.html#{symptoms[key]}">{icon('help')}Troubleshoot this step</a>
          </div>
        </article>''')

    nav = ''.join(f'<div><h2>{phase}</h2><ol start="{offset}">{"".join(items)}</ol></div>'
                  for phase, offset, items in groups)
    return template.replace('<!-- workflow-nav -->', nav).replace('<!-- workflow-articles -->', '\n'.join(articles))
