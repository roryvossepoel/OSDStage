"""Build the static Pages site with the same revision's public metadata and icons."""
import hashlib
from html import escape, unescape
import json
import os
import re
from pathlib import Path
import shutil

from command_reference import render_commands
from component_guides import build_guides
from workflow import render_workflow
from troubleshooting import render_troubleshooting

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'dist' / 'site'
SITE_URL = 'https://osdstage.com/'
SHARE_IMAGE = SITE_URL + 'assets/osdstage-share.png'
SHARE_ALT = 'OSDStage — Software and settings, ready before OOBE.'

def preview_title(text):
    """Label only the generated preview artifact, not source or production titles."""
    return re.sub(r'(<title>)(?!Preview \| )', r'\1Preview | ', text, count=1, flags=re.IGNORECASE)

def social_cards(text, route):
    """Share the page's own title and description, even without JavaScript."""
    if route == 'examples/DeliveryReport.html':
        return text
    original_route = route
    if route == 'workspace-preview/index.html':
        route = 'builder/index.html'
    elif route in ('builders/apps-builder.html', 'builders/component.html', 'builders/deployment.html'):
        # These redirects open a hash route in the original Builder.
        route = 'builders/index.html'
    source = text if route == original_route else (ROOT / 'site' / route).read_text(encoding='utf-8')
    head = source.partition('</head>')[0]
    description = re.search(r'<meta name="description" content="([^"]+)"', head, re.I)
    title = re.search(r'<title>(.*?)</title>', head, re.I | re.S)
    if not title or not description:
        raise ValueError(f'Incomplete page head for {route}')
    # Keep one public URL for index pages, including all hash-based Builder views.
    url = SITE_URL + route.removesuffix('index.html')
    common = {
        'title': unescape(title[1]),
        'description': unescape(description[1]),
        'image': SHARE_IMAGE,
        'image:alt': SHARE_ALT,
    }
    graph = {
        'type': 'website', 'site_name': 'OSDStage', 'url': url, **common,
        'image:type': 'image/png', 'image:width': '1200', 'image:height': '630',
    }
    twitter = {'card': 'summary_large_image', **common}
    tags = [
        f'<link rel="canonical" href="{escape(url)}">',
        *(f'<meta property="og:{key}" content="{escape(value)}">' for key, value in graph.items()),
        *(f'<meta name="twitter:{key}" content="{escape(value)}">' for key, value in twitter.items()),
    ]
    return text.replace('</title>', '</title>\n' + '\n'.join(tags) + '\n', 1)

