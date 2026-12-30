const D = Deployment;
const h = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const byId = id => document.getElementById(id);
// The public preview deliberately keeps project state in memory only.
const link = key => '#/' + key;
const clone = data => JSON.parse(JSON.stringify(data));
let project = {base:null, parts:{}}, appPicker, noticeTimer, previousNotice;
let page = 'landing', category = 'home', editorTrigger, lastSelections = '', foundationConfirmed = false, repositoryConfirmed = false;
let pendingComponentDraft=null, editorCardKey=null, pendingRemoval=null;
let lastBuilderPage=null;

function persist() { /* No persistent storage of repository URLs or project values in preview. */ }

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
    state={...state,enableBuiltIns:true};
    try {
      if (state.source !== 'builtin') state={...state,catalog:WorkspaceRepository.url(state.catalog)};
    } catch (e) {
      const field=byId('base-errors');
      if(field)field.textContent=e.message;else say(e.message);
      return;
    }
    for (const item of sourceRemovals(state)) {
      if (BuilderComponents.isRepository(item.type)) D.removeComponent(project.parts, item);
    }
    if(project.reconnectCatalog && state.source !== 'builtin'){
      // Bind the retained IDs only after the catalog dialog has checked all
      // packages and obtained approval for each change.
      const verified=Workspace.approvedCatalog(state.catalog);
      if(!verified)return;
      const apps=project.parts.apps;
      if(apps){
        const ids=new Map(verified.map(r=>[r.id.toLowerCase(),r.id]));
        apps.repoSelected=apps.repoSelected.map(id=>ids.get(id.toLowerCase()));
        apps.catalog=state.catalog;
      }
      project.reconnectCatalog=false;
      delete project.packages;
    }
    project.base = clone(state);
    Workspace.setSource(state.source === 'builtin' ? '' : state.catalog);
    appPicker?.close();
    appPicker = mountApps();
    // Catalog changes also update the base state. Clear any previous notice on reconnect.
    say(page === 'start' ? 'Deployment settings saved.' : '');
  } else {
    project.parts = D.savePart(project.parts,key,clone(state));
    const added = D.selections(project).filter(item => !before.has(item.key));
    if (added.length) announceAddition(added);
    else say(D.title(key) + ' saved.');
  }
  persist();
  Workspace.render();
  sidebar();
  if (page === 'review') renderReview();
  location.hash = link(page);
}

function current() {
  return D.route(location.hash.startsWith('#/') ? location.hash.slice(2) : 'start',project);
}

function announceAddition(items) {
  say((items.length === 1 ? items[0].name : items.length + ' items') + ' added to your deployment.');
}

function renderAttention(items) {
  const panel=byId('project-attention'),list=panel.querySelector('ul');
  panel.hidden=!items.some(item=>item.problem);
  list.replaceChildren();
  items.forEach((item,index)=>{
    if(!item.problem)return;
    const row=document.createElement('li'),text=document.createElement('div'),title=document.createElement('strong');
    title.textContent=item.name+(item.version?' '+item.version:'');
    text.append(title,document.createTextNode(item.problem));
    row.append(text);
    function action(label,onClick){
      const button=document.createElement('button');
      button.type='button';
      button.className='project-action';
      button.textContent=label;
      button.setAttribute('aria-label',label+' · '+title.textContent);
      button.onclick=()=>onClick(button);
      row.append(button);
    }
    if(item.fix==='edit')action('Edit',button=>appPicker.open(item.type,item.id,button));
    if(item.fix==='foundation')action('Review Foundation',()=>{
      if(page==='start')byId('foundation-title').focus();
      else location.hash=link('start');
    });
    if(item.fix==='pins')action('Use initial pins',()=>{
      commit('taskbar',{...project.parts.taskbar,taskbarPinMode:'Initial'});
    });
    action('Remove',()=>requestSelectionRemoval(item,index));
    list.append(row);
  });
}

