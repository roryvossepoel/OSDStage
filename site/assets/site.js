"use strict";

// Theme preference: system by default, with optional light/dark override.
const themeMedia = window.matchMedia('(prefers-color-scheme: dark)');
const themeModes = ['system', 'light', 'dark'];
const readThemePreference = () => {
  try {
    const saved = localStorage.getItem('osdstage.theme');
    return themeModes.includes(saved) ? saved : 'system';
  } catch { return 'system'; }
};
let themePreference = readThemePreference();
const applyTheme = mode => {
  themePreference = themeModes.includes(mode) ? mode : 'system';
  if (themePreference === 'system') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', themePreference);
  document.documentElement.style.colorScheme = themePreference === 'system' ? 'light dark' : themePreference;
  try { localStorage.setItem('osdstage.theme', themePreference); } catch {}
};
applyTheme(themePreference);


// Keep the links visible without JavaScript; enhance the shared header only
// after the toggle and panel are both available.
const siteHeader = document.querySelector('.site-header');
const navToggle = siteHeader?.querySelector('.nav-toggle');
const navPanel = siteHeader?.querySelector('.nav-panel');
// Give the primary links and disclosure the same measurable text line box.
navPanel?.querySelectorAll('.site-nav > a').forEach(link => {
  const label = document.createElement('span');
  label.className = 'nav-label';
  label.append(...link.childNodes);
  link.append(label);
});
// One shared documentation disclosure; the original Documentation link is
// the no-JavaScript fallback. The destination URLs work at any page depth.
const documentationLink = navPanel?.querySelector('[data-documentation-link]');
const pathPrefix = document.body.matches('.catalog-page, .builder-page') ? '../' : '';
// On both /workspace-preview/ and /workspace-preview/index.html a hash-only
// link keeps the active project and its connected repository in this document.
const workspaceLink = document.body.matches('.workspace-preview-page') ? '' : pathPrefix+'workspace-preview/index.html';
// The static site build supplies the published Gallery version from Get started.
const stableVersion = '';
let closeDocumentation = () => {};
if (documentationLink) {
  const overviewUrl = documentationLink.href;
  const docs = 'https://github.com/roryvossepoel/OSDStage/blob/main/docs/';
  // Consistent 24px outline artwork, with real shapes rather than tiny
  // combined paths. Each glyph describes a distinct documentation topic.
  const glyphs = {
    workflow: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="15" width="7" height="6" rx="1.5"/><path d="M10 6.5h4.5a3 3 0 0 1 3 3v2.75m-2.75-2.75 2.75 2.75 2.75-2.75"/>',
    repository: '<path d="M3 19V6a2 2 0 0 1 2-2h3.4a2 2 0 0 1 1.4.6L12 7h7a2 2 0 0 1 2 2v3M3 19a2 2 0 0 0 2 2h13.5a2 2 0 0 0 1.9-1.4L22 14a1.5 1.5 0 0 0-1.4-2H8a2 2 0 0 0-1.9 1.4L3 19Z"/>',
    cache: '<rect x="3" y="13" width="18" height="8" rx="2"/><path d="m3.3 14.1 3.2-9.2A2 2 0 0 1 8.4 3.5h7.2a2 2 0 0 1 1.9 1.4l3.2 9.2M7 17h.01M10.5 17h.01M14 17h3"/>',
    terminal: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="m7 9 3.5 3.5L7 16m6.5 0H17"/>',
    catalog: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    report: '<path d="M14 2.5H6a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-11Zm0 0v5a1 1 0 0 0 1 1h5M8 17v-3m4 3v-6m4 6v-4"/>',
    troubleshooting: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94Z"/>',
    faq: '<path d="M21 11.5a8.8 8.8 0 0 1-9 9 10 10 0 0 1-4-.8L3 21l1.4-4.5a9.1 9.1 0 0 1-1.3-5A8.8 8.8 0 0 1 12 3a8.8 8.8 0 0 1 9 8.5Z"/><path d="M9.1 8.5a2.9 2.9 0 0 1 5.7.7c0 1.9-2.8 2.5-2.8 4m0 3.2h.01"/>',
    releases: '<path d="M3 12a9 9 0 1 0 2.6-6.4L3 8M3 3v5h5m4-1v5l3.5 2"/>',
    book: '<path d="M12 7a5 5 0 0 0-4-2H3v14h5a5 5 0 0 1 4 2 5 5 0 0 1 4-2h5V5h-5a5 5 0 0 0-4 2Zm0 0v14"/>',
    arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>'
  };
  const groups = [
    ['Guides', [
      ['Deployment workflow', 'From WinPE to OOBE.', docs+'architecture.md#end-to-end-flow', 'workflow'],
      ['Repository guide', 'Manage your own content.', 'guides.html#repository', 'repository'],
      ['Caching & offline', 'Prepare and reuse content.', 'guides.html#cache', 'cache']
    ]],
    ['Reference', [
      ['Command reference', 'Cmdlets and parameters.', docs+'commands.md', 'terminal'],
      ['Catalog', 'Browse apps and settings.', new URL(workspaceLink+'#/browse',document.baseURI).href, 'catalog'],
      ['Delivery Report', 'Explore deployment results.', 'report.html', 'report']
    ]],
    ['Support & Updates', [
      ['Troubleshooting', 'Diagnose common issues.', docs+'faq.md#failures-and-recovery', 'troubleshooting'],
      ['FAQ', 'Frequently asked questions.', 'faq.html', 'faq'],
      ['Release notes', 'Discover what’s new.', 'release-notes.html', 'releases']
    ]]
  ];
  const icon = name => '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">'+glyphs[name]+'</svg>';
  const disclosure = document.createElement('div');
  disclosure.className = 'documentation-disclosure';
  const trigger = document.createElement('button');
  trigger.className = 'documentation-toggle';
  trigger.type = 'button';
  trigger.setAttribute('aria-expanded','false');
  trigger.setAttribute('aria-controls','documentation-menu');
  if (documentationLink.hasAttribute('aria-current')) trigger.setAttribute('aria-current','page');
  trigger.innerHTML = '<span class="nav-label">Documentation</span><svg class="documentation-chevron" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="m3.5 5.75 4.5 4.5 4.5-4.5"/></svg>';
  const menu = document.createElement('div');
  menu.className = 'documentation-menu';
  menu.id = 'documentation-menu';
  menu.hidden = true;
  menu.innerHTML = '<div class="documentation-menu-grid"><a class="documentation-menu-feature" href="'+overviewUrl+'" aria-labelledby="documentation-hub-cta" aria-describedby="documentation-hub-description">'+
    '<span class="documentation-feature-icon">'+icon('book')+'</span>'+
    '<h2 id="documentation-hub-title">Documentation</h2>'+
    '<p id="documentation-hub-description">Learn how to stage components in WinPE and check the results in OOBE.</p>'+
    '<span class="documentation-menu-overview" id="documentation-hub-cta"><span>Explore documentation</span>'+icon('arrow')+'</span></a>'+groups.map(([heading, items]) =>
    '<section class="documentation-menu-group" aria-label="'+heading+'"><h2>'+heading+'</h2>'+
    items.map(([name, description, href, glyph]) =>
      '<a class="documentation-menu-item" href="'+new URL(href,overviewUrl).href+'"><span class="documentation-menu-icon">'+icon(glyph)+'</span><span><strong>'+name+'</strong><small>'+description+'</small></span></a>'
    ).join('')+'</section>'
  ).join('')+'</div>';
  if (stableVersion) {
    const releaseLink = menu.querySelector('.documentation-menu-item[href$="/release-notes.html"]');
    releaseLink.classList.add('documentation-version');
    releaseLink.querySelector('small').textContent = 'Latest stable v' + stableVersion;
  }
  documentationLink.replaceWith(disclosure);
  disclosure.append(trigger,menu);
  const setOpen = open => {
    trigger.setAttribute('aria-expanded',String(open));
    siteHeader.classList.toggle('documentation-open',open);
    menu.hidden = !open;
  };
  closeDocumentation = (restoreFocus = false) => {
    if (menu.hidden) return;
    setOpen(false);
    if (restoreFocus) trigger.focus({preventScroll:true});
  };
  trigger.addEventListener('click',()=>setOpen(menu.hidden));
  menu.addEventListener('click',event=>{
    if (event.target.closest('a')) closeDocumentation(true);
  });
  document.addEventListener('keydown',event=>{
    if (event.key==='Escape' && !menu.hidden) {
      event.preventDefault();
      closeDocumentation(true);
    }
  });
  document.addEventListener('click',event=>{
    if (!disclosure.contains(event.target)) closeDocumentation(menu.contains(document.activeElement));
  });
  disclosure.addEventListener('focusout',event=>{
    if (event.relatedTarget && !disclosure.contains(event.relatedTarget)) closeDocumentation();
  });
}

