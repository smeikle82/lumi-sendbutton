// Native Extras fallback + optional inline composer button. Regular Send is not intercepted.
export function setup(ctx) {
  const label = 'Send Without Generation';
  const iconSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 2 7 17M22 2 15 22 11 13 2 9Z"/><path d="M2 17v5m4-5v5"/></svg>';
  let inlineRoot = null;
  let inlineButton = null;
  let inlineTarget = null;
  let inlineTimer = null;
  let removeStyle = null;
  let disposed = false;
  const inlineClass = 'lumi-sendbutton-inline';
  let pending = null;
  let revision = 0;
  let lastState = ctx.composer.getState();
  const generating = new Map();
  const action = ctx.ui.registerInputBarAction({
    id: 'send_without_generation', label,
    iconSvg,
    enabled: true,
  });
  // Match the host's actual InputArea and send shell, never arbitrary page buttons.
  // The current host exposes a right-side input tools mount next to the send shell.
  // The class-name fallback supports older InputArea builds. Ambiguous or missing
  // anchors intentionally leave the native Extras action as the only entry point.
  function locateTarget(state) {
    if (!state.mounted || !state.chatId || typeof document.querySelectorAll !== 'function') return null;
    const candidates = [];
    for (const composer of document.querySelectorAll('[data-component="InputArea"]')) {
      if (!composer.getClientRects().length || composer.closest('[hidden], [aria-hidden="true"]')) continue;
      const slots = [...composer.querySelectorAll('[data-spindle-mount="chat_input_tools_right"]')];
      const scoped = slots.filter(slot => slot.getAttribute('data-spindle-scope') === `chat:${state.chatId}:input-tools-right`);
      if (slots.length && !scoped.length) continue;
      const rows = scoped.length ? [...new Set(scoped.map(slot => slot.parentElement))] : [...composer.querySelectorAll('[class*="inputRow"]')];
      for (const row of rows) {
        if (!row?.querySelector('textarea')) continue;
        const children = [...row.children];
        const shells = children.filter(el => [...el.classList].some(c => c.includes('sendBtnShell')) && el.querySelector('button'));
        const directButtons = children.filter(el => el.tagName === 'BUTTON' && [...el.classList].some(c => c.includes('sendBtn')) && !el.classList.contains(inlineClass));
        const matches = shells.length ? shells : directButtons;
        if (matches.length === 1 && matches[0].getClientRects().length) candidates.push(matches[0]);
      }
    }
    return candidates.length === 1 ? candidates[0] : null;
  }
  function removeInline() {
    const root = inlineRoot;
    const button = inlineButton;
    inlineRoot = inlineButton = inlineTarget = null;
    if (button) button.removeEventListener('click', inlineClick);
    if (root) {
      try { ctx.dom.uninject(root); } catch (_) { root.remove(); }
      if (root.isConnected) root.remove();
    }
  }
  function inlineClick(event) {
    event.preventDefault();
    event.stopPropagation();
    submitDraft();
  }
  function refreshInline(state = ctx.composer.getState()) {
    if (disposed || !ctx.dom?.inject || !ctx.dom?.uninject) return;
    try {
      const target = locateTarget(state);
      if (inlineRoot && (!target || inlineTarget !== target || !inlineRoot.isConnected || inlineRoot.parentElement !== target.parentElement || inlineRoot.nextElementSibling !== target)) removeInline();
      if (!target) return;
      if (!inlineRoot) {
        // Use the supported DOM helper, not a composer component override.
        inlineRoot = ctx.dom.inject(target, `<button type="button" class="${inlineClass}" title="${label}" aria-label="${label}">${iconSvg}</button>`, 'beforebegin');
        inlineTarget = target;
        inlineButton = inlineRoot?.querySelector(`button.${inlineClass}`);
        if (!inlineButton || inlineRoot.parentElement !== target.parentElement || inlineRoot.nextElementSibling !== target) { removeInline(); return; }
        Object.assign(inlineRoot.style, { display: 'inline-flex', flex: '0 0 auto', alignSelf: 'flex-end', alignItems: 'center' });
        inlineButton.addEventListener('click', inlineClick);
      }
      const hostButton = target.tagName === 'BUTTON' ? target : target.querySelector('button');
      const hostStop = hostButton && [...hostButton.classList].some(c => c.includes('sendBtnStop'));
      const disabled = Boolean(pending || !state.text.trim() || generating.has(state.chatId) || hostStop || hostButton?.disabled);
      if (inlineButton.disabled !== disabled) inlineButton.disabled = disabled;
      const title = pending ? 'Saving message…' : label;
      if (inlineButton.title !== title) inlineButton.title = title;
      inlineButton.setAttribute('aria-busy', pending ? 'true' : 'false');
    } catch (_) {
      // An incompatible host layout or unavailable helper must not disable Extras.
      try { removeInline(); } catch (_) { /* fallback remains registered */ }
    }
  }
  const refresh = () => {
    const state = ctx.composer.getState();
    action.setEnabled(Boolean(state.mounted && state.chatId));
    action.setLabel(pending ? 'Saving message…' : label);
    refreshInline(state);
  };
  const notify = (title, content) => {
    const modal = ctx.ui.showModal({ title });
    const p = document.createElement('p');
    p.textContent = content;
    p.style.whiteSpace = 'pre-wrap';
    modal.root.appendChild(p);
  };
  const unsubState = ctx.composer.onChange((state) => {
    if (state.chatId !== lastState.chatId || state.text !== lastState.text || state.mounted !== lastState.mounted) revision++;
    lastState = state;
    refresh();
  });
  const unsubStart = ctx.events.on('GENERATION_STARTED', (event) => {
    if (!event?.chatId) return;
    const ids = generating.get(event.chatId) || new Set();
    ids.add(event.generationId || 'unknown');
    generating.set(event.chatId, ids);
    refresh();
  });
  const unsubEnd = ctx.events.on('GENERATION_ENDED', (event) => {
    const ids = generating.get(event?.chatId);
    if (!ids) return;
    ids.delete(event.generationId || 'unknown');
    if (!ids.size) generating.delete(event.chatId);
    refresh();
  });
  function submitDraft() {
    if (pending) return;
    const state = ctx.composer.getState();
    if (!state.mounted || !state.chatId) { notify(label, 'Open a saved chat first.'); return; }
    if (!state.text.trim()) { notify(label, 'Enter a text message first.'); return; }
    if (generating.has(state.chatId)) { notify(label, 'Wait until generation finishes.'); return; }
    const request = { requestId: ctx.uuid.v4(), chatId: state.chatId, text: state.text, revision, timer: null };
    pending = request;
    refresh();
    // Never retry a write automatically. On a lost acknowledgement preserve the draft.
    request.timer = setTimeout(() => {
      if (pending !== request) return;
      notify('Save status unknown', 'The server has not confirmed the save. Check the chat before sending again. The draft has been retained and this action stays locked until a reply arrives or you reload.');
    }, 30000);
    try {
      ctx.sendToBackend({ type: 'send_without_generation', requestId: request.requestId, chatId: request.chatId, text: request.text });
    } catch (err) {
      clearTimeout(request.timer);
      pending = null;
      refresh();
      notify('Could not send', String(err) + '\nThe draft has been retained.');
    }
  }
  const unsubClick = action.onClick(submitDraft);
  const unsubBackend = ctx.onBackendMessage((payload) => {
    if (payload?.type !== 'send_without_generation_result' || !pending || payload.requestId !== pending.requestId || payload.chatId !== pending.chatId) return;
    const request = pending;
    clearTimeout(request.timer);
    pending = null;
    refresh();
    if (!payload.ok) {
      notify('Message save failed', String(payload.error || 'Unknown error') + (payload.uncertain ? '\nCheck whether a message was saved before retrying.' : '') + '\nThe draft has been retained.');
      return;
    }
    const current = ctx.composer.getState();
    // Do not erase newly typed text or a draft belonging to another chat.
    if (current.mounted && current.chatId === request.chatId && current.text === request.text && revision === request.revision) {
      ctx.composer.setText('');
    }
    if (payload.unexpectedGeneration) notify('Unexpected generation', 'The host returned a generation ID even though none was requested. Check the chat and server logs.');
    else if (current.chatId === request.chatId) ctx.composer.focus();
  });
  // Recheck the anchor at low frequency for host remounts that do not emit a
  // composer change (layout changes, generation controls, voice mode, etc.).
  // The interval is stopped on teardown. No host mutation observers or overrides.
  if (ctx.dom?.inject && ctx.dom?.uninject && typeof document.querySelectorAll === 'function') {
    try {
      removeStyle = ctx.dom.addStyle?.(`
        .${inlineClass} {
          box-sizing: border-box; width: 40px; height: 40px; padding: 0;
          display: inline-flex; align-items: center; justify-content: center;
          border: 1px solid var(--lumiverse-border, #666); border-radius: 12px;
          color: var(--lumiverse-primary, #a78bfa);
          background: var(--lumiverse-bg-elevated, #33333d);
          cursor: pointer; flex-shrink: 0;
        }
        .${inlineClass}:not(:disabled):hover { background: var(--lumiverse-primary-020, #454052); }
        .${inlineClass}:focus-visible { outline: 2px solid var(--lumiverse-primary, #a78bfa); outline-offset: 2px; }
        .${inlineClass}:disabled { opacity: .45; cursor: default; }
        .${inlineClass} svg { pointer-events: none; }
      `);
      inlineTimer = setInterval(() => refreshInline(), 750);
    } catch (_) { /* Extras remains usable even if inline styling fails */ }
  }
  refresh();
  return () => {
    disposed = true;
    if (inlineTimer !== null) clearInterval(inlineTimer);
    try { removeInline(); } catch (_) { /* host may already have unmounted */ }
    try { removeStyle?.(); } catch (_) { /* host cleanup may already have run */ }
    if (pending) clearTimeout(pending.timer);
    pending = null;
    unsubBackend(); unsubClick(); unsubState(); unsubStart(); unsubEnd(); action.destroy();
  };
}
