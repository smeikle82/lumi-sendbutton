const assert = require('node:assert/strict');
(async () => {
  const { setup } = await import('../dist/frontend.js');
  let state = {mounted:true,chatId:'chat1',text:'test'}, menuClick, receive, change, poll, cleanupStyle = false;
  let generationEvents = {}, sent = [], injected = [], notices = [];
  let counter = 0;
  const savedSetInterval = global.setInterval, savedClearInterval = global.clearInterval;
  global.setInterval = fn => { poll = fn; return 99; };
  global.clearInterval = id => { assert.equal(id,99); poll = null; };
  function makeNode(tagName, classes = []) {
    return {tagName, classList:Object.assign([...classes],{contains:c=>classes.includes(c)}),style:{},isConnected:true,disabled:false,
      getClientRects:()=>[{}],closest:()=>null,children:[],listeners:{},setAttribute(k,v){this[k]=v;},
      addEventListener(k,fn){this.listeners[k]=fn;},removeEventListener(k){delete this.listeners[k];},
      remove(){const p=this.parentElement;if(p)p.children=p.children.filter(x=>x!==this);this.isConnected=false;},
      get nextElementSibling(){const p=this.parentElement;return p?.children[p.children.indexOf(this)+1]||null;},
      click(){if(!this.disabled)this.listeners.click?.({preventDefault(){},stopPropagation(){}});}};
  }
  function host(chatId) {
    const composer=makeNode('DIV'), row=makeNode('DIV',['InputArea_inputRow']), slot=makeNode('SPAN'), shell=makeNode('DIV',['InputArea_sendBtnShell']), native=makeNode('BUTTON',['InputArea_sendBtn']);
    slot.getAttribute=()=>`chat:${chatId}:input-tools-right`;slot.parentElement=row;shell.parentElement=row;
    row.children=[shell,slot]; row.querySelector=s=>s==='textarea'?{}:null; shell.querySelector=s=>s==='button'?native:null;
    composer.querySelectorAll=s=>s.includes('chat_input_tools_right')?[slot]:[row];
    return {composer,row,shell,native};
  }
  let current=host('chat1'), visible=true;
  global.document={querySelectorAll:()=>visible?[current.composer]:[],createElement:()=>({style:{}})};
  const ctx={
    composer:{getState:()=>({...state}),onChange:fn=>{change=fn;return()=>{};},setText:text=>{state.text=text;change({...state});},focus(){}},
    ui:{registerInputBarAction:()=>({setEnabled(){},setLabel(){},onClick:fn=>{menuClick=fn;return()=>{};},destroy(){}}),showModal:()=>({root:{appendChild:p=>notices.push(p.textContent)}})},
    events:{on:(name,fn)=>{generationEvents[name]=fn;return()=>{};}},uuid:{v4:()=>`req${++counter}`},sendToBackend:p=>sent.push(p),onBackendMessage:fn=>{receive=fn;return()=>{};},
    dom:{addStyle:()=>()=>{cleanupStyle=true;},inject(target,html,pos){assert.equal(pos,'beforebegin');assert.match(html,/type="button"/);const w=makeNode('DIV'),b=makeNode('BUTTON');w.querySelector=()=>b;w.parentElement=target.parentElement;const kids=w.parentElement.children;kids.splice(kids.indexOf(target),0,w);injected.push(w);return w;},uninject:w=>w.remove()}
  };
  let cleanup;
  try {
    cleanup=setup(ctx);
    assert.equal(injected.length,1);let w=injected[0],b=w.querySelector();assert.equal(w.nextElementSibling,current.shell);
    b.click();menuClick();assert.equal(sent.length,1);assert.equal(b.disabled,true);
    receive({type:'send_without_generation_result',chatId:'chat1',requestId:'req1',ok:true});assert.equal(state.text,'');assert.equal(b.disabled,true);
    state.text='another';change({...state});assert.equal(b.disabled,false);poll();assert.equal(injected.length,1);
    generationEvents.GENERATION_STARTED({chatId:'chat1',generationId:'g1'});assert.equal(b.disabled,true);
    generationEvents.GENERATION_ENDED({chatId:'chat1',generationId:'g1'});assert.equal(b.disabled,false);
    current=host('chat2');state.chatId='chat2';change({...state});assert.equal(w.isConnected,false);assert.equal(injected.length,2);
    visible=false;poll();assert.equal(injected[1].isConnected,false);menuClick();assert.equal(sent.length,2);assert.equal(sent[1].chatId,'chat2');
    receive({type:'send_without_generation_result',chatId:'chat2',requestId:'req2',ok:false,error:'test'});assert.equal(state.text,'another');
    visible=true;poll();assert.equal(injected.length,3);cleanup();cleanup=null;assert.equal(injected[2].isConnected,false);assert.equal(poll,null);assert.equal(cleanupStyle,true);
    console.log('PASS: inline placement, shared submission, duplicate guard, generation lock, remount, fallback, cleanup');
  } finally {cleanup?.();global.setInterval=savedSetInterval;global.clearInterval=savedClearInterval;}
})().catch(err=>{console.error(err);process.exitCode=1;});
