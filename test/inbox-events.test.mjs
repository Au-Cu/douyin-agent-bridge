import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {browserChannel} from './browser.mjs';
import {inboxEvents} from '../src/inbox-events.mjs';
import {setTimeout as delay} from 'node:timers/promises';

test('idle inbox ignores unrelated changes, wakes on message, stops cleanly',async()=>{
 const browser=await chromium.launch({channel:browserChannel,headless:true});
 let stop;
 try{
  const page=await browser.newPage();
  await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<main></main>'}));
  await page.goto('https://www.douyin.com/chat');
  let count=0;
  stop=inboxEvents(()=>page,()=>count++);
  await delay(1200);
  await page.evaluate(()=>document.title='unrelated');
  await delay(1100);
  assert.equal(count,1);
  await page.evaluate(()=>document.querySelector('main').innerHTML='<div data-e2e="message-item">hello</div>');
  await delay(450);
  assert.equal(count,2);
  stop();
  await page.evaluate(()=>document.querySelector('div').textContent='late');
  await delay(900);
  assert.equal(count,2);
 }finally{stop?.();await browser.close();}
});
