import test from 'node:test';
import assert from 'node:assert/strict';
import {shareNative,locateRecipient} from '../src/native-share.mjs';
import {chromium} from 'playwright-core';

const owner={chatKey:'group-a',type:'group',selfUid:'12345'},video='77777777777777777';
test('native share selects by conversation identity, ignores names and verifies outgoing card',{skip:!['win32','darwin'].includes(process.platform)},async()=>{
 const browser=await chromium.launch({channel:process.platform==='win32'?'msedge':'chrome'});
 try{
   const context=await browser.newContext();
   const fixture='<button data-e2e="video-share">分享</button><div data-conversation-id="group-b">同名<button>发送</button></div><div data-conversation-id="group-a">同名<button onclick="this.dataset.sent=1">发送</button></div>';
   await context.route('**/*',r=>r.fulfill({contentType:'text/html; charset=utf-8',body:fixture}));
   let sent=false;
   const adapter={context,scan:async()=>{
     const page=context.pages()[0];
     if(page)sent=await page.locator('[data-sent]').count()===1;
     return {peer:owner,messages:sent?[{id:'1',direction:'out',sender:owner.selfUid,conversation:owner.chatKey,kind:'video',awemeId:video}]:[]};
   }};
   assert.equal((await shareNative(adapter,owner,video)).messageId,'1');
   assert.equal(context.pages().length,0);
   const page=await context.newPage();
   await page.setContent(fixture+fixture);
   for(const peer of ['unknown','group-a'])assert.equal(await page.evaluate(locateRecipient,{peer,mark:'x',submit:true}),false);
   assert.equal(await page.locator('[data-sent]').count(),0);
 }finally{await browser.close();}
});
test('no identity means no tab, missing post-click evidence stays uncertain',async()=>{
 let clicks=0;
 const adapter={scan:async()=>({peer:owner,messages:[]}),openShareTab:async url=>({url:()=>url,prepare:async()=>{},evaluate:async()=>++clicks,waitForTimeout:async()=>{},close:async()=>{}})};
 await assert.rejects(shareNative(adapter,{...owner,selfUid:'other'},video),/群或账号/);
 assert.equal(clicks,0);
 await assert.rejects(shareNative(adapter,owner,video),{uncertain:true});
 assert.equal(clicks,1);
 assert.equal(adapter.sending,false);
});
