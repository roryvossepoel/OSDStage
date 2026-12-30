"""Render the reviewed module guides with PowerShell's bundled Markdown parser."""
import json
import posixpath
import re
import shutil
import subprocess
from urllib.parse import urlsplit
from xml.etree import ElementTree as ET


# Pass filenames as data. Parse fenced examples for syntax without running them.
CONVERT = """
$ErrorActionPreference = 'Stop'
$pages = @{}
foreach ($file in ([Console]::In.ReadToEnd() | ConvertFrom-Json)) {
    $doc = ConvertFrom-Markdown -LiteralPath (Join-Path docs $file)
    foreach ($node in [Markdig.Syntax.MarkdownObjectExtensions]::Descendants($doc.Tokens)) {
        if ($node -isnot [Markdig.Syntax.FencedCodeBlock] -or $node.Info -ne 'powershell') { continue }
        $errors = $null
        $null = [System.Management.Automation.Language.Parser]::ParseInput($node.Lines.ToString(), [ref]$null, [ref]$errors)
        if ($errors) { throw "Invalid PowerShell in $file at line $($node.Line + 1). $($errors.Message)" }
    }
    $pages[$file] = $doc.Html
}
ConvertTo-Json -InputObject $pages -Compress
"""

LANGUAGES = {'powershell': 'PowerShell', 'json': 'JSON', 'xml': 'XML', 'text': 'Text'}
LOCAL = {
    'https://osdstage.com/builder/': '../builder/',
    'https://osdstage.com/builder/#/browse': '../builder/#/browse',
    'README.md': '../guides.html', 'commands.md': '../commands.html',
    'faq.md': '../faq.html', 'getting-started.md': '../get-started.html',
    'delivery-report.md': '../report.html',
}
GITHUB = 'https://github.com/roryvossepoel/OSDStage/blob/main/'


def _link(href, routes):
    if href in LOCAL:
        return LOCAL[href]
    if href.startswith('#') or (href.startswith('https://') and urlsplit(href).hostname):
        return href
    path, marker, fragment = href.partition('#')
    if path in routes:
        return '../' + routes[path] + marker + fragment
    if not re.fullmatch(r'(?:\.\./Examples/)?[\w.-]+\.(?:md|ps1)', path):
        raise ValueError(f'Unsupported guide link: {href}')
    return GITHUB + posixpath.normpath('docs/' + path) + marker + fragment


def _document(source, name):
    # Markdig also passes through raw HTML. Only use the guide vocabulary,
    # re-serialize all text and check attributes before adding website markup.
    doc = ET.fromstring('<article>' + source + '</article>')
    allowed = {
        **dict.fromkeys('article p strong em ul ol li br blockquote table thead tbody tr th td pre'.split(), ()),
        **dict.fromkeys(('h1', 'h2', 'h3', 'h4'), ('id',)),
        'a': ('href', 'id'), 'img': ('src', 'alt'), 'code': ('class',),
    }
    for node in doc.iter():
        if node.tag not in allowed or node.attrib.keys() - allowed[node.tag]:
            raise ValueError(f'Unsupported guide markup in {name}: {node.tag} {node.attrib}')
    # Discard the source title, any old anchor above it and the GitHub breadcrumb.
    title = doc.find('h1')
    if title is None:
        raise ValueError(f'Missing guide title in {name}')
    del doc[:list(doc).index(title) + 1]
    if len(doc) and doc[0].tag == 'p' and doc[0].find('a[@href="README.md"]') is not None:
        doc.remove(doc[0])
    for heading in doc.iter('h1'):  # The certificates guide has a second section.
        heading.tag = 'h2'
    seen = set()
    for node in doc.iter():
        if 'id' in node.attrib:
            anchor = node.get('id').replace('.', '-')
            if not re.fullmatch(r'[\w-]+', anchor) or anchor in seen:
                raise ValueError(f'Invalid or duplicate guide anchor in {name}: {anchor}')
            node.set('id', anchor)
            seen.add(anchor)
    return doc


def _code_block(pre):
    code = pre.find('code')
    language = code.attrib.pop('class', 'language-text').removeprefix('language-')
    code.set('data-language', language)
    code.text = (code.text or '').removesuffix('\n')
    pre.tag = 'div'
    pre.set('class', 'code-block')
    pre.remove(code)
    header = ET.SubElement(pre, 'div', {'class': 'code-heading'})
    ET.SubElement(header, 'span').text = LANGUAGES[language]
    ET.SubElement(header, 'button', {'class': 'copy-code', 'type': 'button', 'hidden': ''}).text = 'Copy'
    ET.SubElement(pre, 'pre').append(code)


def _render(root, doc, routes, commands):
    toc = [(h.attrib['id'], ''.join(h.itertext())) for h in doc.iter('h2')]
    for link in doc.findall('.//a[@href]'):
        link.set('href', _link(link.get('href'), routes))
    for image in doc.iter('img'):
        src = image.get('src')
        if src != 'images/repository-contract.svg':
            raise ValueError(f'Unexpected guide image: {src}')
        target = root / 'dist/site/components' / src
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(root / 'docs' / src, target)
    for parent in list(doc.iter()):
        if parent.tag == 'pre':
            _code_block(parent)
        elif parent.tag != 'a':
            for i, child in enumerate(parent):
                if child.tag == 'table':
                    wrapper = ET.Element('div', {'class': 'component-table', 'tabindex': '0'})
                elif child.tag == 'code' and child.text in commands:
                    wrapper = ET.Element('a', {'href': '../commands.html#' + child.text})
                else:
                    continue
                wrapper.tail, child.tail = child.tail, None
                parent[i] = wrapper
                wrapper.append(child)
    body = ''.join(ET.tostring(child, encoding='unicode', method='html') for child in doc)
    return body.strip(), toc


def render_markdown(root, routes):
    """Return each guide's static body and H2 navigation, keyed by Markdown filename."""
    if not all(re.fullmatch(r'[a-z0-9-]+\.md', name) for name in routes):
        raise ValueError('Expected component filenames from docs/')
    reference = json.loads((root / 'dist/command-reference.json').read_text(encoding='utf-8-sig'))
    commands = {entry['name'] for entry in reference['commands']}
    result = subprocess.run(['pwsh', '-NoLogo', '-NoProfile', '-NonInteractive', '-Command', CONVERT],
                            cwd=root, input=json.dumps(list(routes)), encoding='utf-8',
                            stdout=subprocess.PIPE, check=True)
    pages = json.loads(result.stdout)
    return {name: _render(root, _document(pages[name], name), routes, commands) for name in routes}