if (navToggle && navPanel) {
  const mobileNavigation = window.matchMedia('(max-width: 850px)');
  const setNavigationOpen = open => {
    const expanded = mobileNavigation.matches && open;
    navToggle.setAttribute('aria-expanded', String(expanded));
    navToggle.setAttribute('aria-label', expanded ? 'Close menu' : 'Open menu');
    navPanel.hidden = mobileNavigation.matches && !expanded;
  };
  const closeNavigation = (restoreFocus = false) => {
    closeDocumentation();
    setNavigationOpen(false);
    if (restoreFocus) navToggle.focus({preventScroll: true});
  };
  const syncNavigation = () => {
    const focused = document.activeElement;
    navToggle.hidden = !mobileNavigation.matches;
    closeDocumentation();
    setNavigationOpen(false);
    if (mobileNavigation.matches && navPanel.contains(focused)) {
      navToggle.focus({preventScroll: true});
    } else if (!mobileNavigation.matches && focused === navToggle) {
      navPanel.querySelector('a')?.focus({preventScroll: true});
    }
  };

  navToggle.addEventListener('click', () => {
    if (navToggle.getAttribute('aria-expanded') === 'true') closeNavigation();
    else setNavigationOpen(true);
  });
  navPanel.addEventListener('click', event => {
    if (mobileNavigation.matches && event.target.closest('a')) {
      closeNavigation(navPanel.contains(document.activeElement));
    }
  });
  document.addEventListener('keydown', event => {
    if (!event.defaultPrevented && event.key === 'Escape' && navToggle.getAttribute('aria-expanded') === 'true') {
      event.preventDefault();
      closeNavigation(true);
    }
  });
  document.addEventListener('click', event => {
    if (navToggle.getAttribute('aria-expanded') === 'true' && !siteHeader.contains(event.target)) {
      closeNavigation(navPanel.contains(document.activeElement));
    }
  });
  mobileNavigation.addEventListener('change', syncNavigation);
  syncNavigation();
}

