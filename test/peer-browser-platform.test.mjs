import test from 'node:test';import assert from 'node:assert/strict';import {launchTestBrowser} from './browser.mjs';
import {DouyinAdapter} from '../src/douyin.mjs';import {SafariDouyinAdapter} from '../src/safari.mjs';import {PeerBrowser} from '../src/peer-browser.mjs';
import {operationContext} from '../src/execution.mjs';
const html=`<style>.conversationConversationItemwrapper{display:inline-block;width:150px;height:30px}.messageMessageBoxcontentBox{height:50px}#messages{margin-top:50px}</style><div class="conversationConversationItemwrapper" data-chat="a">聊天 A</div><div class="conversationConversationItemwrapper" data-chat="b">聊天 B</div><div class="RightPanelHeadertitle">聊天 A</div><div id="messages"></div><div contenteditable="true" style="position:absolute;left:400px;top:600px;width:400px;height:80px"></div><script>
window.actions=[];let current='a',out=0;
const add=(key,id,sender,text,side)=>{const e=document.createElement('div');e.className='messageMessageBoxcontentBox';e.dataset.direction=side;e.textContent=text;e.__reactProps$fixture={message:{serverId:id,conversationId:'chat-'+key,conversationType:1,sender,createTime:Date.now(),content:JSON.stringify({text})}};document.querySelector('#messages').append(e);};
const render=key=>{current=key;document.querySelector('#messages').textContent='';document.querySelector('.RightPanelHeadertitle').textContent='聊天 '+key.toUpperCase();add(key,'9000000000000'+(key==='a'?'1':'2'),key==='a'?'111111':'222222','旧消息','in');add(key,'9000000000000'+(key==='a'?'3':'4'),'999999','此前的助手消息','out');};render('a');
for(const e of document.querySelectorAll('[data-chat]')){const key=e.dataset.chat;e.__reactProps$fixture={conversation:{id:'chat-'+key}};e.onclick=()=>{window.actions.push('select:'+key);render(key);setTimeout(()=>{if(current===key)add(key,'90000000000009',key==='a'?'111111':'222222','延迟加载的新消息','in');},550);};}
document.querySelector('[contenteditable]').addEventListener('keydown',e=>{if(e.key!=='Enter')return;e.preventDefault();const key=current,text=e.currentTarget.innerText;window.actions.push('send:'+key);e.currentTarget.textContent='';setTimeout(()=>{if(current!==key){window.actions.push('WRONG_CHAT');return;}add(key,String(90000000000100n+BigInt(++out)),'999999',text,'out');window.actions.push('confirmed:'+key);},200);});
</script>`;