function sidebar() {
  Workspace.render();
  const items = Workspace.presentSelections(DeploymentProject.review(project)), list = byId('selection-list');
  byId('project-reconnect').hidden=!project.reconnectCatalog;
  byId('project-builtin-only').hidden=!project.reconnectCatalog||DeploymentProject.hasPackages(project.parts);
  const reviewing = page === 'review', choosing = page === 'home';
  byId('cart-foundation').textContent = foundationConfirmed ? 'Configured' : foundationDraft ? 'Changes pending' : 'Default settings';
  byId('cart-repository').textContent = Workspace.connectionLabel();
  const count = items.length + (items.length === 1 ? ' item' : ' items');
  byId('selection-review').hidden = !choosing || !items.length;
  byId('mobile-review').hidden = !choosing || !items.length;
  byId('mobile-count').textContent = count;
  byId('selection-toggle').setAttribute('aria-expanded', String(reviewing || byId('selection-toggle').getAttribute('aria-expanded') === 'true'));
  const signature = JSON.stringify(items);
  if (lastSelections === signature) return;
  lastSelections = signature;
  renderAttention(items);
  byId('selection-count').textContent = count;
  list.hidden = !items.length;
  byId('selection-empty').hidden = !!items.length;
  const scrollTop = list.scrollTop;
  list.innerHTML = items.map((item, index) => {
    const detail=item.problem?(item.version?item.version+' · ':'')+'Needs attention':item.detail;
    const label = '<div class="selection-label"><strong>' + h(item.name) + '</strong><small>' + h(detail) + '</small></div>';
    const edit = item.editable && item.fix!=='pins'
      ? '<button type="button" class="selection-icon-button selection-edit-action" data-edit="' + index + '" aria-haspopup="dialog" aria-label="Edit ' + h(item.name) + '" title="Edit ' + h(item.name) + '"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m15 5 4 4M4 20l5-1L20 8a2.8 2.8 0 0 0-4-4L5 15l-1 5Z"/></svg></button>'
      : '';
    const remove='<button type="button" class="selection-icon-button part-remove" data-remove-item="' + index + '" aria-haspopup="dialog" aria-label="Remove ' + h(item.name) + '" title="Remove ' + h(item.name) + '"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m6 6 12 12M18 6 6 18"/></svg></button>';
    return '<li data-selection-key="'+h(item.key)+'"><span class="selection-component-icon" aria-hidden="true">'+Workspace.componentIcon(item)+'</span>'+label+'<div class="selection-item-actions">'+edit+remove+'</div></li>';
  }).join('');
  list.scrollTop = scrollTop;
  list.onclick = event => {
    const button = event.target.closest('button');
    if (!button) return;
    const editing = button.hasAttribute('data-edit');
    const index = Number(editing ? button.dataset.edit : button.dataset.removeItem), item = items[index];
    if(!item)return;
    const isApp = item.type === 'builtin' || item.type === 'repo';
    if (editing) {
      if (isApp) appPicker.open(item.type, item.id, button);
      else openWorkspaceComponent(item.type,button);
      return;
    }
    requestSelectionRemoval(item,index);
  };
}

function requestSelectionRemoval(item,index){
  const dialog=byId('selection-remove-confirm');
  if(dialog.open)return;
  pendingRemoval={key:item.key,index};
  byId('selection-remove-name').textContent=item.name;
  dialog.showModal();
  byId('selection-remove-cancel').focus();
}

function confirmSelectionRemoval(){
  if(!pendingRemoval)return;
  const item=Workspace.presentSelections(D.selections(project)).find(i=>i.key===pendingRemoval.key);
  if(item){
    if(item.type==='builtin'||item.type==='repo')appPicker.remove(item.type,item.id);
    else{
      D.removeComponent(project.parts,item);
      persist();
      sidebar();
      updateCards();
      if(page==='review')renderReview();
    }
    say(item.name+' removed.');
  }
  byId('selection-remove-confirm').close();
}

function restoreRemovalFocus(){
  const previous=pendingRemoval;
  pendingRemoval=null;
  if(!previous)return;
  const list=byId('selection-list');
  const same=[...list.children].find(el=>el.dataset.selectionKey===previous.key);
  const next=same||list.children[Math.min(previous.index,list.children.length-1)];
  const target=next?.querySelector('.part-remove')||(page==='review'?byId('review-step'):byId('choose-step'));
  target.focus({preventScroll:true});
}