document.querySelectorAll('.copy-code').forEach(button => {
  button.addEventListener('click', async () => {
    const code = button.closest('.code-block').querySelector('code');
    try {
      await navigator.clipboard.writeText(code.textContent);
      button.textContent = 'Copied';
    } catch {
      const selection = window.getSelection(), range = document.createRange();
      range.selectNodeContents(code); selection.removeAllRanges(); selection.addRange(range);
      button.textContent = 'Selected — copy manually';
    }
    setTimeout(() => { button.textContent = 'Copy'; }, 2500);
  });
});

// Only the three WinPE steps belong in the script. Report examples run later in Windows.
const quickstartCopy = document.querySelector('.quickstart-copy');
if (quickstartCopy) {
  const sources = ['install', 'stage', 'validate'].map(id =>
    document.querySelector('#' + id + ' .code-block pre code')?.textContent
  );
  if (sources.every(source => source?.trim())) {
    const script = sources.join('\n\n');
    const status = quickstartCopy.querySelector('[role="status"]');
    const manual = quickstartCopy.querySelector('textarea');
    let reset;
    quickstartCopy.hidden = false;
    quickstartCopy.querySelector('#copy-steps').addEventListener('click', async () => {
      clearTimeout(reset);
      try {
        await navigator.clipboard.writeText(script);
        manual.hidden = true;
        status.textContent = 'Copied';
        reset = setTimeout(() => { status.textContent = ''; }, 2500);
      } catch {
        status.textContent = 'Copy the selected script manually.';
        manual.value = script;
        manual.hidden = false;
        manual.focus();
        manual.select();
      }
    });
  }
}

function openGuide() {
  let id; try { id = decodeURIComponent(location.hash.slice(1)); } catch { return; }
  const target = document.getElementById(id);
  if (target && target.matches('details')) { target.open = true; target.scrollIntoView({block:'start'}); }
}
window.addEventListener('hashchange', openGuide);
openGuide();

// Animate once as lower sections enter. Content stays visible without JS,
// without IntersectionObserver, and when reduced motion is requested.
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
if (!reducedMotion.matches && 'IntersectionObserver' in window) {
  const observer = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.classList.add('scroll-revealed');
        observer.unobserve(entry.target);
      }
    });
  }, {threshold: 0.08});
  document.querySelectorAll('.home-section, .flow-strip, .home-bottom, .instruction, .next-step, .site-footer').forEach(section => {
    if (section.getBoundingClientRect().top >= window.innerHeight) observer.observe(section);
  });
}


