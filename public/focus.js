import {updateHTML,configureDialog} from './dom.js';
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const kindName={need:'需求',knowledge:'资料',task:'任务'};
const statusName={queued:'排队中',running:'处理中',sending:'发送中',done:'流程已完成',failed:'处理失败',cancelled:'已取消',stopping:'中断中',waiting:'等待恢复',blocked:'尚未提交',uncertain:'需要核实',failed_delivery:'回复需核实',waiting_auth:'需要恢复连接',waiting_route:'需要选择需求'};
export function taskIssue(w){
  if(w.status==='uncertain')return {text:'执行结果尚未确认',next:'核对原回合的执行结果，再决定下一步。'};
  if(w.status==='failed_delivery')return {text:'回复发送尚未确认',next:'先查看发送明细，并在接收方会话核实。'};
  if(w.status==='blocked')return {text:'任务尚未提交，目标会话暂时无法继续处理',next:'打开原会话核对当前工作，再处理调度阻塞。'};
  if(w.status==='failed')return {text:'本次处理未完成',next:'展开处理记录查看原因，再核对原会话。'};
  if(w.status==='waiting_auth')return {text:'当前工作等待助手恢复连接',next:'到运行组件检查登录与连接。'};
  if(w.status==='waiting_route')return {text:'当前消息等待选择需求',next:'从需求目录选择这条消息所属的需求。'};
  return null;
}
export function archiveIssue(n){
  if(!n.archiveState||n.archiveState==='done')return '';
  return `<div class="focus-issue"><strong>归档尚未确认，需要核对原会话</strong><p>当前归档记录尚未与助手同步。先查看原会话，再核实归档状态。</p><details data-fold-key="archive-error:${esc(n.id)}"><summary>技术详情</summary><pre>${esc(n.archiveError||'归档同步正在处理中')}</pre></details></div>`;
}
export function renderFocusWorkCard(w,ui){
  const replies=(w.replies||[]).filter(r=>!r.notification),sent=replies.filter(r=>r.status==='sent').length;
  const confirmed=replies.filter(r=>r.recipientConfirmed&&r.recipientVisibility!=='reported_invisible').length;
  const issue=taskIssue(w),targets=w.targets||[];
  const execution=w.status==='uncertain'?'待核实':targets.length?targets.map(t=>esc(t.alias)+'：'+(statusName[t.status]||esc(t.status))).join('；'):['sending','done','failed_delivery'].includes(w.status)?'已生成答复':statusName[w.status]||esc(w.status);
  const receipt=(w.receipts||[]).map(r=>`<span>${({roger:'👌 收到',active:'奋斗 · 运行',done:'🎉 完成'})[r.stage]}：${r.uncertain?'需核实':r.unavailable?'暂不可用':r.total&&r.sent===r.total?'表情已核验':r.pending?'等待贴表情':r.abandoned?'已放弃':'未生成'}</span>`).join('');
  const review=w.canCheckExecution?`<button class="secondary" data-check-execution="${esc(w.id)}">核实执行结果</button>`:'';
  return `<article class="work-card focus-work-card" data-operation="${esc(w.id)}"><div class="work-head"><div class="work-title"><div class="work-kicker">${w.kind==='control'?'命令回执':'任务 '+esc(w.number||'待登记')}${w.archived?' · 已归档':''}</div><strong>${esc(w.title)}</strong></div><span class="pill ${issue?'error':''}">${statusName[w.status]||esc(w.status)}</span></div>
    <p class="work-detail">${esc(issue?.text||w.phase||statusName[w.status]||'处理记录已保存')}</p>${issue?`<div class="focus-issue"><p>${esc(issue.next)}</p><div class="button-row">${review}<button class="secondary" data-review-kind="task" data-review-id="${esc(w.id)}">查看发送与核实明细</button>${(w.links||[]).map(l=>ui.chatLink(l.url,l.label)).join('')}</div></div>`:''}
    ${ui.renderVisuals(w)}<dl class="focus-delivery"><div><dt>执行结果</dt><dd>${execution}</dd></div><div><dt>文字发送</dt><dd>${replies.length?`助手端已发出 ${sent} / ${replies.length} 段`:'尚未生成'}</dd></div><div><dt>接收方确认</dt><dd>${confirmed?`用户已确认收到 ${confirmed} / ${replies.length} 段`:'尚无用户确认记录'}</dd></div></dl>
    <div class="focus-receipts" aria-label="表情回执">${receipt}</div><p class="hint focus-evidence">助手端发送记录不代表接收方已收到。表情回执独立核验。</p>
    <details class="focus-technical" data-fold-key="focus-record:${esc(w.id)}"><summary>处理与调度记录</summary><p>${esc(w.detail)}</p>${targets.map(t=>`<p>${esc(t.alias)}：${esc(t.result||statusName[t.status]||t.status)}</p>`).join('')}${ui.renderRetries(w)}${(w.receipts||[]).flatMap(r=>r.errors||[]).map(e=>`<pre>${esc(e)}</pre>`).join('')}</details>
    ${ui.renderReplyControls('task',w.id,w.deliveryControls)}<div class="card-actions">${ui.archiveButton('task',w)}${!issue?review:''}${!issue?(w.links||[]).map(l=>ui.chatLink(l.url,l.label)).join(''):''}</div></article>`;
}
export function renderFocus(state){
  const r=state.runtime,c=state.config;
  const inbox=state.inboxHealth;
  $('focusAgentCount').textContent=r.processing||inbox?.classifying?'1':'0';
  $('focusProjectCount').textContent=state.counts.runningTasks;
  $('focusQueuedCount').textContent=state.counts.queuedTasks;
  $('taskCount').textContent=`项目执行中 ${state.counts.runningTasks} · 项目排队 ${state.counts.queuedTasks}`;
  $('focusKnowledgeCount').textContent=state.counts.knowledge;
  const ready=r.browserLoggedIn&&c.owner&&r.codex&&r.auth?.status==='ready'&&r.asrReady;
  $('focusConnections').classList.toggle('needs-setup',!ready);
  $('focusConnectionSummary').textContent=ready?'账号、Agent 与转写均已就绪':'有组件需要准备 · 展开查看';
  // Keep setup errors visible; preserve the user's explicit fold choice otherwise.
  if(!ready)$('focusConnections').open=true;
  const operations=(state.operations||state.work||[]).filter(w=>!w.archived&&w.kind!=='control');
  const active=operations.find(w=>w.id===r.visualProgress?.operationId)||operations.find(w=>w.status==='running')||operations.find(w=>['sending','queued','stopping'].includes(w.status));
  const current=active||(state.work||[]).find(w=>!w.archived&&w.kind!=='control'&&taskIssue(w));
  const card=(state.work||[]).find(w=>w.id===current?.id)||current;
  const need=current?.needId?(state.conversations?.needs||[]).find(n=>n.id===current.needId)|| (state.conversations?.current?.id===current.needId?state.conversations.current:null):state.conversations?.current;
  if(current){$('currentNeedTitle').textContent=current.title;$('currentNeedSummary').textContent=(need?'需求 '+need.number+' · '+need.title+'。':'')+'本轮任务 '+(current.number||'待登记')+'。';}
  const issue=card&&taskIssue(card);
  $('focusStep').textContent=(issue?statusName[current.status]:current?.phase)||statusName[current?.status]||(r.processing?'正在处理视频或指令':'等待新的指令');
  $('focusStepDetail').textContent=issue?.text||(r.visualProgress?`连续视觉记录已保存 ${r.visualProgress.completed} / ${r.visualProgress.total||'待确认'} 段。`:current?statusName[current.status]||'处理中':'可以在手机会话中分享视频或提出需求。');
  const pendingArchive=(state.conversations?.needs||[]).filter(n=>n.archiveState&&n.archiveState!=='done');
  if(!active&&inbox?.classifying){
    $('focusStep').textContent='正在判断消息类型';
    $('focusStepDetail').textContent='普通问题会直接回答，具体需求会登记为任务。';
  }else if(!active&&inbox?.retrying){
    $('focusStep').textContent='等待重新判断消息';
    $('focusStepDetail').textContent=`${inbox.retrying} 条消息已保留，助手将自动重试。`;
  }
  const attention=operations.filter(w=>['uncertain','failed_delivery','blocked','waiting_auth','waiting_route','failed'].includes(w.status));
  $('focusAction').textContent=!ready?'需要准备运行组件':issue?issue.next:pendingArchive.length?`${pendingArchive.length} 项归档尚未确认`:attention.length?`${attention.length} 项历史工作需要核实`:r.processing?'当前无需操作，正在处理':'当前无需操作';
  updateHTML($('focusActions'),!ready?'<a class="panel-link" href="#settings/runtime">检查运行组件 ↗</a>':issue&&card?(card.status==='failed_delivery'?`<button class="secondary" data-review-kind="task" data-review-id="${esc(card.id)}">查看发送与核实明细</button>`:card.canCheckExecution?`<button class="secondary" data-check-execution="${esc(card.id)}">核实执行结果</button>`:'<a class="panel-link" href="#workPanel">查看任务与原会话 ↓</a>'):attention.length?'<a class="panel-link" href="#workPanel">查看需要处理的任务 ↓</a>':pendingArchive.length?'<button class="secondary" data-focus-needs>查看归档记录</button>':'<a class="panel-link" href="#workPanel">查看任务记录 ↓</a>');
}
function resultHTML(item){
  const taskLinks=(item.tasks||[]).map(t=>`<button class="secondary" data-history-replies="task" data-history-id="${esc(t.id)}">任务 ${esc(t.number)} 原回复</button>`).join('');
  const videos=(item.videos||[]).map(v=>`<div class="focus-video-ref"><strong>${esc(v.title)}</strong><div class="button-row">${/^\d{5,32}$/.test(v.id)?`<a class="panel-link" target="_blank" rel="noopener noreferrer" href="https://www.douyin.com/video/${esc(v.id)}">原视频 ↗</a>`:''}<button class="secondary" data-note="${esc(v.id)}">学习笔记</button><button class="secondary" data-visual="${esc(v.id)}">连续画面</button></div></div>`).join('');
  const issue=item.kind==='task'&&taskIssue(item);
  return `<article class="item focus-search-result"><small>${kindName[item.kind]} ${esc(item.number||'')} · ${item.archived?'已归档':'当前显示'}</small><strong>${esc(item.title)}</strong><p>${esc(issue?.text||item.summary)}</p>${issue?`<p>${esc(issue.next)}</p><details><summary>技术详情</summary><pre>${esc(item.summary)}</pre></details>`:''}${archiveIssue(item)}<div class="button-row">${item.kind==='need'?`<button class="secondary" data-history-replies="need" data-history-id="${esc(item.id)}">需求原记录</button>`:''}${taskLinks}<button class="secondary" data-review-kind="${item.kind==='need'?'need':'task'}" data-review-id="${esc(item.id)}" ${item.kind==='knowledge'?'hidden':''}>核实明细</button></div>${videos}</article>`;
}
export function initFocus(api){
  const dialog=$('historyReplyDialog');configureDialog(dialog,{kind:'reader'});
  $('closeHistoryReply').addEventListener('click',()=>dialog.close());
  for(const form of document.querySelectorAll('[data-history-form]')){
    const key=form.dataset.historyForm,status=$(key+'Status'),results=$(key+'Results');let revision=0,lastQuery='',page=0;
    async function search(offset=0){
      const ticket=++revision,query=new URLSearchParams(new FormData(form));query.set('offset',offset);
      if(!query.get('q').trim()){status.textContent='请输入关键词、需求编号或任务编号。';updateHTML(results,'');return;}
      status.textContent='正在搜索全部保存记录…';
      try{const data=await api('history/search?'+query);if(ticket!==revision)return;lastQuery=query.toString();page=offset;
        status.textContent=data.total?`找到 ${data.total} 条 · 显示 ${offset+1}–${offset+data.items.length} 条 · ${form.elements.scope.selectedOptions[0].textContent}`:'没有匹配记录，可更换关键词或范围。';
        updateHTML(results,data.items.map(resultHTML).join('')+(data.total>data.limit?`<div class="button-row"><button data-history-page="prev" ${offset===0?'disabled':''}>上一页</button><button data-history-page="next" ${offset+data.items.length>=data.total?'disabled':''}>下一页</button></div>`:''));
      }catch(e){if(ticket===revision){status.textContent='搜索未完成：'+e.message+'。输入已保留，可重新搜索。';updateHTML(results,'');}}
    }
    form.addEventListener('submit',e=>{e.preventDefault();search();});
    form.addEventListener('input',()=>{revision++;page=0;if(lastQuery){status.textContent='条件已更改，请按搜索更新结果。';updateHTML(results,'');}});
    results.addEventListener('click',e=>{const pageButton=e.target.closest('[data-history-page]');if(pageButton)search(page+(pageButton.dataset.historyPage==='next'?20:-20));});
  }
  document.addEventListener('click',async e=>{
    const control=e.target.closest('button');if(!control)return;
    if(control.hasAttribute('data-focus-review'))$('reviewAllDeliveries').click();
    if(control.hasAttribute('data-focus-needs')){const detail=document.querySelector('.need-directory');detail.open=true;detail.dispatchEvent(new Event('toggle'));detail.scrollIntoView({block:'start'});detail.querySelector('summary').focus();}
    if(control.dataset.historyReplies){
      dialog.showModal();$('historyReplyHeading').textContent='原记录';$('historyReplyContent').textContent='正在读取…';
      try{const data=await api('history/replies?'+new URLSearchParams({kind:control.dataset.historyReplies,id:control.dataset.historyId}));$('historyReplyHeading').textContent=data.title;updateHTML($('historyReplyContent'),data.rows.map(r=>`<article class="focus-original">${r.input?`<h3>用户原话</h3><pre>${esc(r.input)}</pre>`:''}<h3>原回复</h3><pre>${esc(r.body||'尚无原回复记录')}</pre><small>原始状态：${esc(r.status)}</small></article>`).join('')||'<p>没有已保存的原回复。</p>');}catch(e){$('historyReplyContent').textContent='读取失败：'+e.message;}
    }
  });
}