function updateCards() {
  const base = BuilderScopes.baseState(project.base || {});
  const repositoryEnabled = base.source !== 'builtin';
  byId('app-repository-setup').hidden = repositoryEnabled;
  byId('repository-setup').hidden = repositoryEnabled;
  byId('repository-packages').hidden = !repositoryEnabled;
  for (const card of document.querySelectorAll('.builder-card[data-route]')) {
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
  if(issue==='Reconnect your catalog to validate the imported selections.')return '<li>'+h(issue)+' <a href="'+link('repository')+'">Open Content sources</a></li>';
  const type = D.types.find(key => issue.startsWith(D.title(key) + ' · '));
  if (type) return '<li>' + h(issue) + ' <a href="' + link(type) + '">Edit ' + h(D.title(type)) + '</a></li>';
  const settings = !issue.startsWith('Apps ·') && !issue.startsWith('Add a component');
  return '<li>' + h(issue) + ' <a href="' + link(settings ? 'start' : 'home') + '">' +
    (settings ? 'Open deployment settings' : 'Choose components') + '</a></li>';
}

function renderReview() {
  const out = WorkspaceCode.build(project, appPicker?.catalogRows), feedback = byId('review-help');
  out.issues.push(...Workspace.reviewIssues(project));
  if(project.reconnectCatalog)out.issues=['Reconnect your catalog to validate the imported selections.'];
  const empty = D.selections(project).length === 0;
  const unavailable = empty || out.issues.length > 0;
  byId('review-intro').hidden = empty;
  byId('review-output').hidden = unavailable;
  if (unavailable) {
    byId('review-code').replaceChildren();
    byId('copy-script').onclick=null;
    byId('download-script').onclick=null;
    feedback.innerHTML = empty
      ? '<div class="project-empty"><p>Add at least one component to generate your PowerShell script.</p><a class="text-link" href="' + link('home') + '">Choose components <span aria-hidden="true">→</span></a></div>'
      : '<div class="project-empty"><ul>' + out.issues.map(reviewIssue).join('') + '</ul></div>';
    return;
  }
  feedback.replaceChildren();
  if (out.files.length) {
    feedback.innerHTML = '<div class="project-empty"><strong>Files to supply</strong><ul>' +
      out.files.map(file => '<li>' + h(file.purpose) + ' <code>' + h(file.path) + '</code></li>').join('') +
      '</ul><p>The download includes only the PowerShell script. Supply the listed files separately. For relative paths, place the <code>Files</code> folder next to your deployment script. Absolute paths must be accessible in WinPE.</p></div>';
  }
  if(BuilderCore.hasInlineWifiPassword(BuilderComponents.state('wifi',project.parts.wifi||{}))){
    feedback.append(byId('review-wifi-warning').content.cloneNode(true));
  }
  BuilderCodeView.render(byId('review-code'), out.code);
  byId('copy-script').onclick = async () => {
    try {
      await navigator.clipboard.writeText(out.code);
      say('WinPE script copied.');
    } catch {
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

function openWorkspaceComponent(type,trigger,draft={}){
  editorCardKey=trigger.closest('[data-component-key]')?.dataset.componentKey||null;
  pendingComponentDraft={type,state:draft};
  location.hash=link(type);
}
function show(scroll = true, initial = false) {
  FoundationHelp.close();
  if(byId('selection-remove-confirm').open)byId('selection-remove-confirm').close();
  const requested = current(), componentLink = /^(browse|start)\/([A-Za-z0-9]+)$/.exec(requested);
  const route = componentLink ? componentLink[1] : requested, previous = byId('inline-editor');
  const pending=pendingComponentDraft;pendingComponentDraft=null;
  if (previous?.open) previous.close();
  previous?.remove();
  if (byId('app-dialog').open) byId('app-dialog').close();
  const isEditor = D.types.includes(route) && foundationConfirmed && repositoryConfirmed;

  if (!isEditor) {
    page = ['landing','start','repository','home','browse','review'].includes(route) ? route : route === 'base' || D.types.includes(route) ? 'start' : route === 'validation' ? 'browse' : 'landing';
    if (['repository','home','review'].includes(page) && !foundationConfirmed) page = 'start';
    else if (['home','review'].includes(page) && !repositoryConfirmed) page = 'repository';
    if (page === 'home') category = 'home';
  } else if (initial) {
    page = !foundationConfirmed ? 'start' : !repositoryConfirmed ? 'repository' : 'home';
    category = 'home';
  }
  const starting = page === 'start', connecting = page === 'repository', reviewing = page === 'review', browsing = page === 'browse', landing = page === 'landing';
  if (browsing || (starting && componentLink)) Workspace.browseComponent(componentLink?.[2], starting);
  byId('choose-step').href = link('home');
  const step = starting ? 'start-step' : connecting ? 'repository-step' : reviewing ? 'review-step' : 'choose-step';
  for (const link of document.querySelectorAll('.project-steps a')) {
    if (link.id === step) link.setAttribute('aria-current', 'step');
    else link.removeAttribute('aria-current');
  }
  const deploying = !landing && !browsing;
  if(deploying)lastBuilderPage=page;
  const builderNav=document.querySelector('[data-workspace-nav="builder"]');
  const documentationNav=document.querySelector('.site-nav .documentation-toggle');
  const builderHref=link(lastBuilderPage || 'start');
  builderNav.href=builderHref;
  if(deploying)builderNav.setAttribute('aria-current','page');
  else builderNav.removeAttribute('aria-current');
  if(browsing)documentationNav?.setAttribute('aria-current','page');
  else documentationNav?.removeAttribute('aria-current');
  byId('workspace-explore').hidden=!deploying;
  document.title=(document.title.startsWith('Preview | ')?'Preview | ':'')+(browsing?'Component catalog':deploying?'Deployment Builder':'Catalog & Builder')+' · OSDStage';
  byId('browse-create-label').textContent=lastBuilderPage?'Return to Builder':'Open Builder';
  byId('browse-create').href=builderHref;
  document.body.classList.toggle('workspace-browse-page', browsing);
  document.body.classList.toggle('workspace-landing-page', landing);
  document.body.classList.toggle('workspace-deployment-page', deploying);
  byId('workspace-landing-eyebrow').hidden = !landing;
  byId('workspace-deployment-eyebrow').hidden = !deploying;
  byId('workspace-kicker').hidden = !browsing;
  byId('workspace-page-title').textContent = deploying ? 'Create a deployment' : browsing ? 'Component catalog' : 'Catalog & Builder';
  byId('workspace-landing').hidden = !landing;
  byId('workspace-navigation').hidden = !deploying;
  byId('workspace-steps').hidden = browsing;
  byId('workspace-columns').hidden = landing;
  byId('workspace-columns').classList.toggle('workspace-single',landing||browsing);
  byId('workspace-intro').hidden = deploying;
  if (landing) byId('workspace-intro').textContent='Explore available components or build your own deployment.';
  byId('foundation-view').hidden = !starting;
  byId('workspace-repository').hidden = !connecting;
  byId('choose-view').hidden = starting || connecting || reviewing || landing;
  byId('review-view').hidden = !reviewing;
  byId('project-aside').hidden = landing || browsing;
  for (const tab of document.querySelectorAll('[data-category]')) {
    if (tab.dataset.category === category) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  for (const panel of document.querySelectorAll('[data-category-panel]')) panel.hidden = panel.dataset.categoryPanel !== category;
  if(starting) mountBase(false);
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
    const titleId = 'component-title';
    const editor = document.createElement('dialog');
    editor.id = 'inline-editor';
    editor.className = 'builder-dialog';
    editor.setAttribute('aria-labelledby', titleId);
    editor.innerHTML = inlineEditors.component;
    byId('main').append(editor);
    mountComponent(route,pending?.type===route?pending.state:{});
    const cancel = () => { location.hash = link(page); };
    editor.oncancel = event => { event.preventDefault(); cancel(); };
    editor.querySelector('[data-cancel]').onclick = cancel;
    editor.querySelector('.dialog-close').onclick = cancel;
    editor.showModal();
    byId(titleId).focus();
  } else if (scroll) {
    // Announce the new page through its heading, without outlining the entire form.
    const fallback = landing || browsing ? byId('workspace-page-title') : starting ? byId('foundation-title') : connecting ? byId('workspace-repository-title') : reviewing ? byId('review-title') : byId('workspace-search');
    const replacement=editorCardKey&&page==='home'?[...document.querySelectorAll('#workspace-items .workspace-card')].find(el=>el.dataset.componentKey===editorCardKey)?.querySelector('[data-component]'):null;
    const target = replacement || (editorTrigger?.isConnected && editorTrigger !== document.body ? editorTrigger : fallback);
    editorTrigger = null;editorCardKey=null;
    target.focus({preventScroll:true});
    target.scrollIntoView({block:'nearest'});
  }
}

document.querySelector('.skip-link').addEventListener('click', event => {
  event.preventDefault();
  byId('main').focus();
});
const selectionToggle = byId('selection-toggle');
selectionToggle.hidden = false;
selectionToggle.addEventListener('click', () => {
  selectionToggle.setAttribute('aria-expanded', String(selectionToggle.getAttribute('aria-expanded') !== 'true'));
});
document.querySelectorAll('#repository-step,#choose-step,#review-step').forEach(el=>el.addEventListener('click',event=>{
  if(!foundationConfirmed&&page==='start'){event.preventDefault();say('Confirm the foundation settings first.');}
}));
const removalDialog=byId('selection-remove-confirm');
byId('selection-remove-close').onclick=()=>removalDialog.close();
byId('selection-remove-cancel').onclick=()=>removalDialog.close();
byId('selection-remove-accept').onclick=confirmSelectionRemoval;
removalDialog.onclose=restoreRemovalFocus;
window.addEventListener('hashchange', () => show());
Workspace.init();
appPicker = mountApps();
show(!!location.hash, true);