// Shared header utilities: add compact Share, PowerShell Gallery and GitHub controls without
// duplicating menu markup across every page.
const existingGithubLink = siteHeader?.querySelector('.github-link');
if (existingGithubLink && !siteHeader.querySelector('.header-actions')) {
  const actions = document.createElement('div');
  actions.className = 'header-actions';

  const shareButton = document.createElement('button');
  shareButton.type = 'button';
  shareButton.className = 'header-icon share-button';
  shareButton.setAttribute('aria-label', 'Share this page');
  shareButton.setAttribute('aria-haspopup', 'dialog');
  shareButton.setAttribute('aria-expanded', 'false');
  shareButton.title = 'Share this page';
  shareButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.7 10.7 6.6-4.1M8.7 13.3l6.6 4.1"/></svg><span class="sr-only">Share</span>';

  const galleryLink = document.createElement('a');
  galleryLink.className = 'header-icon powershell-gallery-link';
  galleryLink.href = 'https://www.powershellgallery.com/packages/OSDStage';
  galleryLink.setAttribute('aria-label', 'OSDStage on PowerShell Gallery');
  galleryLink.title = 'OSDStage on PowerShell Gallery';
  galleryLink.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 4h17l-3 16H2L5 4Z"/><path d="m8 8 4 4-5 4m7 0h3"/></svg><span class="sr-only">PowerShell Gallery</span>';

  existingGithubLink.classList.add('header-icon');
  existingGithubLink.setAttribute('aria-label', 'OSDStage on GitHub');
  existingGithubLink.title = 'OSDStage on GitHub';
  existingGithubLink.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.8a9.4 9.4 0 0 0-3 18.3c.5.1.6-.2.6-.4v-1.8c-2.7.6-3.3-1.1-3.3-1.1-.4-1.1-1.1-1.4-1.1-1.4-.9-.6.1-.6.1-.6 1 0 1.5 1 1.5 1 .9 1.5 2.3 1.1 2.9.8.1-.6.4-1.1.7-1.3-2.2-.2-4.5-1.1-4.5-4.7 0-1 .4-1.9 1-2.5-.1-.3-.4-1.2.1-2.5 0 0 .8-.3 2.6 1a9.1 9.1 0 0 1 4.8 0c1.8-1.2 2.6-1 2.6-1 .5 1.3.2 2.2.1 2.5.6.6 1 1.5 1 2.5 0 3.6-2.3 4.5-4.5 4.7.4.3.7.9.7 1.7v2.6c0 .3.2.5.7.4A9.4 9.4 0 0 0 12 2.8Z"/></svg><span class="sr-only">GitHub</span>';

  const popover = document.createElement('div');
  popover.className = 'share-popover';
  popover.hidden = true;
  popover.setAttribute('role', 'dialog');
  popover.setAttribute('aria-label', 'Share OSDStage');
  popover.innerHTML = `
    <h2>Share OSDStage</h2>
    <p>Share this page with someone else.</p>
    <div class="share-options">
      <button class="share-option" type="button" data-share="copy"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.1 0l2-2a5 5 0 0 0-7.1-7.1l-1.1 1.1"/><path d="M14 11a5 5 0 0 0-7.1 0l-2 2A5 5 0 0 0 12 20.1l1.1-1.1"/></svg><span>Copy link</span></button>
      <button class="share-option" type="button" data-share="native"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.7 10.7 6.6-4.1M8.7 13.3l6.6 4.1"/></svg><span>Share…</span></button>
      <div class="share-separator" aria-hidden="true"></div>
      <a class="share-option" data-share-link="x"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4l14 16M19 4 5 20"/></svg><span>X</span></a>
      <a class="share-option" data-share-link="bluesky"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 11c-1.1-2.1-4-5.5-6.7-7.4C2.7 1.8 1.7 2.1 1 2.4.2 2.8 0 4 0 4.7c0 .8.4 6.4.7 7.3 1 3.3 4.4 4.4 7.4 3.9-5.2.9-6.6 4.1-3.7 7.3 5.4 5.6 7.6-1.2 7.6-4.7 0 3.5 2.2 10.3 7.6 4.7 2.9-3.2 1.5-6.4-3.7-7.3 3 .5 6.4-.6 7.4-3.9.3-.9.7-6.5.7-7.3 0-.7-.2-1.9-1-2.3-.7-.3-1.7-.6-4.3 1.2C16 5.5 13.1 8.9 12 11Z"/></svg><span>Bluesky</span></a>
      <a class="share-option" data-share-link="linkedin"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="9" width="4" height="12"/><path d="M5 3.5v.01M11 21V9h4v2c.9-1.4 2.2-2.3 4-2.3 2.8 0 4 1.8 4 5.1V21h-4v-6.3c0-1.5-.5-2.5-1.9-2.5-1.6 0-2.1 1.1-2.1 3V21Z"/></svg><span>LinkedIn</span></a>
      <a class="share-option" data-share-link="email"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/></svg><span>Email</span></a>
    </div>`;

  existingGithubLink.parentNode.insertBefore(actions, existingGithubLink);
  actions.append(shareButton, galleryLink, existingGithubLink, popover);

  // The Builder and Catalog are hash routes within one in-memory workspace.
  // Refresh sharing targets when opening the menu rather than sharing the initial route.
  const shareUrl = () => location.href;
  const shareTitle = () => (document.title.replace(/^Preview \| /, '').replace(/ · OSDStage$/, '') || 'OSDStage') + ' · OSDStage';
  const refreshShareLinks = () => {
    const encodedUrl = encodeURIComponent(shareUrl());
    const encodedText = encodeURIComponent(shareTitle() + ' ' + shareUrl());
    const directLinks = {
      x: 'https://x.com/intent/tweet?text=' + encodedText,
      bluesky: 'https://bsky.app/intent/compose?text=' + encodedText,
      linkedin: 'https://www.linkedin.com/sharing/share-offsite/?url=' + encodedUrl,
      email: 'mailto:?subject=' + encodeURIComponent(shareTitle()) + '&body=' + encodedUrl
    };
    popover.querySelectorAll('[data-share-link]').forEach(link => {
      link.href = directLinks[link.dataset.shareLink];
      if (link.dataset.shareLink !== 'email') {
        link.target = '_blank';
        link.rel = 'noreferrer';
      }
    });
  };
  refreshShareLinks();

  const nativeButton = popover.querySelector('[data-share="native"]');
  if (!navigator.share) nativeButton.hidden = true;

  const setShareOpen = open => {
    shareButton.setAttribute('aria-expanded', String(open));
    if(open)refreshShareLinks();
    popover.hidden = !open;
  };
  shareButton.addEventListener('click', () => setShareOpen(popover.hidden));
  popover.querySelector('[data-share="copy"]').addEventListener('click', async event => {
    const label = event.currentTarget.querySelector('span');
    try {
      await navigator.clipboard.writeText(shareUrl());
      label.textContent = 'Link copied';
    } catch {
      const input = document.createElement('input');
      input.value = shareUrl();
      document.body.append(input);
      input.select();
      document.execCommand('copy');
      input.remove();
      label.textContent = 'Link copied';
    }
    setTimeout(() => { label.textContent = 'Copy link'; }, 1800);
  });
  nativeButton.addEventListener('click', async () => {
    try { await navigator.share({title: shareTitle(), url: shareUrl()}); } catch {}
  });
  document.addEventListener('click', event => {
    if (!actions.contains(event.target)) setShareOpen(false);
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !popover.hidden) {
      setShareOpen(false);
      shareButton.focus({preventScroll: true});
    }
  });
}



