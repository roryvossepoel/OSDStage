const D = Deployment;
const h = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const byId = id => document.getElementById(id);
const storageKey = 'osdstage.deployment.preview.1';
const link = key => '#/' + key;
const clone = data => JSON.parse(JSON.stringify(data));
let project = {base:null, parts:{}}, appPicker, noticeTimer, previousNotice;
let page = 'start', category = 'home', editorTrigger, lastSelections = '';

try {
  const saved = JSON.parse(sessionStorage.getItem(storageKey));
  if (saved && saved.parts && Object.keys(saved.parts).every(k => k === 'apps' || D.types.includes(k))) {
    project = D.onlineProject(D.storageProject(saved));
  }
} catch {}

function persist() {
  try { sessionStorage.setItem(storageKey, JSON.stringify(D.storageProject(project))); } catch {}
}

function say(text) {
  const notice = byId(page === 'start' ? 'foundation-notice' : 'project-notice');
  if (previousNotice && previousNotice !== notice) previousNotice.textContent = '';
  previousNotice = notice;
  notice.textContent = text;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => notice.textContent = '', 3300);
}

function sourceRemovals(nextBase) {
  const before = BuilderScopes.baseState(project.base || {});
  const catalogChanged = before.source !== 'builtin' &&
    (nextBase.source === 'builtin' || before.catalog.trim() !== nextBase.catalog.trim());
  return D.selections(project).filter(item => {
    if (item.type === 'builtin') return !nextBase.enableBuiltIns;
    return catalogChanged && (item.type === 'repo' || BuilderComponents.isRepository(item.type));
  });
}

function commit(key, state) {
  const before = new Set(D.selections(project).map(item => item.key));
  if (key === 'base') {
    for (const item of sourceRemovals(state)) {
      if (BuilderComponents.isRepository(item.type)) D.removeComponent(project.parts, item);
    }
    project.base = clone(state);
    appPicker?.close();
    appPicker = mountApps();
    say('Deployment settings saved.');
  } else {
    project.parts = D.savePart(project.parts,key,clone(state));
    const added = D.selections(project).filter(item => !before.has(item.key));
    if (added.length) announceAddition(added);
    else say(D.title(key) + ' saved.');
  }
  persist();
  location.hash = link(page);
}

function current() {
  return D.route(location.hash.startsWith('#/') ? location.hash.slice(2) : 'start',project);
}

function announceAddition(items) {
  say((items.length === 1 ? items[0].name : items.length + ' items') + ' added to your deployment.');
}

function sidebar() {
  const items = D.selections(project), list = byId('selection-list');
  const reviewing = page === 'review', choosing = page !== 'start' && !reviewing;
  const count = items.length + (items.length === 1 ? ' item' : ' items');
  byId('selection-review').hidden = !choosing || !items.length;
  byId('mobile-review').hidden = !choosing || !items.length;
  byId('mobile-count').textContent = count;
  byId('selection-toggle').setAttribute('aria-expanded', String(reviewing || byId('selection-toggle').getAttribute('aria-expanded') === 'true'));
  const signature = JSON.stringify(items);
  if (lastSelections === signature) return;
  lastSelections = signature;
  byId('selection-count').textContent = count;
  list.hidden = !items.length;
  byId('selection-empty').hidden = !!items.length;
  const scrollTop = list.scrollTop;
  list.innerHTML = items.map((item, index) => {
    const label = '<strong>' + h(item.name) + '</strong><small>' + h(item.detail) + '</small>';
    const edit = item.editable
      ? '<button type="button" class="selection-edit" data-edit="' + index + '" aria-haspopup="dialog" aria-label="Edit ' + h(item.name) + '">' + label + '</button>'
      : '<div class="selection-label">' + label + '</div>';
    return '<li>' + edit + '<button type="button" class="part-remove" data-remove-item="' + index + '" aria-label="Remove ' + h(item.name) + '" title="Remove ' + h(item.name) + '">×</button></li>';
  }).join('');
  list.scrollTop = scrollTop;
  list.onclick = event => {
    const button = event.target.closest('button');
    if (!button) return;
    const editing = button.hasAttribute('data-edit');
    const index = Number(editing ? button.dataset.edit : button.dataset.removeItem), item = items[index];
    const isApp = item.type === 'builtin' || item.type === 'repo';
    if (editing) {
      if (isApp) appPicker.open(item.type, item.id, button);
      else location.hash = link(item.type);
      return;
    }
    if (isApp) appPicker.remove(item.type, item.id);
    else {
      D.removeComponent(project.parts, item);
      persist();
      sidebar();
      updateCards();
      if (page === 'review') renderReview();
    }
    say(item.name + ' removed.');
    const next = list.children[Math.min(index, list.children.length - 1)]?.querySelector('.part-remove');
    (next || byId('choose-step')).focus({preventScroll:true});
  };
}

