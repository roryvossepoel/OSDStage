"""Build the searchable reference from the same functions and help as the module."""
from collections import Counter
from html import escape
import json
import re
import subprocess

from command_builder import builder_target
from component_guides import guide_for_command


ICONS = {
    'all': 'all', 'Session': 'terminal', 'Apps': 'apps', 'Settings': 'settings',
    'Repository packages': 'package', 'Validation and results': 'check',
    'App cache': 'download', 'Cache management': 'cache', 'Authoring': 'author'
}


def icon(key):
    return f'<svg aria-hidden="true" viewBox="0 0 24 24"><use href="#cmd-{key}"/></svg>'


def code(text):
    return f'<code>{escape(str(text))}</code>'


def syntax(command):
    """Show every parameter set separately, including per-set mandatory flags."""
    types = {p['name']: p['type'] for p in command['parameters']}
    blocks = []
    for group in command['sets']:
        tokens = [f'<b>{escape(command["name"])}</b>']
        for field in group['parameters']:
            kind = types[field['name']]
            token = '-' + escape(field['name'])
            if kind.lower() != 'switch':
                token += f' &lt;{escape(kind)}&gt;'
            if not field['required']:
                token = '[' + token + ']'
            tokens.append(f'<span>{token}</span>')
        heading = f'<h5>{escape(group["name"])}</h5>' if len(command['sets']) > 1 else ''
        blocks.append(heading + '<code class="signature">' + ' '.join(tokens) + '</code>')
    return ''.join(blocks)


def parameter(p, sets):
    groups = {group['name']: field['required'] for group in sets
              for field in group['parameters'] if field['name'] == p['name']}
    if not groups:
        raise ValueError(f'Parameter not found in syntax: {p["name"]}')
    required = [name for name, flag in groups.items() if flag]
    label = 'Optional'
    if required:
        label = 'Required' if len(required) == len(groups) else 'Required in ' + ', '.join(required)
    facts = []
    if len(groups) != len(sets):
        facts.append(('Parameter sets', groups.keys()))
    if p['default'] is not None:
        facts.append(('Default', [p['default']]))
    if p['values']:
        facts.append(('Recognized values', p['values']))
    if p['range']:
        facts.append(('Range', [' to '.join(map(str, p['range']))]))
    if p.get('pattern'):
        facts.append(('Pattern', [p['pattern']]))
    if p.get('aliases'):
        facts.append(('Aliases', p['aliases']))
    rows = ''.join(f'<div><dt>{key}</dt><dd>{" ".join(map(code, values))}</dd></div>'
                   for key, values in facts)
    facts_html = f'<dl>{rows}</dl>' if rows else ''
    name = escape(p['name'])
    badge = 'required' if required else 'optional'
    return f'''<div class="command-parameter" data-parameter="{name}">
          <h4>{code('-' + p['name'])}<span class="param-kind">{escape(p['type'])}</span>
            <span class="param-badge {badge}">{escape(label)}</span></h4>
          <p>{escape(p['description'])}</p>{facts_html}
        </div>'''


def example(item, number):
    return f'''<div class="command-example">
          <p>{escape(item['remarks'])}</p>
          <div class="code-block">
            <div class="code-heading"><span>PowerShell · Example {number}</span><button class="copy-code" type="button" hidden>Copy</button></div>
            <pre><code>{escape(item['code'])}</code></pre>
          </div>
        </div>'''


def render_command(command):
    name = command['name']
    if not re.fullmatch(r'[A-Za-z]+-OSDStage[A-Za-z0-9]*', name):
        raise ValueError(f'Invalid public command name: {name}')
    url = builder_target(name)
    builder = ''
    if url:
        title = 'View in catalog' if '/browse/' in url else 'Open Builder'
        builder = f'<a class="text-link" href="{escape(url)}">{title}</a>'
    guide = guide_for_command(name)
    if guide:
        builder += f'<a class="text-link" href="components/{guide.slug}.html">Component guide</a>'
    category = escape(command['category'])
    display_name = name.replace('OSDStage', 'OSDStage<wbr>')
    params = ''.join(parameter(p, command['sets']) for p in command['parameters'])
    examples = ''.join(example(item, i) for i, item in enumerate(command['examples'], 1))
    if not examples or not command['sets']:
        raise ValueError(f'Examples or syntax missing for {name}')
    signature = syntax(command)
    overview = f'''<p>{escape(command['description'])}</p>
        <h4>Where to run</h4><p>{escape(command['environment'])}</p>
        <h4>Syntax</h4>{signature}
        <p class="syntax-note">Square brackets mark optional parameters. Angle brackets show the value type.</p>
        <h4>Output</h4><p>{escape(command['output'])}</p>'''
    sections = [('overview', 'Overview', overview)]
    if params:
        sections.append(('parameters', 'Parameters', params))
    sections.append(('examples', 'Examples', examples))
    tabs = ''.join(f'<button type="button" role="tab" id="{name}-tab-{key}" aria-controls="{name}-{key}">{label}</button>'
                   for key, label, _ in sections)
    panels = ''.join(f'<section class="command-panel" id="{name}-{key}" data-section="{key}"><h3>{label}</h3>{body}</section>'
                     for key, label, body in sections)
    return f'''<details class="command" id="{name}" data-task="{category}" name="commands">
      <summary>
        <span class="command-icon">{icon("terminal")}</span>
        <span class="command-label"><strong>{display_name}</strong><small>{escape(command['synopsis'])}</small></span>
        <span class="command-tag">{category}</span>
      </summary>
      <div class="command-body">
        <div class="command-tabs" role="tablist" aria-label="{name} reference" hidden>{tabs}</div>
        {panels}
        <div class="command-tools">
          {builder}
          <button type="button" class="command-copy-link" hidden>{icon("link")}<span>Copy link</span></button>
        </div>
      </div>
    </details>'''


def render_commands(template, root):
    subprocess.run(['pwsh', '-NoLogo', '-NoProfile', '-NonInteractive', '-File',
                    'build/Export-CommandReference.ps1'], cwd=root, check=True)
    data = json.loads((root / 'dist/command-reference.json').read_text(encoding='utf-8-sig'))
    commands = data['commands']
    counts = Counter(c['category'] for c in commands)
    buttons, options = [], []
    for key, count in [('all', len(commands)), *counts.items()]:
        label = 'All commands' if key == 'all' else escape(key)
        buttons.append(f'''<button type="button" data-category="{escape(key)}" aria-pressed="{str(key == 'all').lower()}">
          {icon(ICONS[key])}<span>{label}</span><span class="command-total">{count}</span>
        </button>''')
        options.append(f'<option value="{escape(key)}">{label} ({count})</option>')
    return (template.replace('<!-- command-categories -->', '\n'.join(buttons))
            .replace('<!-- command-options -->', '\n'.join(options))
            .replace('<!-- command-list -->', '\n'.join(map(render_command, commands))))
