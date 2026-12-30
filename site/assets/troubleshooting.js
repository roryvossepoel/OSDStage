(() => {
  const panel = document.querySelector('.symptom-panel');
  const input = document.getElementById('symptom-search');
  const clear = document.querySelector('.docs-search-clear');
  const phases = [...document.querySelectorAll('[data-phase-filter]')];
  const count = document.getElementById('symptom-count');
  const empty = document.getElementById('no-symptoms');
  const cards = [...panel.querySelectorAll('details.issue')];
  const normalize = value => value.toLowerCase().replace(/sha-256/g, 'sha256')
    .replace(/[^a-z0-9]+/g, ' ').trim();

  // Search the diagnostics even while collapsed. Queries never enter a URL or storage.
  const searchIndex = cards.map(card => ({
    text: normalize(card.textContent + ' ' + card.dataset.errors),
    errors: card.dataset.errors.split('|').filter(Boolean).map(normalize)
  }));
  let phase = 'all';
  function filter() {
    const query = normalize(input.value);
    const terms = query.split(' ');
    // A pasted error may include a package ID, a path or a PowerShell prefix.
    const matches = searchIndex.map(entry => terms.every(term => entry.text.includes(term)) ||
      entry.errors.some(error => query.includes(error)));
    let visible = 0;
    cards.forEach((card, i) => {
      card.hidden = !matches[i] || (phase !== 'all' && phase !== card.dataset.phase);
      if (!card.hidden) visible++;
      if (card.open && card.hidden) {
        card.open = false;
        if (location.hash === '#' + card.id) history.replaceState(null, '', location.pathname + location.search);
      }
    });
    phases.forEach(button => {
      const group = button.dataset.phaseFilter;
      const n = cards.filter((card, i) => matches[i] && (group === 'all' || group === card.dataset.phase)).length;
      button.querySelector('.phase-count').textContent = n;
      button.setAttribute('aria-pressed', String(group === phase));
    });
    clear.hidden = !input.value;
    empty.hidden = visible !== 0;
    count.textContent = visible + (visible === 1 ? ' symptom' : ' symptoms');
  }

  function reset() {
    phase = 'all';
    input.value = '';
    filter();
  }
  input.addEventListener('input', filter);
  clear.addEventListener('click', () => { input.value = ''; filter(); input.focus(); });
  document.getElementById('reset-search').addEventListener('click', () => { reset(); input.focus(); });
  phases.forEach(button => button.addEventListener('click', () => {
    phase = button.dataset.phaseFilter;
    filter();
    if (panel.getBoundingClientRect().top < 0) panel.scrollIntoView({block:'start'});
  }));

  function show(selected, fromLink) {
    if (selected?.hidden) reset();
    cards.forEach(card => { card.open = card === selected; });
    if (!selected) return;
    const heading = selected.querySelector('summary');
    if (fromLink) heading.focus({preventScroll:true});
    const {top, bottom} = selected.getBoundingClientRect();
    if (fromLink || top < 0 || (bottom > innerHeight && top > innerHeight * 0.22)) {
      selected.scrollIntoView({block:'start', behavior:'instant'});
    }
  }

  function openLink() {
    const card = cards.find(node => '#' + node.id === location.hash);
    if (card || !location.hash) show(card, true);
  }
  window.addEventListener('hashchange', openLink);
  cards.forEach(card => {
    // Native summaries also support keyboard activation and work without JavaScript.
    card.querySelector('summary').addEventListener('click', event => {
      event.preventDefault();
      const selected = card.open ? null : card;
      history.pushState(null, '', selected ? '#' + selected.id : location.pathname + location.search);
      show(selected, false);
    });
    const copy = card.querySelector('.issue-copy');
    copy.hidden = false;
    copy.addEventListener('click', async () => {
      const label = copy.querySelector('span');
      const url = new URL(location.pathname, location.origin);
      url.hash = card.id;
      try {
        await navigator.clipboard.writeText(url.href);
        label.textContent = 'Copied';
      } catch {
        window.prompt('Copy this link', url.href);
      }
      setTimeout(() => { label.textContent = 'Copy link'; }, 2200);
    });
  });
  document.querySelector('.docs-search').hidden = false;
  document.querySelector('.phase-options').hidden = false;
  count.hidden = false;
  panel.querySelectorAll('.copy-code').forEach(button => { button.hidden = false; });
  filter();
  openLink();
})();