function updateCards() {
  const base = BuilderScopes.baseState(project.base || {});
  const repositoryEnabled = base.source !== 'builtin';
  const moduleSource = base.moduleVersion === 'current' ? 'Latest stable' : base.moduleVersion;
  byId('foundation-module').textContent = base.moduleSource === 'local' ? 'Local module' : 'PowerShell Gallery · ' + moduleSource;
  byId('foundation-builtins').textContent = base.enableBuiltIns ? 'Enabled' : 'Disabled';
  const catalog = byId('foundation-catalog');
  if (repositoryEnabled) {
    try { catalog.textContent = new URL(base.catalog).host || 'Catalog configured'; }
    catch { catalog.textContent = 'Check the catalog URL'; }
  } else {
    catalog.textContent = 'Add a catalog for your own apps';
  }
  byId('foundation-connect').textContent = repositoryEnabled ? 'Edit repository' : 'Connect repository';
  byId('app-repository-setup').hidden = repositoryEnabled;
  byId('repository-setup').hidden = repositoryEnabled;
  byId('repository-packages').hidden = false;
  for (const card of document.querySelectorAll('.builder-card[data-route]')) {
    const requiresRepo=BuilderComponents.isRepository(card.dataset.route),unavailable=requiresRepo&&!repositoryEnabled;
    if(requiresRepo){card.setAttribute('aria-disabled',String(unavailable));card.classList.toggle('repository-required',unavailable);card.tabIndex=unavailable?-1:0;const status=card.querySelector('.repository-required-label');if(status)status.hidden=!unavailable;}
    const added = Object.hasOwn(project.parts, card.dataset.route);
    const tag = card.querySelector('.project-badge');
    if (!added) tag?.remove();
    if (added && !tag) {
      const badge = document.createElement('span');
      badge.className = 'project-badge';
      badge.textContent = 'Added';
      card.querySelector('div').append(badge);
    }
  }
}

function reviewIssue(issue) {
  const type = D.types.find(key => issue.startsWith(D.title(key) + ' · '));
  if (type) return '<li>' + h(issue) + ' <a href="' + link(type) + '">Edit ' + h(D.title(type)) + '</a></li>';
  const settings = !issue.startsWith('Apps ·') && !issue.startsWith('Add a component');
  return '<li>' + h(issue) + ' <a href="' + link(settings ? 'base' : 'home') + '">' +
    (settings ? 'Open deployment settings' : 'Choose components') + '</a></li>';
}

function renderReview() {
  const out = D.build(project, appPicker?.catalogRows), feedback = byId('review-help');
  byId('review-output').hidden = !!out.issues.length;
  if (out.issues.length) {
    byId('review-code').replaceChildren();
    byId('copy-script').onclick=null;
    byId('download-script').onclick=null;
    feedback.innerHTML = '<div class="project-empty"><ul>' + out.issues.map(reviewIssue).join('') + '</ul></div>';
    return;
  }
  feedback.replaceChildren();
  if (out.files.length) {
    feedback.innerHTML = '<div class="project-empty"><strong>Files to supply</strong><ul>' +
      out.files.map(file => '<li>' + h(file.purpose) + ' <code>' + h(file.path) + '</code></li>').join('') +
      '</ul><p>Keep relative paths next to the saved script. When pasting the script, first change to the directory containing those files.</p></div>';
  }
  if(BuilderCore.hasInlineWifiPassword(BuilderComponents.state('wifi',project.parts.wifi||{}))){
    const warning=document.createElement('p');
    warning.className='wifi-script-warning';
    warning.textContent='This script contains a clear-text Wi-Fi password. Keep the script and any copies secure.';
    feedback.append(warning);
  }
  BuilderCodeView.render(byId('review-code'), out.code);
  byId('copy-script').onclick = async () => {
    try {
      await navigator.clipboard.writeText(out.code);
      say('WinPE script copied.');
    } catch {
      byId('script-preview').open = true;
      const code = byId('review-code'), range = document.createRange(), selection = getSelection();
      code.focus();
      range.selectNodeContents(code);
      selection.removeAllRanges();
      selection.addRange(range);
      say('Press Ctrl+C to copy the selected script.');
    }
  };
  byId('download-script').onclick = () => {
    const url = URL.createObjectURL(new Blob(['\uFEFF', out.code], {type:'text/plain;charset=utf-8'}));
    const download = document.createElement('a');
    download.href = url;
    download.download = 'Stage-OSDStage.ps1';
    download.click();
    setTimeout(() => URL.revokeObjectURL(url), 1200);
  };
}

