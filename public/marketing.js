'use strict';

(() => {
  const menu = document.getElementById('menu-toggle');
  const navigation = document.getElementById('site-nav');
  function closeMenu({ focus = false } = {}) {
    navigation.classList.remove('is-open');
    menu.setAttribute('aria-expanded', 'false');
    if (focus) menu.focus();
  }
  menu.addEventListener('click', () => {
    const open = menu.getAttribute('aria-expanded') !== 'true';
    menu.setAttribute('aria-expanded', String(open));
    navigation.classList.toggle('is-open', open);
    if (open) navigation.querySelector('a').focus();
  });
  navigation.addEventListener('click', event => { if (event.target.closest('a')) closeMenu(); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') closeMenu({ focus: true }); });
  document.addEventListener('click', event => { if (!event.target.closest('.site-header')) closeMenu(); });

  const tabs = [...document.querySelectorAll('[data-product-tab]')];
  function selectProduct(name, { focus = false } = {}) {
    if (!tabs.some(tab => tab.dataset.productTab === name)) return;
    for (const tab of tabs) {
      const selected = tab.dataset.productTab === name;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      document.getElementById(tab.getAttribute('aria-controls')).hidden = !selected;
      if (selected && focus) tab.focus();
    }
  }
  for (const [index, tab] of tabs.entries()) {
    tab.addEventListener('click', () => selectProduct(tab.dataset.productTab));
    tab.addEventListener('keydown', event => {
      if (!['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (index + (['ArrowDown', 'ArrowRight'].includes(event.key) ? 1 : -1) + tabs.length) % tabs.length;
      selectProduct(tabs[next].dataset.productTab, { focus: true });
    });
  }

  // The public page works without an account. This only adjusts its account links.
  fetch('/api/auth/get-session', { credentials: 'same-origin', cache: 'no-store' })
    .then(response => response.ok ? response.json() : null)
    .then(result => {
      if (!result?.user?.id) return;
      for (const link of document.querySelectorAll('[data-account-login]')) { link.href = '/academy'; link.textContent = 'Your academy ↗'; }
      for (const link of document.querySelectorAll('[data-account-start]')) { link.href = '/academy'; link.innerHTML = 'Keep practicing <span aria-hidden="true">↗</span>'; }
    })
    .catch(() => { /* Product information and all links remain usable without this check. */ });
})();
