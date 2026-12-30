"""Generate a local guide per source document and connect it to the catalog and help."""
from html import escape
import json
import re
from typing import NamedTuple

from command_builder import catalog_key
from component_markdown import render_markdown
from preset_guides import read_presets, preset_content


class Guide(NamedTuple):
    slug: str
    title: str
    summary: str
    icon: str
    cards: tuple[str, ...]


# Only navigation and short search descriptions live here. The article, command
# help and examples come from the same reviewed module revision at build time.
GROUPS = {
    'Apps and runtimes': [
        Guide('7zip', '7-Zip', 'Choose the installer architecture and prepare the USB cache.', '7zip', ('7Zip',)),
        Guide('adobe-acrobat', 'Adobe Acrobat Unified', 'Stage Acrobat and check the cached installer files.', 'acrobatunified', ('AdobeAcrobatUnified',)),
        Guide('cisco-webex', 'Cisco Webex', 'Select a Webex installer and prepare it for offline use.', 'ciscowebex', ('CiscoWebex',)),
        Guide('cmtrace-open', 'CMTrace Open', 'Stage the log viewer and verify the download.', 'cmtraceopen', ('CMTraceOpen',)),
        Guide('google-chrome', 'Google Chrome Enterprise', 'Stage the enterprise MSI for the target architecture.', 'chrome', ('GoogleChromeEnterprise',)),
        Guide('microsoft-365-apps', 'Microsoft 365 Apps', 'Configure Office apps, languages, licensing and update channels.', 'microsoft365', ('Microsoft365Apps',)),
        Guide('microsoft-company-portal', 'Microsoft Company Portal', 'Prepare the preinstall kit and stage the app in WinPE.', 'companyportal', ('MicrosoftCompanyPortal',)),
        Guide('microsoft-teams', 'Microsoft Teams', 'Prepare the Teams bootstrapper and MSIX for deployment.', 'microsoftteams', ('MicrosoftTeams',)),
        Guide('mozilla-firefox', 'Mozilla Firefox Enterprise', 'Choose a language and architecture for the Firefox MSI.', 'firefox', ('MozillaFirefoxEnterprise',)),
        Guide('runtime-prerequisites', 'Visual C++ and .NET runtimes', 'Compare Visual C++ Redistributable, .NET Runtime and .NET Desktop Runtime.', 'dotnet', ('VisualCRedist', 'DotNetStandaloneRuntime', 'DotNetDesktopRuntime')),
        Guide('visual-studio-code', 'Visual Studio Code', 'Stage the editor and check the installation on a test device.', 'vscode', ('VisualStudioCode',)),
        Guide('zoom-workplace', 'Zoom Workplace', 'Choose a Zoom installer and prepare the download cache.', 'zoom', ('ZoomWorkplace',)),
    ],
    'Device settings': [
        Guide('default-associations', 'Default associations', 'Set initial apps for file types and protocols, including the browser and PDF reader.', 'associations', ('DefaultAssociations',)),
        Guide('environment-variables', 'Environment variables', 'Set machine variables or extend PATH with additional directories.', 'variables', ('EnvironmentVariables', 'ExtendPath')),
        Guide('file-system', 'Files and folders', 'Copy, create or remove files and directories on the target device.', 'filesystem', ('Files', 'Folders')),
        Guide('registry-staging', 'Registry settings', 'Apply Builder presets or specify registry keys and values.', 'registry', ('RegistrySettings',)),
        Guide('desktop-settings', 'Start menu and taskbar', 'Choose app pins and decide when to apply the Start layout.', 'desktop', ('StartMenu', 'Taskbar')),
        Guide('personalization', 'Wallpaper and lock screen', 'Package images and check the backgrounds applied to Windows.', 'wallpaper', ('Wallpaper', 'LockScreen')),
        Guide('wifi-staging', 'Wi-Fi profiles', 'Stage a wireless profile and review how credentials are handled.', 'wifi', ('WiFiProfiles',)),
        Guide('services', 'Windows services', 'Set the startup type and state of an existing service.', 'services', ('Services',)),
    ],
    'Windows servicing': [
        Guide('windows-capabilities', 'Windows capabilities', 'Add or remove Features on Demand and check the source requirements.', 'capabilities', ('WindowsCapabilities',)),
        Guide('windows-inbox-cleanup', 'Windows Inbox App Cleanup', 'Inspect or remove the inbox apps selected for cleanup.', 'inboxcleanup', ('WindowsInboxCleanup',)),
        Guide('windows-features', 'Windows optional features', 'Enable or disable optional features by name.', 'windowsfeatures', ('WindowsFeatures',)),
        Guide('windows-update', 'Windows Update', 'Scan for updates or install them during SetupComplete. Choose which drivers to include.', 'windowsupdate', ('WindowsUpdate',)),
    ],
    'Repository packages': [
        Guide('certificate-staging', 'Certificates', 'Stage public root or intermediate CA certificates for the local machine.', 'certificates', ('Certificate',)),
        Guide('driver-packages', 'Driver packages', 'Prepare a driver package and check the installation result.', 'drivers', ('Driver',)),
        Guide('repository', 'Repository packages', 'Publish fonts, scripts and apps with a catalog, manifests and package archives.', 'script', ('Font', 'Script')),
    ],
}
GUIDES = [guide for group in GROUPS.values() for guide in group]
ROUTES = {guide.slug + '.md': 'components/' + guide.slug + '.html' for guide in GUIDES}
BY_CARD = {card: guide for guide in GUIDES for card in guide.cards}
# Commands that span several cards or don't have a dedicated catalog filter.
RELATED = {
    'DotNetRuntime': 'DotNetStandaloneRuntime',
    'Add-OSDStage': 'Script',
    'Sync-OSDStageRepository': 'Script',
}
CARD_LABELS = {
    'VisualCRedist': 'Visual C++', 'DotNetStandaloneRuntime': '.NET Runtime',
    'DotNetDesktopRuntime': '.NET Desktop Runtime', 'EnvironmentVariables': 'Variables',
    'ExtendPath': 'Extend PATH', 'Files': 'Files', 'Folders': 'Folders',
    'StartMenu': 'Start menu', 'Taskbar': 'Taskbar', 'Wallpaper': 'Wallpaper',
    'LockScreen': 'Lock screen', 'Font': 'Fonts', 'Script': 'Scripts',
}


