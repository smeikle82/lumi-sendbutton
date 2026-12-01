// Action Resolver 0.1.0 — manual user-message submission only.
const inFlight = new Set();
const completed = new Map();
const generating = new Map();
const validId = (v) => typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v);

spindle.on('GENERATION_STARTED', (event) => {
  if (!event?.chatId) return;
  const ids = generating.get(event.chatId) || new Set();
  ids.add(event.generationId || 'unknown');
  generating.set(event.chatId, ids);
});
spindle.on('GENERATION_ENDED', (event) => {
  const ids = generating.get(event?.chatId);
  if (!ids) return;
  ids.delete(event.generationId || 'unknown');
  if (!ids.size) generating.delete(event.chatId);
});

spindle.onFrontendMessage(async (payload, userId, frontendSessionId) => {
  if (payload?.type !== 'send_without_generation') return;
  const { requestId, chatId, text } = payload;
  // Never broadcast a private acknowledgement to an unrelated user.
  if (typeof userId !== 'string' || !userId) {
    spindle.log.error('[Action Resolver] Missing originating userId; request rejected.');
    return;
  }
  const reply = (result) => {
    try {
      spindle.sendToFrontend({ type: 'send_without_generation_result', requestId, chatId, ...result }, userId,
        frontendSessionId ? { frontendSessionId } : undefined);
    } catch (err) {
      spindle.log.error('[Action Resolver] Could not deliver acknowledgement: ' + String(err));
    }
  };
  if (!validId(requestId) || !validId(chatId) || typeof text !== 'string' || !text.trim()) {
    reply({ ok: false, error: 'A saved chat and non-empty text are required.' });
    return;
  }
  const requestKey = `${userId}:${requestId}`;
  const chatKey = `${userId}:${chatId}`;
  if (completed.has(requestKey)) { reply(completed.get(requestKey)); return; }
  if (inFlight.has(chatKey)) { reply({ ok: false, error: 'A save is already running in this chat.' }); return; }
  inFlight.add(chatKey);
  let appendStarted = false;
  try {
    // Scope ownership and persona lookup to the authenticated sender, not a client-supplied user ID.
    const chat = await spindle.chats.get(chatId, userId);
    if (!chat || chat.id !== chatId) throw new Error('Saved chat not found or inaccessible.');
    if (generating.has(chatId)) throw new Error('Wait until the current generation finishes.');
    const message = { role: 'user', content: text };
    if (spindle.host?.capabilities?.['chat-append-identity-v1'] >= 1) {
      const persona = await spindle.personas.getActive(userId);
      if (typeof persona?.name === 'string' && persona.name.trim()) message.name = persona.name;
    }
    if (generating.has(chatId)) throw new Error('Wait until the current generation finishes.');
    // Chat Mutation is addressed by chat ID; use its documented append options.
    // No generation permission or generation method is used anywhere in this extension.
    appendStarted = true;
    const result = await spindle.chat.appendMessage(chatId, message, { triggerGeneration: false });
    if (!result?.id) throw new Error('The host did not return a saved message ID.');
    const response = { ok: true, messageId: result.id, unexpectedGeneration: Boolean(result.generationId) };
    completed.set(requestKey, response);
    if (completed.size > 256) completed.delete(completed.keys().next().value);
    spindle.log.info('[Action Resolver] Saved user message ' + result.id + ' without requesting generation.');
    reply(response);
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    spindle.log.error('[Action Resolver] Save failed: ' + error);
    reply({ ok: false, uncertain: appendStarted, error });
  } finally {
    inFlight.delete(chatKey);
  }
});
spindle.log.info('[Action Resolver] v0.1.0 loaded (manual send only).');