// Build one shared two-level footer on every page.
const siteFooter = document.querySelector('.site-footer');
if (siteFooter) {
  siteFooter.innerHTML = `
    <div class="footer-main">
      <div class="footer-brand">
        <a class="brand" href="${pathPrefix}index.html"><span class="brand-mark" aria-hidden="true">▰</span>OSDStage</a>
        <p>An open-source PowerShell module for staging apps, updates and settings after Windows is applied and before OOBE.</p>
        ${stableVersion ? `<a class="footer-version" href="https://www.powershellgallery.com/packages/OSDStage/${stableVersion}" aria-label="OSDStage stable v${stableVersion} on PowerShell Gallery">Stable v${stableVersion}</a>` : ''}
      </div>
      <nav class="footer-column" aria-label="Resources">
        <span class="footer-heading">Resources</span>
        <a href="${pathPrefix}get-started.html">Get started</a>
        <a href="${workspaceLink}#/start">Builder</a>
        <a href="${workspaceLink}#/browse">Catalog</a>
        <a href="${pathPrefix}guides.html">Documentation</a>
        <a href="${pathPrefix}report.html">Delivery report</a>
        <a href="${pathPrefix}faq.html">FAQ</a>
      </nav>
      <nav class="footer-column footer-project" aria-label="Project">
        <span class="footer-heading">Project</span>
        <a href="https://www.powershellgallery.com/packages/OSDStage">PowerShell Gallery</a>
        <a href="${pathPrefix}release-notes.html">Release notes</a>
        <a href="https://github.com/roryvossepoel/OSDStage">GitHub</a>
        <a href="https://github.com/roryvossepoel/OSDStage/issues">Report an issue</a>
        <a href="https://github.com/roryvossepoel/OSDStage/blob/main/docs/sources.md">Sources & references</a>
      </nav>
    </div>
    <div class="footer-utility">
      <span class="footer-copyright">© 2026 OSDStage · <a href="https://github.com/roryvossepoel/OSDStage/blob/main/LICENSE" aria-label="MIT license">MIT</a></span>
      <div class="footer-theme" role="group" aria-label="Appearance">
        <div class="footer-theme-options">
          <button type="button" data-theme-mode="system"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="4" width="20" height="13" rx="2"/><path d="M12 17v4M8 21h8"/></svg>System</button>
          <button type="button" data-theme-mode="light"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/></svg>Light</button>
          <button type="button" data-theme-mode="dark"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10Z"/></svg>Dark</button>
        </div>
      </div>
      <button type="button" class="footer-top">Back to top<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20V4m-7 7 7-7 7 7"/></svg></button>
    </div>`;

  // Keep the Builder route intact and return keyboard users to the header.
  siteFooter.querySelector('.footer-top').addEventListener('click', () => {
    siteHeader?.querySelector('.brand')?.focus({preventScroll:true});
    window.scrollTo({top:0,behavior:'instant'});
  });

  const syncFooterTheme = () => {
    siteFooter.querySelectorAll('[data-theme-mode]').forEach(button => {
      const selected = button.dataset.themeMode === themePreference;
      button.setAttribute('aria-pressed', String(selected));
    });
  };

  siteFooter.addEventListener('click', event => {
    const button = event.target.closest('[data-theme-mode]');
    if (!button) return;
    applyTheme(button.dataset.themeMode);
    syncFooterTheme();
  });

  themeMedia.addEventListener('change', () => {
    if (themePreference === 'system') applyTheme('system');
  });

  syncFooterTheme();
}


// Apply one semantic indicator system across site action links.
const stripTrailingGlyph = link => {
  link.querySelectorAll('.link-arrow').forEach(node => node.remove());
  [...link.childNodes].forEach(node => {
    if (node.nodeType === Node.TEXT_NODE) {
      node.textContent = node.textContent.replace(/\s*[→↗↓›]\s*$/u, '');
    } else if (node.nodeType === Node.ELEMENT_NODE && /^[→↗↓›]$/.test(node.textContent.trim())) {
      node.remove();
    }
  });
};

const iconSvg = type => {
  if (type === 'external') {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 16 16 8M10 8h6v6"/></svg>';
  }
  if (type === 'download') {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v10m-4-4 4 4 4-4"/><path d="M5 19h14"/></svg>';
  }
  return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';
};

document.querySelectorAll('.button').forEach(button => {
  stripTrailingGlyph(button);
  button.querySelectorAll('.link-indicator').forEach(node => node.remove());
});

function addLinkIndicator(link) {
  stripTrailingGlyph(link);
  link.querySelectorAll('.link-indicator').forEach(node => node.remove());

  const isDownload = link.hasAttribute('download');
  const href = link.getAttribute('href') || '';
  const url = href ? new URL(href, window.location.href) : null;
  const isExternal = !!url && url.origin !== window.location.origin;
  const type = isDownload ? 'download' : isExternal ? 'external' : 'internal';

  const indicator = document.createElement('span');
  indicator.className = 'link-indicator link-indicator-' + type;
  indicator.setAttribute('aria-hidden', 'true');
  indicator.innerHTML = iconSvg(type);
  const label = link.matches('.documentation-menu-item') ? link.querySelector('strong') : link;
  label.append(indicator);
}
document.querySelectorAll('.documentation-menu-item[href^="https://github.com/"]').forEach(addLinkIndicator);
document.querySelectorAll('.text-link, .home-gallery, .home-install-links a, .footer-column a, .footer-version, .report-preview-link, .capability > a, .catalog-summary-actions a, .catalog-help a, #repoLink').forEach(addLinkIndicator);