function show(scroll = true, initial = false) {
  FoundationHelp.close();
  let route = current();
  if(BuilderComponents.isRepository(route)&&BuilderScopes.baseState(project.base||{}).source==='builtin')route='repository';
  const previous = byId('inline-editor');
  if (previous?.open) previous.close();
  previous?.remove();
  if (byId('app-dialog').open) byId('app-dialog').close();
  const isEditor = route === 'base' || D.types.includes(route);

  if (!isEditor) {
    page = ['start', 'review', 'windows', 'repository'].includes(route) ? route : 'home';
    if (page !== 'start' && page !== 'review') category = page;
  } else if (initial && route !== 'base') {
    page = category = BuilderComponents.isRepository(route) ? 'repository' : 'windows';
  }
  const starting = page === 'start', reviewing = page === 'review';
  byId('choose-step').href = link(category);
  const step = starting ? 'start-step' : reviewing ? 'review-step' : 'choose-step';
  for (const link of document.querySelectorAll('.project-steps a')) {
    if (link.id === step) link.setAttribute('aria-current', 'step');
    else link.removeAttribute('aria-current');
  }
  byId('foundation-view').hidden = !starting;
  byId('choose-view').hidden = starting || reviewing;
  byId('review-view').hidden = !reviewing;
  byId('project-aside').hidden = starting;
  for (const tab of document.querySelectorAll('[data-category]')) {
    if (tab.dataset.category === category) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  for (const panel of document.querySelectorAll('[data-category-panel]')) panel.hidden = panel.dataset.categoryPanel !== category;
  updateCards();
  sidebar();
  if (reviewing) renderReview();
  else {
    byId('review-code').replaceChildren();
    byId('copy-script').onclick=null;
    byId('download-script').onclick=null;
  }

  if (isEditor) {
    editorTrigger = document.activeElement;
    const isBase = route === 'base', titleId = isBase ? 'editor-title' : 'component-title';
    const editor = document.createElement('dialog');
    editor.id = 'inline-editor';
    editor.className = 'builder-dialog' + (isBase ? ' deployment-builder' : '');
    editor.setAttribute('aria-labelledby', titleId);
    editor.innerHTML = inlineEditors[isBase ? 'base' : 'component'];
    byId('main').append(editor);
    const connecting = isBase && editorTrigger?.dataset.baseFocus === 'source';
    if (isBase) mountBase(connecting); else mountComponent(route);
    const cancel = () => { location.hash = link(page); };
    editor.oncancel = event => { event.preventDefault(); cancel(); };
    editor.querySelector('[data-cancel]').onclick = cancel;
    editor.querySelector('.dialog-close').onclick = cancel;
    editor.showModal();
    (connecting ? byId('base-catalog') : byId(titleId)).focus();
  } else if (scroll) {
    const fallback = starting ? byId('foundation-view') : reviewing ? byId('review-view') :
      document.querySelector('[data-category-panel="' + category + '"]');
    const target = editorTrigger?.isConnected && editorTrigger !== document.body ? editorTrigger : fallback;
    editorTrigger = null;
    target.focus({preventScroll:true});
    target.scrollIntoView({block:'nearest'});
  }
}

document.addEventListener('click',event=>{if(event.target.closest('.builder-card[aria-disabled=true]')){event.preventDefault();event.stopImmediatePropagation();}},true);
document.querySelector('.skip-link').addEventListener('click', event => {
  event.preventDefault();
  byId('main').focus();
});
const selectionToggle = byId('selection-toggle');
selectionToggle.hidden = false;
selectionToggle.addEventListener('click', () => {
  selectionToggle.setAttribute('aria-expanded', String(selectionToggle.getAttribute('aria-expanded') !== 'true'));
});
window.addEventListener('hashchange', () => show());
appPicker = mountApps();
show(!!location.hash, true);
