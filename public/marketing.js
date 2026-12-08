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
  // The exchange plays like a short call: the buyer "speaks" (typing dots),
  // then the line lands, and the coaching note follows the buyer's reply.
  // With reduced motion every step appears at once, with no waiting.
  const call = document.getElementById('tryit-call');
  const callState = call?.querySelector('[data-call-state]');
  const callTime = call?.querySelector('[data-call-time]');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let run = 0;
  let timers = [];
  function cancelRun() { run += 1; timers.forEach(clearTimeout); timers = []; }
  // Resolves true after the wait, or false if a reset started a new run meanwhile.
  function later(ms) {
    const id = run;
    if (reduceMotion.matches) return Promise.resolve(true);
    return new Promise(resolve => { timers.push(setTimeout(() => resolve(id === run), ms)); });
  }
  function setCall(state, label) {
    if (!call) return;
    call.dataset.state = state;
    callState.textContent = label;
  }
  function typing() {
    const node = element('p', 'line line-buyer line-typing');
    node.dataset.added = '';
    node.setAttribute('aria-hidden', 'true');
    node.append(element('span'), element('span'), element('span'));
    return node;
  }
  function showChoices() {
    choices.classList.toggle('is-entering', !reduceMotion.matches);
    choices.hidden = false;
  }
  if (thread && choices && after && reset) {
    if (call) {
      call.hidden = false;
      let seconds = 0;
      let clock = 0;
      const tick = () => { seconds += 1; callTime.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`; };
      // The clock only runs while the demo is on screen.
      new IntersectionObserver(([entry]) => {
        if (entry.isIntersecting && !clock) clock = setInterval(tick, 1000);
        if (!entry.isIntersecting && clock) { clearInterval(clock); clock = 0; }
      }).observe(call);
    }
    const opening = thread.querySelector('.line-buyer');
    if (opening && !reduceMotion.matches && 'IntersectionObserver' in window) {
      opening.hidden = true;
      choices.hidden = true;
      const dots = typing();
      thread.append(dots);
      setCall('speaking', 'Casey is speaking');
      const seen = new IntersectionObserver(async ([entry]) => {
        if (!entry.isIntersecting) return;
        seen.disconnect();
        if (!await later(1100)) return;
        dots.remove();
        opening.hidden = false;
        if (!await later(450)) return;
        setCall('listening', 'Your turn');
        showChoices();
      }, { threshold: 0.4 });
      seen.observe(thread);
    }
    choices.addEventListener('click', async event => {
      const reply = replies[event.target.closest('[data-reply]')?.dataset.reply];
      if (!reply) return;
      cancelRun();
      choices.hidden = true;
      after.hidden = false;
      reset.focus({ preventScroll: true });
      thread.append(line('you', 'You', reply.you));
      setCall('you', 'You’re speaking');
      if (!await later(700)) return;
      const dots = typing();
      thread.append(dots);
      setCall('speaking', 'Casey is speaking');
      if (!await later(1000)) return;
      dots.remove();
      thread.append(line('buyer', 'Casey', reply.buyer));
      setCall('review', 'Reviewing your reply');
      if (!await later(800)) return;
      thread.append(coaching(reply));
      setCall('done', 'Coaching ready');
    });
    reset.addEventListener('click', () => {
      cancelRun();
      for (const node of thread.querySelectorAll('[data-added]')) node.remove();
      thread.querySelector('.line-buyer').hidden = false;
      after.hidden = true;
      setCall('listening', 'Your turn');
      showChoices();
      choices.querySelector('.choice').focus({ preventScroll: true });
    });
  }

  // Depth: on a device with a mouse, the example call card tilts a few
  // degrees toward the pointer while it moves over the hero.
  const tiltCard = document.getElementById('tryit');
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
  if (tiltCard && finePointer.matches && !reduceMotion.matches) {
    const hero = tiltCard.closest('.hero') || tiltCard;
    let frame = 0;
    let pointer = null;
    const clamp = value => Math.max(-1, Math.min(1, value));
    hero.addEventListener('pointermove', event => {
      pointer = event;
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const box = tiltCard.getBoundingClientRect();
        const x = clamp((pointer.clientX - (box.left + box.width / 2)) / box.width);
        const y = clamp((pointer.clientY - (box.top + box.height / 2)) / box.height);
        tiltCard.classList.add('is-tilting');
        tiltCard.style.setProperty('--ry', `${(x * 5).toFixed(2)}deg`);
        tiltCard.style.setProperty('--rx', `${(-y * 4).toFixed(2)}deg`);
      });
    });
    hero.addEventListener('pointerleave', () => {
      if (frame) { cancelAnimationFrame(frame); frame = 0; }
      tiltCard.classList.remove('is-tilting');
      tiltCard.style.setProperty('--rx', '0deg');
      tiltCard.style.setProperty('--ry', '0deg');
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
