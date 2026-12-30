(() => {
  if (document.body.classList.contains('component-index')) {
    location.replace('../builder/#/browse');
    return;
  }
  const choice = document.querySelector('.guide-choice');
  if (choice) {
    const open = document.querySelector('.guide-catalog .primary');
    const key = new URLSearchParams(location.search).get('component');
    // Only use values from this guide's own list, including on shared links.
    if ([...choice.options].some(option => option.value === key)) choice.value = key;
    function selectComponent() {
      open.href = '../builder/#/start/' + choice.value;
    }
    choice.addEventListener('change', () => {
      selectComponent();
      const url = new URL(location.href);
      url.searchParams.set('component', choice.value);
      history.replaceState(null, '', url);
    });
    selectComponent();
  }

  document.querySelectorAll('.component-article .copy-code').forEach(button => { button.hidden = false; });
  const toc = document.querySelector('.component-toc');
  if (!toc) return;
  const narrow = matchMedia('(max-width:62rem)');
  const label = toc.querySelector('h2');
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.textContent = label.textContent;
  toggle.setAttribute('aria-expanded', 'false');
  label.after(toggle);
  function collapse() {
    toggle.setAttribute('aria-expanded', 'false');
    toc.classList.toggle('collapsed', narrow.matches);
  }
  toggle.addEventListener('click', () => {
    const collapsed = toc.classList.toggle('collapsed');
    toggle.setAttribute('aria-expanded', String(!collapsed));
  });
  toc.addEventListener('click', event => {
    if (event.target.closest('a')) collapse();
  });
  narrow.addEventListener('change', collapse);
  collapse();
})();
