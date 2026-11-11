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

  // Scripted buyer exchange in the hero. Nothing here calls a provider: the
  // three outcomes are fixed text, and the page labels them as an example.
  const replies = {
    pitch: {
      you: 'We’re cheaper and we get better results. Can I send you a proposal?',
      buyer: 'Everyone says that. I’m happy with who I’ve got.',
      quote: 'We’re cheaper and we get better results.',
      status: 'needs_practice', label: 'Needs practice',
      note: 'You pitched before you knew anything about their setup. “Cheaper” and “better” gave Casey a claim to dismiss, not a question to answer.'
    },
    ask: {
      you: 'That makes sense. What happens when a lead calls after hours?',
      buyer: 'Honestly? It goes to voicemail. We call back when we can.',
      quote: 'What happens when a lead calls after hours?',
      status: 'demonstrated', label: 'Demonstrated',
      note: 'You accepted the pushback, then asked about one specific moment in their process. Casey described a real gap.'
    },
    fold: {
      you: 'No problem, sorry to bother you. Have a good day.',
      buyer: 'Yep. Bye.',
      quote: 'No problem, sorry to bother you.',
      status: 'needs_practice', label: 'Needs practice',
      note: 'You treated the first “no” as the end of the call. One question would have told you whether Casey meant it.'
    }
  };
  const thread = document.getElementById('tryit-thread');
  const choices = document.getElementById('tryit-choices');
  const after = document.getElementById('tryit-after');
  const reset = document.getElementById('tryit-reset');
  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }
  function line(kind, who, text) {
    const node = element('p', `line line-${kind}`);
    node.dataset.added = '';
    node.append(element('span', 'who', who), text);
    return node;
  }
  function coaching(reply) {
    const card = element('div', 'coach');
    card.dataset.added = '';
    card.dataset.status = reply.status;
    const head = element('div', 'coach-head');
    head.append(element('span', '', 'Coaching note'), element('span', 'status', reply.label));
    const quote = element('blockquote');
    quote.append('You said: ', element('mark', '', `“${reply.quote}”`));
    card.append(head, quote, element('p', '', reply.note));
    return card;
  }
  if (thread && choices && after && reset) {
    choices.addEventListener('click', event => {
      const reply = replies[event.target.closest('[data-reply]')?.dataset.reply];
      if (!reply) return;
      choices.hidden = true;
      thread.append(line('you', 'You', reply.you), line('buyer', 'Casey', reply.buyer), coaching(reply));
      after.hidden = false;
      reset.focus({ preventScroll: true });
    });
    reset.addEventListener('click', () => {
      for (const node of thread.querySelectorAll('[data-added]')) node.remove();
      after.hidden = true;
      choices.hidden = false;
      choices.querySelector('.choice').focus({ preventScroll: true });
    });
  }

  // Sample review: a coaching note points at its line in the transcript.
  const turnLinks = [...document.querySelectorAll('[data-turn]')];
  for (const link of turnLinks) {
    link.addEventListener('click', () => {
      for (const other of turnLinks) {
        const selected = other === link;
        other.setAttribute('aria-pressed', String(selected));
        document.getElementById(other.dataset.turn)?.classList.toggle('is-cited', selected);
      }
      document.getElementById(link.dataset.turn)?.scrollIntoView({ block: 'nearest' });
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
