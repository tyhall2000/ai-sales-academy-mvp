/* Objection chat: practise an objection with an AI customer, or ask the AI coach
   how to answer it, right on the Objection map page. All text from the learner
   and the AI is shown as plain text (escaped), never as HTML. */
(function installObjectionChat() {
  'use strict';
  const core = window.AcademyCore;
  const section = document.getElementById('objection-chat');
  const root = document.getElementById('oc-practice-panel');
  if (!core || !section || !root) return;
  const h = core.escapeHTML;
  const EXAMPLES = {
    sales: ['It’s too expensive.', 'Just send me some information.', 'We already work with someone.', 'Now isn’t a good time.'],
    retail: ['I’ll think about it.', 'It’s cheaper online.', 'This coupon should still work.', 'I don’t want another store card.'],
  };
  const model = { mode: null, market: null, objection: '', offer: '', customer: '', messages: [], session: null, coaching: null, busy: false, error: '', savedId: null, feedback: null };
  const marketDefault = () => core.getState().academy?.learning?.onboarding?.market || window.AcademyLearning?.getSnapshot?.()?.learning?.onboarding?.market || 'b2b';
  const market = () => model.market || marketDefault();
  const retail = () => market() === 'retail';
  const learnerReplies = () => model.messages.filter((m) => m.role === 'learner').length;

  function aiReady() {
    if (core.getState().settings?.keyConfigured) return true;
    core.openSettings();
    return false;
  }
  function message(role, text, label) { model.messages.push({ role, text, label }); }

  function coachingHTML(c) {
    const list = (items) => `<ul>${items.map((item) => `<li>${h(item)}</li>`).join('')}</ul>`;
    return `<div class="oc-coaching">
      <p class="oc-label">What’s behind it</p><p>${h(c.underlyingConcern)}</p>
      <p class="oc-label">What they want</p><p>${h(c.valueSought)}</p>
      <p class="oc-label">The friction point</p><p>${h(c.frictionPoint)}</p>
      <p class="oc-label">Ask first</p>${list(c.clarifyingQuestions)}
      <p class="oc-label">Ways to respond</p>${c.responses.map((r, i) => `<div class="oc-approach"><strong>${i + 1}. ${h(r.label)}</strong><p>${h(r.text)}</p>${r.why ? `<p class="oc-why">${h(r.why)}</p>` : ''}</div>`).join('')}
      <p class="oc-label">Avoid</p>${list(c.avoid)}
      <p class="oc-label">Practise it</p><p>${h(c.practiceTip)}</p>
      <p class="oc-note">AI draft for you to judge. Check it against your real offer and policies.</p>
    </div>`;
  }

  function bubbles() {
    if (!model.messages.length) return '<p class="oc-empty">Type an objection above or pick an example, then choose <strong>Role-play it</strong> to answer an AI customer, or <strong>Coach me</strong> to see what’s behind it and how to respond.</p>';
    return model.messages.map((m) => {
      if (m.role === 'coach') return `<div class="oc-msg oc-coach"><span class="oc-who">AI coach</span>${coachingHTML(m.coaching)}</div>`;
      const who = m.role === 'learner' ? 'You' : (m.label || (retail() ? 'AI customer' : 'AI buyer'));
      return `<div class="oc-msg ${m.role === 'learner' ? 'oc-me' : 'oc-them'}"><span class="oc-who">${h(who)}</span><p>${h(m.text)}</p></div>`;
    }).join('');
  }

  function feedbackHTML() {
    const f = model.feedback;
    if (!f) return '';
    const names = { opening: retail() ? 'Greeting & rapport' : 'Opening', discovery: retail() ? 'Understanding the need' : 'Discovery', objections: retail() ? 'Pushback & upset customers' : 'Objection handling', next_step: retail() ? 'Recommendation & close' : 'Next step' };
    const status = { demonstrated: 'Demonstrated', developing: 'Developing', needs_practice: 'Needs practice', not_observed: 'Not observed' };
    return `<div class="oc-feedback"><p class="oc-label">Feedback</p><p>${h(f.summary || '')}</p><ul class="oc-skills">${(f.skills || []).map((s) => `<li><span>${h(names[s.skillId] || s.skillId)}</span><span class="oc-status">${h(status[s.status] || s.status)}</span></li>`).join('')}</ul>${f.nextAction ? `<p><strong>Next:</strong> ${h(f.nextAction)}</p>` : ''}<button type="button" class="button button-secondary" data-oc="review">Open the full review</button></div>`;
  }

  function render() {
    const examples = EXAMPLES[retail() ? 'retail' : 'sales'];
    const inRoleplay = model.mode === 'roleplay' && model.session && !model.feedback;
    const canSave = model.coaching && window.AcademyLearning?.getAccess?.().canAuthor !== false;
    root.innerHTML = `<div class="oc-head"><div><p class="oc-sub">Practise answering an objection with an AI ${retail() ? 'customer' : 'buyer'}, in text here or out loud on a call, then get feedback. Or get a quick breakdown of what’s behind it. Uses the site’s AI and counts toward today’s AI limit.</p></div>${model.messages.length ? '<button type="button" class="button button-secondary" data-oc="reset">Start over</button>' : ''}</div>
      ${model.mode && model.messages.length ? '' : `<div class="oc-setup">
        <div class="field"><label for="oc-objection">What’s the objection?</label><textarea id="oc-objection" rows="2" maxlength="1000" placeholder="Type it the way the ${retail() ? 'customer' : 'buyer'} says it">${h(model.objection)}</textarea></div>
        <div class="oc-chips" role="group" aria-label="Example objections">${examples.map((e) => `<button type="button" class="oc-chip" data-oc="example" data-text="${h(e)}">${h(e)}</button>`).join('')}</div>
        <details class="oc-context"><summary>Add context (optional)</summary>
          <div class="field"><label for="oc-market">Practice type</label><select id="oc-market"><option value="b2b"${market() === 'b2b' ? ' selected' : ''}>Sales: business to business</option><option value="b2c"${market() === 'b2c' ? ' selected' : ''}>Sales: business to consumer</option><option value="retail"${market() === 'retail' ? ' selected' : ''}>Retail and customer service</option></select></div>
          <div class="field"><label for="oc-offer">${retail() ? 'Products, promotions or policies involved' : 'What you’re offering'}</label><textarea id="oc-offer" rows="2" maxlength="600">${h(model.offer)}</textarea></div>
          <div class="field"><label for="oc-customer">${retail() ? 'The customer' : 'The buyer'}</label><input id="oc-customer" maxlength="400" value="${h(model.customer)}"></div>
        </details>
        <div class="oc-actions"><button type="button" class="button button-primary" data-oc="roleplay"${model.busy ? ' disabled' : ''}>Role-play in text</button><button type="button" class="button button-secondary" data-oc="voice"${model.busy ? ' disabled' : ''}>Role-play on a call</button><button type="button" class="button button-secondary" data-oc="coach"${model.busy ? ' disabled' : ''}>Quick breakdown</button></div>
      </div>`}
      <div class="oc-log" role="log" aria-live="polite" aria-label="Objection practice chat">${bubbles()}${model.busy ? `<p class="oc-typing">${model.mode === 'coach' ? 'The coach is thinking…' : `The ${retail() ? 'customer' : 'buyer'} is replying…`}</p>` : ''}${feedbackHTML()}</div>
      ${model.error ? `<p class="inline-error" role="alert">${h(model.error)}${/AI key|connect/i.test(model.error) ? ' <button type="button" class="text-button" data-oc="connect">Connect AI</button>' : ''}</p>` : ''}
      ${inRoleplay ? `<form class="oc-composer" data-oc-form="reply"><label class="sr-only" for="oc-reply">Your reply</label><textarea id="oc-reply" rows="2" maxlength="2000" placeholder="Type your reply. Enter sends; Shift+Enter adds a line."${model.busy ? ' disabled' : ''}></textarea><div class="oc-composer-actions"><button type="submit" class="button button-primary"${model.busy ? ' disabled' : ''}>Send</button><button type="button" class="button button-secondary" data-oc="feedback"${model.busy || learnerReplies() < 2 ? ' disabled' : ''} title="${learnerReplies() < 2 ? 'Reply at least twice first' : 'Get feedback on this conversation'}">Get feedback</button></div></form>` : ''}
      ${model.coaching && !inRoleplay ? `<div class="oc-after">${canSave ? `<button type="button" class="button button-secondary" data-oc="save"${model.savedId ? ' disabled' : ''}>${model.savedId ? 'Saved to your Objection map' : 'Save to Objection map'}</button>` : ''}<button type="button" class="button button-primary" data-oc="roleplay-now"${model.busy ? ' disabled' : ''}>Role-play in text</button><button type="button" class="button button-secondary" data-oc="voice"${model.busy ? ' disabled' : ''}>Role-play on a call</button></div>` : ''}`;
    const log = root.querySelector('.oc-log');
    if (log) log.scrollTop = log.scrollHeight;
  }

  function readSetup() {
    model.objection = (document.getElementById('oc-objection')?.value ?? model.objection).trim();
    model.offer = (document.getElementById('oc-offer')?.value ?? model.offer).trim();
    model.customer = (document.getElementById('oc-customer')?.value ?? model.customer).trim();
    const chosen = document.getElementById('oc-market')?.value;
    if (chosen) model.market = chosen;
  }
  async function run(task) {
    model.busy = true; model.error = ''; render();
    try { await task(); } catch (error) { model.error = error?.message || 'Something went wrong. Try again.'; }
    finally { model.busy = false; render(); document.getElementById('oc-reply')?.focus(); }
  }

  function sessionBody() {
    return {
      mode: 'live', exercise: 'objection', objectionText: model.objection, market: market(), callType: retail() ? 'service' : 'discovery',
      context: { offer: model.offer || (retail() ? 'The products, promotions and store policies in this conversation' : 'The product or service in this conversation'), buyer: model.customer || (retail() ? 'A realistic customer' : 'A realistic buyer'), objective: 'Respond to the objection honestly and agree on a fair next step' },
      adaptiveDifficulty: false, requestId: core.requestId(),
    };
  }
  // A spoken practice opens the existing call studio (continuous voice, mic and speaker checks).
  async function startVoice() {
    if (!model.objection) { model.error = 'Type an objection or pick an example first.'; render(); return; }
    if (!aiReady()) return;
    await run(async () => {
      const result = await core.api('/api/sessions', { method: 'POST', body: sessionBody() });
      await window.AcademyFeatures.launchSessionResponse(result, { voice: true });
    });
  }
  async function startRoleplay() {
    if (!model.objection) { model.error = 'Type an objection or pick an example first.'; render(); return; }
    if (!aiReady()) return;
    model.mode = 'roleplay'; model.feedback = null; model.session = null;
    model.messages = model.messages.filter((m) => m.role === 'coach');
    await run(async () => {
      const result = await core.api('/api/sessions', { method: 'POST', body: sessionBody() });
      model.session = result.session;
      message('them', result.session.transcript?.[0]?.text || model.objection);
    });
  }
  async function sendReply(text) {
    if (!model.session || !text) return;
    message('learner', text);
    await run(async () => {
      const result = await core.api(`/api/sessions/${encodeURIComponent(model.session.id)}/message`, { method: 'POST', body: { text, requestId: core.requestId() } });
      model.session = result.session;
      const last = [...(result.session.transcript || [])].reverse().find((turn) => turn.role === 'buyer');
      if (last) message('them', last.text);
    });
  }
  async function getFeedback() {
    await run(async () => {
      const result = await core.api(`/api/sessions/${encodeURIComponent(model.session.id)}/assess`, { method: 'POST', body: { requestId: core.requestId() } });
      model.session = result.session;
      model.feedback = result.session.assessment;
    });
  }
  async function coach() {
    if (!model.objection) { model.error = 'Type an objection or pick an example first.'; render(); return; }
    if (!aiReady()) return;
    model.mode = 'coach'; model.savedId = null;
    model.messages = [{ role: 'learner', text: model.objection }];
    await run(async () => {
      const result = await core.api('/api/academy/objection-coach', { method: 'POST', body: { objection: model.objection, market: market(), ...(model.offer ? { offer: model.offer } : {}), ...(model.customer ? { customer: model.customer } : {}) } });
      model.coaching = result.result;
      model.messages.push({ role: 'coach', coaching: result.result });
    });
  }
  async function save() {
    if (!model.coaching) return;
    await run(async () => {
      const title = model.objection.replace(/[.!?]+$/, '').slice(0, 80) || 'Objection';
      const result = await core.api('/api/academy/objections', { method: 'POST', body: { title, statement: model.objection, category: 'From the AI coach', responses: model.coaching.responses.map((r) => ({ label: r.label.slice(0, 80), text: r.text.slice(0, 1500) })) } });
      model.savedId = result.result?.id || true;
      await window.AcademyLearning?.load?.();
    });
  }

  root.addEventListener('click', (event) => {
    const button = event.target.closest('[data-oc]');
    if (!button || model.busy) return;
    const action = button.dataset.oc;
    if (action === 'example') { readSetup(); model.objection = button.dataset.text; render(); document.getElementById('oc-objection')?.focus(); return; }
    if (action === 'roleplay') { readSetup(); startRoleplay(); return; }
    if (action === 'roleplay-now') { startRoleplay(); return; }
    if (action === 'voice') { readSetup(); startVoice(); return; }
    if (action === 'coach') { readSetup(); coach(); return; }
    if (action === 'feedback') { getFeedback(); return; }
    if (action === 'save') { save(); return; }
    if (action === 'connect') { core.openSettings(); return; }
    if (action === 'review' && model.session) { core.openSession(model.session.id); return; }
    if (action === 'reset') { Object.assign(model, { mode: null, messages: [], session: null, coaching: null, feedback: null, error: '', savedId: null }); render(); }
  });
  root.addEventListener('change', (event) => { if (event.target.id === 'oc-market') { readSetup(); render(); } });
  root.addEventListener('submit', (event) => {
    if (!event.target.matches('[data-oc-form="reply"]')) return;
    event.preventDefault();
    const box = document.getElementById('oc-reply'); const text = box?.value.trim();
    if (text && !model.busy) sendReply(text);
  });
  root.addEventListener('keydown', (event) => {
    if (event.target.id === 'oc-reply' && event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); event.target.form?.requestSubmit(); }
  });

  // Show the chat only on the Objection map page.
  const sync = () => { const show = document.body.dataset.destination === '/practice/objections/coach'; section.hidden = !show; if (show && !root.innerHTML) render(); };
  new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ['data-destination'] });
  sync();
  window.AcademyObjectionChat = Object.freeze({ render, roleplay: (text, chosenMarket) => { Object.assign(model, { objection: String(text || '').slice(0, 1000), market: chosenMarket || model.market, messages: [], coaching: null, feedback: null, session: null, error: '' }); render(); startRoleplay(); } });
})();
