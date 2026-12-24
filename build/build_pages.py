"""Build the static Pages site with the same revision's public metadata and icons."""
import hashlib
import json
import os
import re
from pathlib import Path
import shutil

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'dist' / 'site'

def preview_title(text):
    """Label only the generated preview artifact, not source or production titles."""
    return re.sub(r'(<title>)(?!Preview \| )', r'\1Preview | ', text, count=1, flags=re.IGNORECASE)

def build():
    if OUT.exists():
        shutil.rmtree(OUT)
    shutil.copytree(ROOT / 'site', OUT)
    # A prerelease must never become the suggested stable Gallery version.
    manifest = (ROOT / 'OSDStage.psd1').read_text(encoding='utf-8-sig')
    version = re.search(r"^\s*ModuleVersion\s*=\s*'(\d+(?:\.\d+){2,3})'\s*$", manifest, re.M)[1]
    if re.search(r"^\s*Prerelease\s*=\s*'[^']+'", manifest, re.M):
        changelog = (ROOT / 'CHANGELOG.md').read_text(encoding='utf-8-sig')
        version = re.search(r'^## (\d+(?:\.\d+){2,3})\s*$', changelog, re.M)[1]
    for name in ('get-started.html', 'builders/base-ui.js', 'workspace-preview/base-preview.js'):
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
                for name in ('site.css', 'site.js', 'home.css', 'report.css')}
    shared_asset = re.compile(r'((?:href|src)="(?:\.\./)*assets/(site\.(?:css|js)|(?:home|report)\.css))(?:\?v=[^"#]*)?"')
    # Invalidate cached Builder scripts whenever their compiled content changes.
    local_script = re.compile(r'src="((?:\.\./builders/)?[\w.-]+\.js)(?:\?v=[^"#]*)?"')
    for page in OUT.rglob('*.html'):
        original = page.read_text(encoding='utf-8')
        versioned = shared_asset.sub(lambda match: f'{match[1]}?v={versions[match[2]]}"', original)
        if page.parent.name in ('builders', 'workspace-preview'):
            def version_script(match):
                digest = hashlib.sha256((page.parent / match[1]).read_bytes()).hexdigest()[:16]
                return f'src="{match[1]}?v={digest}"'
            versioned = local_script.sub(version_script, versioned)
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
    (OUT / 'metadata').mkdir()
    (OUT / 'metadata/builtins.json').write_text(json.dumps(metadata, indent=2) + '\n', encoding='utf-8')
    shutil.copytree(ROOT / 'metadata/icons', OUT / 'metadata/icons')
    (OUT / '.nojekyll').touch()
    print('Built static Pages site: ' + str(OUT))

if __name__ == '__main__':
    build()