def guide_for_command(name):
    key = catalog_key(name)
    return BY_CARD.get(RELATED.get(key or name, key))


def catalog_links(guide, back):
    choice = ''
    if len(guide.cards) > 1:
        options = ''.join(f'<option value="{key}">{escape(CARD_LABELS[key])}</option>'
                          for key in guide.cards)
        choice = f'<select class="guide-choice" aria-label="Component to open in Builder">{options}</select>'
    return f"""
      <nav class="guide-catalog" aria-label="Component actions">
        {choice}
        <a class="button primary" href="../builder/#/start/{guide.cards[0]}">Open in Builder
          <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 12h14m-6-6 6 6-6 6"/></svg></a>
        <a class="button secondary" href="{back}">Back to catalog</a>
      </nav>"""


def article(guide, category, commands, body, headings, preset=None):
    back = '../builder/#/browse' + ('/presets' if preset else '')
    source = 'registry-staging' if preset else guide.slug
    source_url = f'https://github.com/roryvossepoel/OSDStage/blob/main/docs/{source}.md'
    source_label = 'Source on GitHub'
    if preset and preset.get('policyUrl'):
        source_url = preset['policyUrl']
        source_label = 'Microsoft policy reference'
    related = ('<a class="text-link" href="oobe-updates.html#update-timing">Compare update stages</a>'
               if guide.slug == 'windows-update' else '')
    links = ''.join(f'<a href="../commands.html#{name}"><code>{name.replace("OSDStage", "OSDStage<wbr>")}</code></a>'
                    for name in commands)
    toc = ''.join(f'<a href="#{escape(key)}">{escape(label)}</a>' for key, label in headings)
    return f'''
    <div class="component-heading">
      <div class="page-intro">
        <p class="eyebrow"><a href="../builder/#/browse">Component catalog</a><span class="guide-group">/ &nbsp;{escape(category)}</span></p>
        <h1><img src="../metadata/icons/{guide.icon}.svg" width="48" height="48" alt="">{escape(guide.title)}</h1>
        <p class="lead">{escape(guide.summary)}</p>
      </div>
      {catalog_links(guide, back)}
    </div>
    <div class="docs-layout">
      <aside class="docs-sidebar">
        <nav class="component-toc" aria-label="On this page">
          <h2>On this page</h2>
          <a href="#overview">Overview</a>{toc}
        </nav>
        <nav class="documentation-links" aria-label="Related resources">
          {related}
          <a class="text-link" href="../troubleshooting.html">Troubleshooting</a>
          <a class="text-link" href="{escape(source_url)}">{source_label}</a>
        </nav>
      </aside>
      <article class="component-article" id="overview">
        <nav class="component-commands" aria-label="PowerShell commands">
          <h2>PowerShell commands</h2>
          <div>{links}</div>
        </nav>
        <div class="component-prose">{body}</div>
        <div class="component-end"><a class="text-link" href="{back}">Back to catalog</a><a href="#main">Back to top</a></div>
      </article>
    </div>'''


