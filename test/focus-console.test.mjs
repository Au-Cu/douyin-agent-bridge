import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createPreviewServer} from '../scripts/ui-preview.mjs';
import {launchTestBrowser} from './browser.mjs';

async function tabTo(page,selector){
  for(let i=0;i<180;i++){
    if(await page.evaluate(s=>document.activeElement.matches(s),selector))return;
    await page.keyboard.press('Tab');
  }
  assert.fail('键盘无法到达 '+selector);
}
test('任务版保留三版切换，区分统计和发送依据，键盘搜索归档并查看原记录',async t=>{
  const browser=await launchTestBrowser(t);if(!browser)return;
  const {server,state}=createPreviewServer();server.listen(0,'127.0.0.1');await once(server,'listening');
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  state.counts.runningTasks=0;state.conversations.needs[1].archiveState='uncertain';state.conversations.needs[1].archiveError='active writer: fixture diagnostic';
  try{
    const base='http://127.0.0.1:'+server.address().port;
    await page.goto(base+'/focus.html?ui=focus');await page.waitForFunction(()=>document.querySelector('#focusAgentCount').textContent==='1');
    assert.equal(await page.locator('#focusProjectCount').textContent(),'0');
    assert.match(await page.locator('#currentNeedTitle').textContent(),/学习视频/);
    assert.equal(await page.locator('#focusConnections').evaluate(e=>e.open),false);
    assert.ok((await page.locator('#taskList .work-card').first().boundingBox()).y<1000);
    const sent=page.locator('[data-operation="demo-task-26"]');
    assert.match(await sent.innerText(),/助手端已发出 2 \/ 3 段/);assert.match(await sent.innerText(),/尚无用户确认记录/);
    const issue=page.locator('[data-operation="demo-task-24"]');
    assert.equal((await issue.innerText()).includes('active writer'),false);
    await page.keyboard.press('Home');await tabTo(page,'#historyQuery');await page.keyboard.type('任务 22');await page.keyboard.press('Enter');
    await page.waitForFunction(()=>document.querySelector('#historyResults').textContent.includes('已归档'));
    assert.match(await page.locator('#historyResults').textContent(),/原回复/);
    await tabTo(page,'[data-history-replies="task"]');await page.keyboard.press('Enter');
    await page.locator('#historyReplyDialog[open]').waitFor();assert.match(await page.locator('#historyReplyContent').textContent(),/独立预览/);
    await page.keyboard.press('Escape');assert.equal(await page.locator('#historyReplyDialog').evaluate(e=>e.open),false);
    await page.locator('#historyResults [data-note]').first().click();await page.locator('#noteDialog[open]').waitFor();await page.keyboard.press('Escape');
    await page.locator('.need-directory>summary').click();
    const needIssue=page.locator('#needList .focus-issue');assert.match(await needIssue.innerText(),/归档尚未确认/);assert.equal((await needIssue.innerText()).includes('active writer'),false);
    await needIssue.locator('summary').click();assert.match(await needIssue.innerText(),/active writer/);
    await page.locator('#reviewAllDeliveries').focus();await page.keyboard.press('Enter');await page.locator('#deliveryReviewDialog[open]').waitFor();
    assert.match(await page.locator('#deliveryReviewRows').innerText(),/助手端显示已发出，接收方可见性未确认/);await page.keyboard.press('Escape');
    await page.locator('#newNeedTitle').fill('待保存草稿');
    await page.goto(base+'/focus.html?ui=focus#settings/appearance');await page.waitForFunction(()=>document.querySelector('#uiLayoutChoice').value==='focus');
    // Entering another view preserves the input; a layout navigation must refuse it.
    await page.evaluate(()=>location.hash='#workbench');await page.locator('#newNeedTitle').fill('待保存草稿');
    await page.evaluate(()=>location.hash='#settings/appearance');await page.selectOption('#uiLayoutChoice','modern');
    assert.equal(await page.locator('#uiLayoutChoice').inputValue(),'focus');assert.match(await page.locator('#notice').innerText(),/草稿/);
    await page.evaluate(()=>location.hash='#workbench');await page.locator('#newNeedTitle').fill('');await page.evaluate(()=>location.hash='#settings/appearance');
    for(const [layout,path] of [['classic','/classic.html'],['modern','/'],['focus','/focus.html']]){
      await page.selectOption('#uiLayoutChoice',layout);await page.waitForURL(u=>u.pathname===path&&u.searchParams.get('ui')===layout);await page.waitForFunction(l=>document.documentElement.dataset.layout===l,layout);
    }
    await page.goto(base+'/focus.html?ui=focus');await page.waitForFunction(()=>document.querySelector('#focusAgentCount').textContent==='1');
    // Chromium reflow equivalent of a 1440px browser at 200% zoom: 720 CSS px.
    await page.setViewportSize({width:720,height:500});
    for(const hash of ['#workbench','#library','#settings/appearance']){await page.evaluate(h=>location.hash=h,hash);await page.waitForTimeout(80);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,hash);}
    await page.setViewportSize({width:390,height:844});await page.evaluate(()=>location.hash='#workbench');assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await mkdir(new URL('../data/focus-review/',import.meta.url),{recursive:true});await page.screenshot({path:fileURLToPath(new URL('../data/focus-review/mobile.png',import.meta.url)),fullPage:true});
    assert.deepEqual(errors,[]);
  }finally{await browser.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
});

test('任务版首次准备流程保持组件问题可见，连接成功后可继续视频学习',async t=>{
  const browser=await launchTestBrowser(t);if(!browser)return;
  const {server,state}=createPreviewServer();server.listen(0,'127.0.0.1');await once(server,'listening');
  const page=await browser.newPage();state.runtime.codex=false;state.runtime.asrReady=false;state.runtime.processing=false;
  try{
    await page.goto('http://127.0.0.1:'+server.address().port+'/focus.html?ui=focus');
    await page.waitForFunction(()=>document.querySelector('#focusConnections').open);
    assert.match(await page.locator('#focusAction').textContent(),/需要准备/);
    assert.equal(await page.locator('#focusConnections #setupAsrLink').isVisible(),true);
    state.runtime.codex=true;state.runtime.asrReady=true;state.runtime.processing=true;
    await page.waitForFunction(()=>document.querySelector('#focusConnectionSummary').textContent.includes('均已就绪'));
    await page.locator('#focusConnections>summary').click();assert.equal(await page.locator('#focusConnections').evaluate(e=>e.open),false);
    assert.match(await page.locator('#focusStepDetail').textContent(),/连续视觉记录已保存/);
  }finally{await browser.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
});