// Small dependency-free PowerShell highlighter for the site's short examples.
function powerShellTokens(source) {
  const tokenPattern = /(#.*$)|('(?:''|[^'])*'|"(?:`.|[^"])*")|(\$[A-Za-z_][\w:]*)|(\b(?:Add|Get|Set|Test|Sync|Install|Import|Format|Convert|ConvertFrom|ConvertTo|Start|Remove|Join|Where|Select|New|Write|Read|Enable|Disable|Invoke|Clear|Copy|Move|Restart|Stop|Out|Export|Update|Uninstall|Compare|Measure|Split|Resolve|Register|Unregister|Find|Save|Publish|Wait|Initialize|Confirm)-[A-Za-z0-9-]+\b)|((?<![\w-])-[A-Za-z][A-Za-z0-9-]*)|(\b(?:True|False|null)\b)|([|`])|(\b(?:x64|x86|ARM64|en-us|MonthlyEnterprise|PSGallery|Stop)\b)/gmi;
  let last = 0;
  const fragment = document.createDocumentFragment();
  for (const match of source.matchAll(tokenPattern)) {
    if (match.index > last) fragment.append(document.createTextNode(source.slice(last, match.index)));
    const span = document.createElement('span');
    span.className = match[1] ? 'ps-comment' :
      match[2] ? 'ps-string' :
      match[3] ? 'ps-variable' :
      match[4] ? 'ps-cmdlet' :
      match[5] ? 'ps-param' :
      match[6] ? 'ps-keyword' :
      match[7] ? 'ps-operator' : 'ps-value';
    // Break long Windows paths at folder boundaries without changing clipboard text.
    if (match[2] && match[0].includes('\\')) {
      match[0].split('\\').forEach((part, index) => {
        if (index) span.append('\\', document.createElement('wbr'));
        span.append(part);
      });
    } else {
      span.textContent = match[0];
    }
    fragment.append(span);
    last = match.index + match[0].length;
  }
  if (last < source.length) fragment.append(document.createTextNode(source.slice(last)));
  return fragment;
}
function highlightPowerShell(code) {
  if (code.dataset.highlighted === 'true') return;
  const source = code.textContent;
  const fragment = document.createDocumentFragment();
  source.split('\n').forEach((line, index) => {
    if (index) fragment.append(document.createTextNode('\n'));
    const row = document.createElement('span');
    row.className = 'code-line';
    const content = document.createElement('span');
    content.className = 'code-line-source';
    content.append(powerShellTokens(line));
    row.append(content);
    fragment.append(row);
  });
  code.classList.add('numbered-code');
  code.replaceChildren(fragment);
  code.dataset.highlighted = 'true';
}
document.querySelectorAll('.code-block pre code, .preview-code pre code').forEach(highlightPowerShell);
const quickstartToc = document.querySelector('.quickstart-toc');
if (quickstartToc) {
  const links = [...quickstartToc.querySelectorAll('a[href^="#"]')];
  const sections = links.map(link => document.getElementById(link.hash.slice(1)));
  function markQuickstart(index) {
    links.forEach((link, i) => {
      if (i === index) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    });
  }
  let pending = false;
  function updateQuickstart() {
    pending = false;
    let active = 0;
    for (let i = 0; i < sections.length; i++) {
      if (sections[i].getBoundingClientRect().top <= 130) active = i;
    }
    // Multiple anchors may share the same final scroll position on a tall screen.
    if (window.scrollY > 0 && window.scrollY + innerHeight >= document.documentElement.scrollHeight - 2) {
      const target = links.findIndex(link => link.hash === location.hash);
      active = target >= 0 && sections[target].getBoundingClientRect().top >= 0 ? target : sections.length - 1;
    }
    markQuickstart(active);
  }
  window.addEventListener('scroll', () => {
    if (!pending) { pending = true; requestAnimationFrame(updateQuickstart); }
  }, {passive: true});
  window.addEventListener('resize', updateQuickstart);
  window.addEventListener('hashchange', updateQuickstart);
  links.forEach((link, i) => link.addEventListener('click', () => markQuickstart(i)));
  updateQuickstart();
}


// Static guides and questions are ready immediately. Releases arrive from GitHub.
function initDocsSearch(itemName) {
  const docsSearch = document.querySelector('.docs-search');
  const input = docsSearch.querySelector('input');
  const clear = docsSearch.querySelector('button');
  const status = docsSearch.querySelector('[role="status"]');
  const topics = document.querySelector('.docs-sidebar .docs-topics');
  const empty = document.querySelector('.docs-empty');
  const groups = [...document.querySelectorAll('.docs-list .docs-group')].map(section => {
    const heading = section.querySelector('h2');
    const link = topics.querySelector('a[href="#' + heading.id + '"]');
    const count = document.createElement('span');
    count.className = 'docs-topic-count';
    count.setAttribute('aria-hidden', 'true');
    link.append(count);
    const toggle = section.querySelector('.docs-group-toggle');
    const items = [...section.querySelectorAll('details')].map(node => ({
      node,
      text: [(node.dataset.tag || ''), ...Array.from(node.children, child => child.textContent)].join(' ').toLocaleLowerCase(),
      wasOpen: false
    }));
    const allOpen = () => items.every(({node}) => node.hidden || node.open);
    function refreshToggle() {
      const expanded = allOpen();
      toggle.toggleAttribute('data-expanded', expanded);
      toggle.textContent = expanded ? 'Collapse all' : 'Expand all';
    }
    toggle.addEventListener('click', () => {
      const expand = !allOpen();
      items.forEach(({node}) => { if (!node.hidden) node.open = expand; });
      refreshToggle();
    });
    section.addEventListener('toggle', refreshToggle, true);
    return {section, heading, link, count, toggle, items, refreshToggle};
  });

  // Reflect the section being read, including the last one on tall screens.
  function markTopic(current) {
    for (const group of groups) {
      if (group === current) group.link.setAttribute('aria-current', 'location');
      else group.link.removeAttribute('aria-current');
    }
  }
  function updateTopic() {
    const visible = groups.filter(group => !group.section.hidden);
    let current = visible[0];
    for (const group of visible) {
      if (group.heading.getBoundingClientRect().top <= 84) current = group;
    }
    if (window.scrollY > 0 && window.scrollY + innerHeight >= document.documentElement.scrollHeight - 2) {
      current = visible[visible.length - 1];
    }
    markTopic(current);
  }
  let pending = false;
  function scheduleTopic() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => { pending = false; updateTopic(); });
  }
  window.addEventListener('scroll', scheduleTopic, {passive: true});
  window.addEventListener('resize', scheduleTopic);
  for (const group of groups) {
    group.link.addEventListener('click', () => markTopic(group));
    group.section.addEventListener('toggle', scheduleTopic, true);
  }
  let searching = false;
  function filterDocs() {
    const terms = input.value.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
    const active = terms.length > 0;
    // Prefer actual content. Fall back to the topic title for a category-only query.
    const containsTerms = text => terms.every(term => text.includes(term));
    const topicSearch = active && !groups.some(group => group.items.some(item => containsTerms(item.text)));
    let count = 0;
    for (const group of groups) {
      const wholeTopic = topicSearch && containsTerms(group.heading.textContent.toLocaleLowerCase());
      let visible = 0;
      for (const item of group.items) {
        if (active && !searching) item.wasOpen = item.node.open;
        const matches = !active || wholeTopic || containsTerms(item.text);
        item.node.hidden = !matches;
        if (active) item.node.open = matches;
        else if (searching) item.node.open = item.wasOpen;
        if (matches) visible++;
      }
      group.section.hidden = visible === 0;
      group.link.hidden = visible === 0;
      group.count.textContent = String(visible);
      group.toggle.hidden = visible < 2;
      group.refreshToggle();
      count += visible;
    }
    searching = active;
    topics.hidden = count === 0;
    empty.hidden = count !== 0;
    scheduleTopic();
    clear.hidden = input.value.length === 0;
    status.textContent = active ? count + ' matching ' + itemName + (count === 1 ? '' : 's') : '';
  }
  input.addEventListener('input', filterDocs);
  clear.addEventListener('click', () => { input.value = ''; filterDocs(); input.focus(); });
  input.addEventListener('keydown', event => {
    if (event.key === 'Escape' && input.value) { event.preventDefault(); input.value = ''; filterDocs(); }
  });
  // A shortcut to a filtered-out guide must still open its destination.
  document.querySelectorAll('.documentation-links a[href^="#"]').forEach(link => {
    link.addEventListener('click', () => {
      if (searching) { input.value = ''; filterDocs(); }
      if (link.hash === location.hash) openGuide();
    });
  });
  docsSearch.hidden = false;
  filterDocs();
}

