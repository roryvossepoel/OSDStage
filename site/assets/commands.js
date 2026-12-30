(() => {
  const search = document.getElementById('command-search');
  const clear = document.querySelector('.docs-search-clear');
  const picker = document.getElementById('command-category');
  const categories = [...document.querySelectorAll('button[data-category]')];
  const count = document.getElementById('command-count');
  const heading = document.getElementById('command-heading');
  const empty = document.getElementById('no-commands');
  const list = document.getElementById('command-list');
  const cards = [...list.querySelectorAll('.command')];
  const clean = value => value.toLowerCase().replace(/[^a-z0-9]/g, '');
  // Index only local documentation. Search input never enters the shared URL.
  const index = cards.map(card => ({
    card, name:clean(card.id), category:card.dataset.task,
    text:clean([card.querySelector('.command-label').textContent, card.dataset.task,
      ...[...card.querySelectorAll('[data-section="overview"] > p:not(.syntax-note), .command-example > p')]
        .map(node => node.textContent)].join(' ')),
    params:[...card.querySelectorAll('.command-parameter')].map(node => ({node,name:clean(node.dataset.parameter)}))
  }));
  const knownParameters = new Set(index.flatMap(entry => entry.params.map(p => p.name)));
  let category = 'all';

  function activate(card, tab) {
    for (const button of card.querySelectorAll('[role=tab]')) {
      const active = button === tab;
      button.setAttribute('aria-selected', String(active));
      button.tabIndex = active ? 0 : -1;
      const panel = document.getElementById(button.getAttribute('aria-controls'));
      panel.hidden = !active;
    }
  }

  function show(card, fromLink = false) {
    if (card?.hidden) reset();
    for (const item of cards) item.open = item === card;
    if (!card) return;
    const param = card.querySelector('.command-parameter.match');
    const key = param ? 'parameters' : 'overview';
    activate(card, document.getElementById(card.id + '-tab-' + key));
    if (fromLink) card.querySelector('summary').focus({preventScroll:true});
    const {top, bottom} = card.getBoundingClientRect();
    if (fromLink || top < 0 || (bottom > innerHeight && top > innerHeight * 0.22)) {
      card.scrollIntoView({block:'start', behavior:'instant'});
    }
  }

  function followHash() {
    const name = location.hash.slice(1).toLowerCase();
    const card = cards.find(node => node.id.toLowerCase() === name);
    if (card || !name) show(card, true);
  }

  function filter() {
    const terms = search.value.trim().split(/\s+/).map(raw => ({
      value:clean(raw), parameter:raw.startsWith('-')
    })).filter(term => term.value);
    const exact = terms.length === 1 && index.some(entry => entry.name === terms[0].value);
    const totals = new Map(categories.map(button => [button.dataset.category, 0]));
    let visible = 0;
    for (const {card, name, category:task, text, params} of index) {
      const parameterMatch = (p, term) => term.parameter && knownParameters.has(term.value)
        ? p.name === term.value : p.name.includes(term.value);
      const matches = exact ? name === terms[0].value : terms.every(term =>
        (!term.parameter && text.includes(term.value)) || params.some(p => parameterMatch(p,term)));
      if (matches) {
        totals.set(task, totals.get(task) + 1);
        totals.set('all', totals.get('all') + 1);
      }
      card.hidden = !matches || (category !== 'all' && task !== category);
      if (!card.hidden) visible++;
      // Keep parameter matches easy to spot, even on commands with many options.
      for (const param of params) {
        const match = !card.hidden && terms.some(term => parameterMatch(param, term) &&
          (term.parameter || param.name === term.value || (term.value.length >= 3 && !name.includes(term.value))));
        param.node.classList.toggle('match', match);
      }
      if (card.open && card.querySelector('.command-parameter.match')) {
        activate(card, document.getElementById(card.id + '-tab-parameters'));
      }
      if (card.open && card.hidden) {
        card.open = false;
        history.replaceState(null, '', location.pathname + location.search);
      }
    }
    categories.forEach((button, i) => {
      const key = button.dataset.category;
      const n = totals.get(key);
      const label = button.querySelector('span').textContent;
      button.querySelector('.command-total').textContent = n;
      button.setAttribute('aria-pressed', String(category === key));
      picker.options[i].textContent = label + ' (' + n + ')';
    });
    picker.value = category;
    heading.textContent = category === 'all' ? 'Browse commands' : category;
    count.textContent = visible + (visible === 1 ? ' command' : ' commands');
    empty.hidden = visible !== 0;
    clear.hidden = !search.value;
  }

  function reset() {
    category = 'all';
    search.value = '';
    filter();
  }
  search.addEventListener('input', filter);
  clear.addEventListener('click', () => { search.value = ''; filter(); search.focus(); });
  document.getElementById('command-reset').addEventListener('click', () => { reset(); search.focus(); });
  picker.addEventListener('change', () => { category = picker.value; filter(); });
  categories.forEach(button => button.addEventListener('click', () => {
    category = button.dataset.category;
    filter();
    if (heading.getBoundingClientRect().top < 0) heading.scrollIntoView({block:'start'});
  }));

  for (const card of cards) {
    const summary = card.querySelector('summary');
    summary.addEventListener('click', event => {
      event.preventDefault();
      const selected = card.open ? null : card;
      history.pushState(null, '', selected ? '#' + selected.id : location.pathname + location.search);
      show(selected);
    });
    const tabs = [...card.querySelectorAll('[role=tab]')];
    tabs.forEach((tab, i) => {
      const panel = document.getElementById(tab.getAttribute('aria-controls'));
      panel.setAttribute('role','tabpanel');
      panel.setAttribute('aria-labelledby',tab.id);
      panel.tabIndex = 0;
      tab.addEventListener('click', () => activate(card, tab));
      tab.addEventListener('keydown', event => {
        let n;
        if (event.key === 'Home') n = 0;
        else if (event.key === 'End') n = tabs.length - 1;
        else if (event.key === 'ArrowRight') n = (i + 1) % tabs.length;
        else if (event.key === 'ArrowLeft') n = (i + tabs.length - 1) % tabs.length;
        else return;
        event.preventDefault();
        tabs[n].focus();
        activate(card, tabs[n]);
      });
    });
    activate(card, tabs[0]);
    card.querySelector('.command-tabs').hidden = false;
    const copy = card.querySelector('.command-copy-link');
    copy.hidden = false;
    copy.addEventListener('click', async () => {
      const url = new URL(location.pathname, location.origin);
      url.hash = card.id;
      const label = copy.querySelector('span');
      try {
        await navigator.clipboard.writeText(url.href);
        label.textContent = 'Copied';
      } catch {
        window.prompt('Copy this link', url.href);
      }
      setTimeout(() => { label.textContent = 'Copy link'; }, 2200);
    });
  }

  list.querySelectorAll('.copy-code').forEach(button => { button.hidden = false; });
  document.querySelector('.docs-search').hidden = false;
  document.querySelector('.docs-sidebar').hidden = false;
  count.hidden = false;
  window.addEventListener('hashchange', followHash);
  filter();
  followHash();
})();
