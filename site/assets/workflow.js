(() => {
  const layout = document.querySelector('.flow-layout');
  const mode = document.querySelector('.flow-mode');
  const nav = layout.querySelector('.flow-nav');
  const picker = layout.querySelector('#flow-picker');
  const actions = layout.querySelector('.flow-actions');
  layout.querySelectorAll('.copy-code').forEach(button => { button.hidden = false; });
  const previous = actions.querySelector('[data-flow-prev]');
  const next = actions.querySelector('[data-flow-next]');
  const links = [...nav.querySelectorAll('a')];
  const steps = links.map(link => document.getElementById(link.hash.slice(1)));
  const narrow = matchMedia('(max-width: 850px)');
  const locationIndex = () => Math.max(0, links.findIndex(link => link.hash === location.hash));
  let current = locationIndex();
  let all = false;

  function openMenu(open) {
    picker.hidden = !narrow.matches;
    picker.setAttribute('aria-expanded', String(open));
    nav.hidden = narrow.matches && !open;
  }

  function mark(index) {
    current = index;
    links.forEach((link, i) => {
      if (i === current) link.setAttribute('aria-current', 'step');
      else link.removeAttribute('aria-current');
    });
    picker.querySelector('span').textContent = 'Jump to step · ' + (current + 1) + ' of ' + steps.length;
  }

  function display(index, focus = false) {
    mark(index);
    openMenu(false);
    steps.forEach((step, i) => { step.hidden = !all && i !== current; });
    actions.hidden = all;
    previous.disabled = !current;
    const restart = current === steps.length - 1;
    next.querySelector('span').textContent = restart ? 'Back to start' : 'Next step';
    next.setAttribute('aria-label', restart ? 'Back to start' : 'Next step · ' + steps[current+1].querySelector('h2').textContent);
    if (!focus) return;
    const step = steps[current];
    step.querySelector('h2').focus({preventScroll:true});
    const top = step.getBoundingClientRect().top;
    if (all || top < 0 || top > window.innerHeight * .55) {
      (all ? step : layout).scrollIntoView({block:'start', behavior:'instant'});
    }
  }

  function visit(index) {
    const hash = links[index].hash;
    if (location.hash !== hash) history.pushState(null, '', hash);
    display(index, true);
  }

  picker.addEventListener('click', () => openMenu(nav.hidden));
  narrow.addEventListener('change', () => openMenu(false));
  layout.addEventListener('keydown', event => {
    if (event.key === 'Escape' && narrow.matches && !nav.hidden) {
      openMenu(false);
      picker.focus();
    }
  });
  links.forEach((link, index) => link.addEventListener('click', event => {
    if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    visit(index);
  }));
  previous.addEventListener('click', () => visit(current - 1));
  next.addEventListener('click', () => visit((current + 1) % steps.length));
  window.addEventListener('hashchange', () => display(locationIndex(), true));

  const modes = mode.querySelectorAll('[data-flow-mode]');
  modes.forEach(button => button.addEventListener('click', () => {
    if (button.getAttribute('aria-pressed') === 'true') return;
    all = button.dataset.flowMode === 'all';
    if (!all && current !== locationIndex()) history.replaceState(null, '', links[current].hash);
    modes.forEach(item => item.setAttribute('aria-pressed', String(item === button)));
    display(current, true);
  }));

  // Keep the outline aligned with the article in view while reading the full guide.
  let pending = false;
  window.addEventListener('scroll', () => {
    if (pending || !all) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      if (!all) return;
      const i = steps.findLastIndex(step => step.getBoundingClientRect().top <= window.innerHeight * .35);
      if (i >= 0 && current !== i) mark(i);
    });
  }, {passive:true});

  display(current);
  mode.hidden = false;
})();