if (document.querySelector('.guides-page .docs-search, .faq-page .docs-search')) {
  initDocsSearch(document.body.classList.contains('guides-page') ? 'guide' : 'question');
}

// Published releases come from GitHub. Keep the static upcoming summary separate.
// Render a small safe Markdown subset with DOM nodes and text content,
// never interpret release content as HTML or allow non-HTTPS links.
const releaseList = document.getElementById('release-list');
if (releaseList) {
  const repository = 'https://github.com/roryvossepoel/OSDStage';
  const status = document.getElementById('release-status');
  const element = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  const appendInline = (parent, text, tag) => {
    const tokens = /\x60([^\x60]+)\x60|\[([^\]]+)\]\(([^)]+)\)|\*\*([^*]+)\*\*/g;
    let offset = 0;
    for (const match of text.matchAll(tokens)) {
      parent.append(document.createTextNode(text.slice(offset,match.index)));
      if (match[1]) parent.append(element('code',match[1]));
      else if (match[2]) {
        try {
          const url = new URL(match[3], repository+'/blob/'+encodeURIComponent(tag)+'/');
          if (url.protocol !== 'https:') throw Error('Unsupported URL');
          const link = element('a',match[2]);
          link.href = url.href;
          parent.append(link);
        } catch { parent.append(document.createTextNode(match[2])); }
      } else parent.append(element('strong',match[4]));
      offset = match.index+match[0].length;
    }
    parent.append(document.createTextNode(text.slice(offset)));
  };
  const releaseBody = (text, tag) => {
    const body = element('div','','release-body');
    let list=null, code=null, language='', codeLines=[];
    function finishCode() {
      if (!code) return;
      code.textContent = codeLines.join('\n');
      if (/^(powershell|pwsh|ps1|ps)$/i.test(language) ||
          (!language && /\b(?:Add|Get|Set|Test|Sync|Install|Import)-OSDStage[\w-]*\b|\b(?:Install|Import)-Module\b/i.test(code.textContent))) {
        code.parentElement.classList.add('release-powershell');
        highlightPowerShell(code);
      }
      code=null; language=''; codeLines=[];
    }
    for (const line of String(text||'').split(/\r?\n/)) {
      const fence = /^\x60{3,}\s*([\w-]*)\s*$/.exec(line);
      if (fence) {
        if (code) finishCode();
        else { language=fence[1]; const pre=element('pre');code=element('code');pre.append(code);body.append(pre); }
        list=null;continue;
      }
      if (code) { codeLines.push(line);continue; }
      if (!line.trim()) { list=null;continue; }
      const heading = /^(#{1,6})\s+(.+)$/.exec(line);
      const bullet = /^\s*[-*]\s+(.+)$/.exec(line);
      if (heading) {
        list=null;
        if (heading[1]==='#' && heading[2].includes(tag)) continue;
        const h=element('h3');appendInline(h,heading[2],tag);body.append(h);
      } else if (bullet) {
        if (!list) {list=element('ul');body.append(list);}
        const li=element('li');appendInline(li,bullet[1],tag);list.append(li);
      } else {
        list=null;const p=element('p');appendInline(p,line,tag);body.append(p);
      }
    }
    finishCode();
    if (!body.hasChildNodes()) body.append(element('p','No release description was supplied.'));
    return body;
  };
  async function loadReleaseNotes() {
    status.textContent='Loading published releases…';
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),10000);
    try {
      const response=await fetch('https://api.github.com/repos/roryvossepoel/OSDStage/releases?per_page=20',{
        headers:{Accept:'application/vnd.github+json'},signal:controller.signal
      });
      if (!response.ok) throw Error('Release feed unavailable');
      const data=await response.json();
      if (!Array.isArray(data)) throw Error('Unexpected release feed');
      const releases=data.filter(r=>r && !r.draft && typeof r.tag_name==='string' && r.tag_name.trim())
        .map(release=>({release, timestamp:Date.parse(release.published_at)}))
        .sort((a,b)=>(b.timestamp||0)-(a.timestamp||0));
      if (!releases.length) {status.textContent='No published releases returned. View GitHub for the complete history.';return;}
      const topics=document.querySelector('.docs-topics');
      const monthTemplate=document.getElementById('release-month');
      const fragment=document.createDocumentFragment();
      const months=new Map();
      const monthFormat=new Intl.DateTimeFormat('en-GB',{month:'long',year:'numeric',timeZone:'UTC'});
      const dayFormat=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
      releases.forEach(({release,timestamp},index)=>{
        const date=Number.isFinite(timestamp) ? new Date(timestamp) : null;
        const key=date ? date.toISOString().slice(0,7) : 'undated';
        if (!months.has(key)) {
          const clone=monthTemplate.content.cloneNode(true);
          const topic=clone.querySelector('a');
          const section=clone.querySelector('section');
          const heading=section.querySelector('h2');
          heading.id='releases-'+key;
          heading.textContent=date ? monthFormat.format(date) : 'Undated releases';
          section.setAttribute('aria-labelledby',heading.id);
          section.querySelector('button').setAttribute('aria-describedby',heading.id);
          topic.href='#'+heading.id;
          topic.querySelector('span').textContent=heading.textContent;
          topics.append(topic);
          fragment.append(section);
          months.set(key,section);
        }
        const tag=release.tag_name;
        const card=element('details','','release-card');
        card.id='release-'+tag;
        card.dataset.tag=tag;
        card.open=index===0 && location.hash!=='#upcoming';
        const summary=element('summary');
        const header=element('span','','release-card-header');
        const title=element('span','','release-card-title');
        const name=String(release.name || '').trim();
        const version=tag.replace(/^v(?=\d)/i,'');
        const titleText=!name ? tag : name.toLowerCase().includes(version.toLowerCase()) ? name : name+' · '+tag;
        title.append(element('strong',titleText));
        if (date) {
          const published=element('time',dayFormat.format(date),'release-version');
          published.dateTime=date.toISOString();
          title.append(published);
        }
        const kind=element('span',release.prerelease?'Pre-release':'Stable release','release-kind');
        if (release.prerelease) kind.classList.add('is-preview');
        header.append(title,kind);
        summary.append(header);
        const link=element('a','View on GitHub','text-link');
        link.href=repository+'/releases/tag/'+encodeURIComponent(tag);
        addLinkIndicator(link);
        card.append(summary,releaseBody(release.body,tag),link);
        months.get(key).append(card);
      });
      releaseList.append(fragment);
      status.hidden=true;
      initDocsSearch('release');
      // These anchor targets did not exist when the browser first resolved the URL.
      if (location.hash.startsWith('#releases-')) document.getElementById(location.hash.slice(1))?.scrollIntoView();
      else openGuide();
    } catch {
      status.hidden=false;
      status.textContent='Release notes could not be loaded. View the current release history on GitHub.';
    } finally {clearTimeout(timer);}
  }
  loadReleaseNotes();
}
