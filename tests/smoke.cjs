const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
(async () => {
  const calls = [], replies = [], events = {};
  let handler, fail = false;
  const spindle = {
    on: (event, fn) => { events[event] = fn; },
    onFrontendMessage: fn => { handler = fn; },
    sendToFrontend: (...args) => replies.push(args),
    log: { info() {}, error() {} },
    host: { capabilities: { 'chat-append-identity-v1': 1 } },
    chats: { get: async (id, userId) => { assert.equal(userId, 'user1'); return id === 'chat1' ? { id } : null; } },
    personas: { getActive: async userId => { assert.equal(userId, 'user1'); return { name: 'Persona' }; } },
    chat: { appendMessage: async (...args) => { calls.push(args); if (fail) throw Error('test failure'); return { id: 'msg1' }; } },
  };
  vm.runInNewContext(fs.readFileSync('dist/backend.js','utf8'), { spindle });
  const request = { type:'send_without_generation', requestId:'req1', chatId:'chat1', text:'  Test\nmessage ' };
  await handler(request, 'user1', 'session1');
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1].role, 'user');
  assert.equal(calls[0][1].content, request.text);
  assert.equal(calls[0][1].name, 'Persona');
  assert.equal(calls[0][2].triggerGeneration, false);
  assert.equal(replies[0][0].ok, true);
  assert.equal(replies[0][1], 'user1');
  assert.equal(replies[0][2].frontendSessionId, 'session1');
  await handler(request, 'user1'); assert.equal(calls.length, 1);
  await handler({...request, requestId:'req2', chatId:'other'}, 'user1'); assert.equal(replies.at(-1)[0].ok, false); assert.equal(calls.length, 1);
  await handler({...request, requestId:'req3'}, undefined); assert.equal(calls.length, 1);
  events.GENERATION_STARTED({chatId:'chat1', generationId:'g1'});
  await handler({...request, requestId:'req4'}, 'user1'); assert.equal(calls.length, 1);
  events.GENERATION_ENDED({chatId:'chat1', generationId:'g1'});
  fail = true;
  await handler({...request, requestId:'req5'}, 'user1'); assert.equal(replies.at(-1)[0].ok, false); assert.equal(replies.at(-1)[0].uncertain, true);
  // Frontend: load the actual module, substitute only host interfaces.
  const { setup } = await import('../dist/frontend.js');
  let state = {mounted:true,chatId:'chat1',text:'draft'}, click, receive, change;
  const sent = [], notices = [];
  global.document = { createElement: () => ({style:{}, textContent:''}) };
  let count = 0;
  const ctx = {
    composer: {getState:()=>({...state}), onChange:fn=>{change=fn;return()=>{};},setText:text=>{state={...state,text};change({...state});},focus(){}},
    ui:{registerInputBarAction:()=>({setEnabled(){},setLabel(){},onClick:fn=>{click=fn;return()=>{};},destroy(){}}),showModal:()=>({root:{appendChild:p=>notices.push(p.textContent)}})},
    events:{on:()=>()=>{}}, uuid:{v4:()=>`id${++count}`}, sendToBackend:p=>sent.push(p), onBackendMessage:fn=>{receive=fn;return()=>{};}
  };
  const cleanup=setup(ctx);
  click();click();assert.equal(sent.length,1);assert.equal(state.text,'draft');
  receive({type:'send_without_generation_result',chatId:'chat1',requestId:'id1',ok:true});assert.equal(state.text,'');
  click();assert.equal(sent.length,1);assert.equal(notices.length,1);
  state.text='original';change({...state});click();state.text='new draft';change({...state});
  receive({type:'send_without_generation_result',chatId:'chat1',requestId:'id2',ok:true});assert.equal(state.text,'new draft');
  click();receive({type:'send_without_generation_result',chatId:'chat1',requestId:'id3',ok:false,error:'test'});assert.equal(state.text,'new draft');
  click();state={mounted:true,chatId:'chat2',text:'different chat'};change({...state});
  receive({type:'send_without_generation_result',chatId:'chat1',requestId:'id4',ok:true});assert.equal(state.text,'different chat');
  cleanup();
  console.log('PASS: mocked backend and frontend checks');
})().catch(err=>{console.error(err);process.exitCode=1;});