def build():
    if OUT.exists():
        shutil.rmtree(OUT)
    shutil.copytree(ROOT / 'site', OUT)
    reference = OUT / 'commands.html'
    reference.write_text(render_commands(reference.read_text(encoding='utf-8'), ROOT), encoding='utf-8')
    build_guides(ROOT, OUT)
    steps = json.loads((ROOT / 'build/workflow.json').read_text(encoding='utf-8'))
    troubleshooting = OUT / 'troubleshooting.html'
    guide, symptoms = render_troubleshooting(troubleshooting.read_text(encoding='utf-8'), ROOT, steps)
    troubleshooting.write_text(guide, encoding='utf-8')
    workflow = OUT / 'deployment-workflow.html'
    workflow.write_text(render_workflow(workflow.read_text(encoding='utf-8'), ROOT, steps, symptoms), encoding='utf-8')
    # A prerelease must never become the suggested stable Gallery version.
    manifest = (ROOT / 'OSDStage.psd1').read_text(encoding='utf-8-sig')
    version = re.search(r"^\s*ModuleVersion\s*=\s*'(\d+(?:\.\d+){2,3})'\s*$", manifest, re.M)[1]
    if re.search(r"^\s*Prerelease\s*=\s*'[^']+'", manifest, re.M):
        changelog = (ROOT / 'CHANGELOG.md').read_text(encoding='utf-8-sig')
        version = re.search(r'^## (\d+(?:\.\d+){2,3})\s*$', changelog, re.M)[1]
    for name in ('get-started.html', 'builders/base-ui.js', 'builder/base-preview.js'):
        path = OUT / name
        source = path.read_text(encoding='utf-8')
        path.write_text(source.replace('OSDSTAGE_RELEASE_VERSION', version), encoding='utf-8')
    script = OUT / 'assets' / 'site.js'
    source = script.read_text(encoding='utf-8')
    script.write_text(source.replace("const stableVersion = '';", f"const stableVersion = '{version}';"), encoding='utf-8')
    # The preview build can pin GitHub documentation links to the checked-out
    # source commit. Production keeps canonical main links. Never rewrite
    # package/vendor links or release URLs.
    docs_ref = os.environ.get('OSDSTAGE_DOCS_REF', 'main')
    if not re.fullmatch(r'main|[0-9a-f]{40}', docs_ref):
        raise ValueError('Documentation ref must be main or a full commit SHA')
    if docs_ref != 'main':
        pattern = re.compile(r'(https://github\.com/roryvossepoel/OSDStage/(?:blob|tree)/)main(/)(?=CHANGELOG\.md|(?:docs|Examples)(?:/|["\'])|["\'])')
        for path in OUT.rglob('*'):
            if path.suffix not in ('.html', '.js'):
                continue
            original = path.read_text(encoding='utf-8')
            pinned = pattern.sub(lambda m: m[1]+docs_ref+m[2], original)
            if pinned != original:
                path.write_text(pinned, encoding='utf-8')
    # Version the shared header CSS and JavaScript and homepage/report CSS from their actual bytes.
    # This keeps preview updates visible without requiring a hard refresh,
    # while retaining the same relative URLs on root and nested Pages sites.
    versions = {name: hashlib.sha256((OUT / 'assets' / name).read_bytes()).hexdigest()[:16]
                for name in ('site.css', 'site.js', 'home.css', 'report.css', 'workflow.css', 'workflow.js', 'troubleshooting.css', 'troubleshooting.js', 'commands.css', 'commands.js', 'components.css', 'components.js')}
    shared_asset = re.compile(r'((?:href|src)="(?:\.\./)*assets/((?:site|workflow|troubleshooting|commands|components)\.(?:css|js)|(?:home|report)\.css))(?:\?v=[^"#]*)?"')
    # Refresh the Builder and catalog scripts and styles together when their contents change.
    local_asset = re.compile(r'((?:src|href)=")((?:\.\./builders?/)?[\w.-]+\.(?:js|css))(?:\?v=[^"#]*)?"')
    for page in OUT.rglob('*.html'):
        original = page.read_text(encoding='utf-8')
        versioned = shared_asset.sub(lambda match: f'{match[1]}?v={versions[match[2]]}"', original)
        if page.parent.name in ('builders', 'builder', 'catalog'):
            def version_asset(match):
                digest = hashlib.sha256((page.parent / match[2]).read_bytes()).hexdigest()[:16]
                return f'{match[1]}{match[2]}?v={digest}"'
            versioned = local_asset.sub(version_asset, versioned)
        versioned = social_cards(versioned, page.relative_to(OUT).as_posix())
        if docs_ref != 'main':
            versioned = preview_title(versioned)
        if versioned != original:
            page.write_text(versioned, encoding='utf-8')
    metadata = json.loads((ROOT / 'metadata/builtins.json').read_text(encoding='utf-8-sig'))
    if metadata.get('SchemaVersion') != 2 or not isinstance(metadata.get('Packages'), list):
        raise ValueError('Expected schema 2 built-in metadata')
    for entry in metadata['Packages']:
        if entry.get('IconUrl'):
            filename = entry['IconUrl'].rsplit('/', 1)[-1]
            if not (ROOT / 'metadata/icons' / filename).is_file():
                raise ValueError('Built-in icon is missing: ' + filename)
            entry['IconUrl'] = 'icons/' + filename
    # Website presets can add icons without changing the pinned module.
    (OUT / 'metadata').mkdir(exist_ok=True)
    (OUT / 'metadata/builtins.json').write_text(json.dumps(metadata, indent=2) + '\n', encoding='utf-8')
    shutil.copytree(ROOT / 'metadata/icons', OUT / 'metadata/icons', dirs_exist_ok=True)
    (OUT / '.nojekyll').touch()
    print('Built static Pages site: ' + str(OUT))

if __name__ == '__main__':
    build()