for(const platform of ['edge-adapter','safari-adapter'])test(platform+': concurrent polls wait through actual DOM send verification and keep delayed data; passive reads preserve target handles',async t=>{
  const browser=await launchTestBrowser(t);if(!browser)return;try{const context=await browser.newContext(),page=await context.newPage({viewport:{width:1000,height:800}});await page.route('https://www.douyin.com/**',r=>r.fulfill({contentType:'text/html; charset=utf-8',body:html}));await page.goto('https://www.douyin.com/chat');
    let native;if(platform==='edge-adapter'){native=new DouyinAdapter({root:'fixture'});native.context=context;native.page=page;}else{native=new SafariDouyinAdapter({root:'fixture'});native.page={};native.windowId=1;native.inTab=code=>page.evaluate(source=>eval('(()=>{'+source+'})()'),code);}
    const initial=await native.scan(),a={...initial.peer},b={chatKey:'chat-b',peerUid:'222222',selfUid:'999999',type:'single',displayName:'聊天 B'},bridge=new PeerBrowser(native);bridge.multiple=true;
    const sending=bridge.send(a,'第一段\n第二段',{plainText:true}).catch(async e=>{const draft=await page.locator('[contenteditable=true]').evaluate(e=>({text:e.textContent,inner:e.innerText,html:e.innerHTML,active:document.activeElement===e}));throw new Error(e.message+'; fixture editor '+JSON.stringify(draft));});await page.waitForFunction(()=>window.actions.includes('send:a'));const reading=bridge.scanPeer(b);assert.equal((await sending).messageId,'90000000000101');const snapshot=await reading;
    assert.equal(snapshot.peer.chatKey,b.chatKey);assert.ok(snapshot.messages.some(m=>m.text==='延迟加载的新消息'));const actions=await page.evaluate(()=>window.actions);assert.ok(actions.indexOf('confirmed:a')<actions.indexOf('select:b'));assert.equal(actions.includes('WRONG_CHAT'),false);
    const cached=platform==='edge-adapter'?native.chatFrame:native.framePath,last=native.lastScan;const peek=await native.scan({observeOnly:true});assert.equal(peek.peer.chatKey,b.chatKey);assert.equal(native.lastScan,last);assert.equal(platform==='edge-adapter'?native.chatFrame:native.framePath,cached);
    const originalScan=native.scan.bind(native),controller=new AbortController();let scans=0;
    native.scan=async options=>{const scan=await originalScan(options);if(++scans===2)controller.abort(new Error('cancel-before-enter'));return scan;};
    await assert.rejects(operationContext.run({signal:controller.signal},()=>native.send(b,'取消尚未发送的草稿',{plainText:true})),/cancel-before-enter/);native.scan=originalScan;
    assert.equal((await page.locator('[contenteditable=true]').innerText()).trim(),'');assert.equal((await page.evaluate(()=>window.actions)).filter(a=>a.startsWith('send:')).length,1);
    const body='恢复超时自动草稿',delivery={previousDraft:{body,text:body,quoteId:'',created:Date.now()-20000,state:'prepared',recoveries:0},recordDraft:value=>{assert.equal(value.body,body);},markSubmitted:()=>{delivery.marked=true;}};
    await page.locator('[contenteditable=true]').fill(' '+body);
    await operationContext.run({delivery},()=>native.send(b,body,{plainText:true}));assert.equal(delivery.draftRecoveries,1);assert.equal(delivery.marked,true);
    assert.equal((await page.evaluate(()=>window.actions)).filter(a=>a.startsWith('send:')).length,2);
    await page.locator('[contenteditable=true]').fill('用户自己的草稿');
    await assert.rejects(operationContext.run({delivery},()=>native.send(b,body,{plainText:true})),/草稿/);assert.equal(await page.locator('[contenteditable=true]').innerText(),'用户自己的草稿');
    await page.locator('[contenteditable=true]').fill('');
    await page.evaluate(()=>document.querySelector('[contenteditable=true]').addEventListener('input',e=>{e.currentTarget.textContent=e.currentTarget.textContent.slice(0,-1);},{once:true}));
    const captured=[],failed={recordDraft:value=>captured.push({...value,created:Date.now()}),markSubmitted:()=>{failed.submitted=true;}};
    await assert.rejects(operationContext.run({delivery:failed},()=>native.send(b,'校验实际写入的草稿',{plainText:true})),e=>e.code==='OWNED_DRAFT_CHANGED'&&e.notSubmitted===true&&e.retryAfter===15000);
    const prepared=captured.find(d=>d.state==='prepared');assert.ok(prepared);assert.equal(prepared.text,'校验实际写入的草');assert.equal(prepared.expectedText,'校验实际写入的草稿');assert.equal(failed.submitted,undefined);
    failed.previousDraft={...prepared,created:Date.now()-20000};
    await page.locator('[contenteditable=true]').fill('人工修改后必须保留');await assert.rejects(operationContext.run({delivery:failed},()=>native.send(b,'校验实际写入的草稿',{plainText:true})),/草稿/);assert.equal(await page.locator('[contenteditable=true]').innerText(),'人工修改后必须保留');
    await page.locator('[contenteditable=true]').fill(prepared.text);assert.ok((await operationContext.run({delivery:failed},()=>native.send(b,'校验实际写入的草稿',{plainText:true}))).messageId);assert.equal(failed.draftRecoveries,1);assert.equal(failed.submitted,true);
    await page.locator('[contenteditable=true]').fill('旧版留下的自动草稿');const saved={state:'prepared',quoteId:''},preview=await bridge.repairDraft(b,{saved});assert.equal(preview.needsConfirmation,true);assert.equal(await page.locator('[contenteditable=true]').innerText(),'旧版留下的自动草稿');
    let approval=false;assert.equal((await bridge.repairDraft(b,{saved,expectedHash:preview.draftHash,beforeClear:async()=>{approval=true;}})).cleared,true);assert.equal(approval,true);assert.equal((await page.locator('[contenteditable=true]').innerText()).trim(),'');
  }finally{await browser.close();}
});