def build_guides(root, out):
    folder = out / 'components'
    index = folder / 'index.html'
    template = index.read_text(encoding='utf-8')
    header = template.partition('<main id="main">')[0] + '<main id="main">'
    footer = '</main>' + template.partition('</main>')[2]
    data = json.loads((root / 'dist/command-reference.json').read_text(encoding='utf-8-sig'))
    reference = {guide: [] for guide in GUIDES}
    for cmd in data['commands']:
        guide = guide_for_command(cmd['name'])
        if guide:
            reference[guide].append(cmd['name'])
        elif catalog_key(cmd['name']):
            raise ValueError(f'No component guide for {cmd["name"]}')
    docs = render_markdown(root, ROUTES)
    presets = {item['id']: item for item in read_presets(root)}
    extra = [Guide(p['id'], p['title'], p['description'], p['id'], (p['row']['name'],))
             for p in presets.values()]
    fallback = []
    lookup = {}
    for group, guides in {**GROUPS, 'Windows presets': extra}.items():
        fallback.append(f'<h2>{escape(group)}</h2><ul>')
        for guide in guides:
            preset = presets.get(guide.slug)
            commands = ['Add-OSDStageRegistryValue'] if preset else reference[guide]
            icon = 'metadata/icons/' + guide.icon + '.svg'
            if not commands or not ((root / icon).is_file() or (out / icon).is_file()):
                raise ValueError(f'Missing command or icon for {guide.slug}')
            body, headings = preset_content(preset) if preset else docs[guide.slug + '.md']
            page = (header.replace('component-index', 'component-page')
                    .replace('Component guides · OSDStage', escape(guide.title) + ' · OSDStage'))
            page = re.sub(r'<meta name="description" content="[^"]+">',
                          f'<meta name="description" content="{escape(guide.summary)}">', page, count=1)
            page += article(guide, group, commands, body, headings, preset) + footer
            (folder / (guide.slug + '.html')).write_text(page, encoding='utf-8')
            fallback.append(f'<li><a href="{guide.slug}.html">{escape(guide.title)}</a></li>')
            # Keep task and cmdlet searches available in the catalog itself.
            terms = ' '.join([group, guide.title, guide.summary, *commands, *(label for _, label in headings)])
            for key in guide.cards:
                if key in lookup:
                    raise ValueError(f'Duplicate component key {key}')
                lookup[key] = {'terms': terms, 'shared': len(guide.cards) > 1}
        fallback.append('</ul>')
    index.write_text(template.replace('<!-- static guide links -->', ''.join(fallback)), encoding='utf-8')
    builder = out / 'builder/index.html'
    payload = json.dumps(lookup, ensure_ascii=False, separators=(',', ':')).replace('<', r'\u003c')
    builder.write_text(builder.read_text(encoding='utf-8').replace(
        '<!-- guide index -->', f'<script type="application/json" id="guide-index">{payload}</script>'),
        encoding='utf-8')
    print(f'Built {len(GUIDES) + len(extra)} component guides for {len(lookup)} catalog cards.')
