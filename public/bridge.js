const $=s=>document.querySelector(s);
const pages={
 attention:['主动提醒','按重要程度排列。标为已读不会提交任务、重发消息或确认验收。','','#health','运行维护'],
 inbox:['收件箱','查看本机处理进度。个人任务请在原生界面继续。','','#unsent','核实回复'],
 unsent:['回复核实','结果不明时，先核对原聊天。表情和文字分别记录。','','/?ui=modern&review=all#workbench','人工核实'],
 videos:['视频','按标题、口播、摘要或视频编号搜索。','搜索已学视频','/?ui=modern#library','全部资料'],
 history:['知识库','按需求编号查看最近 30 次问答。','输入需求编号','#videos','查找视频'],
 note:['学习笔记','仅显示本机保存的笔记。','','#videos','返回视频'],
 trends:['群聊管理','群名随已核验会话更新。推荐主题按最近七天和前七天的视频数比较。','','/?ui=modern#chats','管理会话'],
 health:['运行维护','共享连接仅供旧版派发使用。','','/?ui=modern#settings','系统设置']
};
const labels={held:'已暂存',uncertain:'待核实',unavailable:'不可用',failed:'失败',queued:'排队中',blocked:'受阻',done:'已完成',running:'执行中',waiting:'等待中',text:'文字',progress_reaction:'表情',video_ack:'视频回执',sent:'已发送'};
const label=x=>labels[x]||x||'';
let revision=0;
function card(title,body,links=[]){
 const el=document.createElement('article'),b=document.createElement('strong');
 b.textContent=title;el.append(b,'\n'+body);
 if(links.length)el.append('\n');
 for(const [text,href] of links){const a=document.createElement('a');a.href=href;a.textContent=text;el.append(a)}
 $('#result').append(el);return el;
}
function videoCard(r,el){
 const button=document.createElement('button');
 const hint=document.createElement('span');hint.setAttribute('role','status');
 const update=()=>{button.textContent=r.archived?'恢复资料':'归档资料'};
 update();el.append(button,hint);
 button.onclick=async()=>{
   button.disabled=true;
   try{
     const res=await fetch('/api/archive',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:'knowledge',id:r.id,archived:!r.archived})});
     const result=await res.json();
     if(!res.ok||result.id!==r.id||result.archived!==!r.archived)throw Error(result.error||'归档状态未确认，请刷新核对');
     r.archived=result.archived;update();
     el.childNodes[1].textContent='\n'+(r.archived?'已归档 · ':'')+new Date(r.created).toLocaleString()+'\n'+(r.summary||'');
     hint.textContent=r.archived?' 已归档':' 已恢复';
     button.disabled=false;
   }catch{hint.textContent=' 操作结果未确认，请刷新核对'}
 };
}
async function render(reset=false){
 const id=++revision,[key,arg]=location.hash.slice(1).split('/');
 const tool=Object.hasOwn(pages,key)?key:'inbox';
 const [name,hint,placeholder,url,action]=pages[tool],input=$('input');
 if(reset)input.value=tool==='history'&&/^\d+$/.test(arg)?arg:'';
 $('h1').textContent=name;$('#hint').textContent=hint;input.hidden=!placeholder;input.placeholder=placeholder;
 $('button').textContent=placeholder?'查询':'刷新';$('#more').href=url;$('#more').textContent=action;
 for(const a of document.querySelectorAll('nav a'))a.toggleAttribute('aria-current',a.hash==='#'+tool);
 $('#result').textContent='正在读取…';
 try{
 const res=await fetch('/api/assistant?tool='+(tool==='trends'?'groups':tool)+'&q='+encodeURIComponent(input.hidden?arg||'':input.value));
 const data=await res.json();if(id!==revision)return;
 if(!res.ok)throw Error(data.error);
 $('#result').replaceChildren();
 if(tool==='attention'){
   function button(el,title,body){
     const b=document.createElement('button');b.textContent=title;el.append(b);
     b.onclick=async()=>{
       b.disabled=true;
       try{
         const r=await fetch('/api/attention',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
         if(!r.ok)throw Error('操作未确认，请刷新检查');
         if(location.hash==='#attention')await render();
       }catch(e){b.textContent=e.message;}
     };
   }
   const unread=data.items.filter(i=>!i.read);
   const info=card(unread.length+' 条未读 · '+(data.enabled?'允许 Dot 巡检':'Dot 巡检已暂停'),'开关控制本机增量查询与选题建议。定时任务请在 Dot 中管理。');
   button(info,data.enabled?'暂停巡检':'允许巡检',{action:'toggle',enabled:!data.enabled});
   if(data.enabled&&data.topics.length){
     const group=card('公开选题 · 全局偏好','只调整已有推荐的选题，24 小时后失效。不会立即发送。');
     for(const topic of data.topics){
       const line=document.createElement('div');
       const suggestion=data.advice.find(x=>x.topic===topic);
       const choice=suggestion?.choice;
       line.textContent=topic+' · '+({prefer:'优先',skip:'跳过'}[choice]||'常规');
       if(suggestion?.video){
         const link=document.createElement('a');
         link.href='https://www.douyin.com/video/'+suggestion.video;
         link.textContent=' 查看候选视频';link.target='_blank';link.rel='noopener noreferrer';line.append(link);
       }
       group.append(line);
       for(const [key,text] of [['prefer','优先'],['skip','跳过'],['normal','恢复']])button(line,text,{action:'advice',topic,choice:key});
     }
   }
   for(const item of [...unread,...data.items.filter(i=>i.read)]){
     const links=item.videos?[...item.videos,...(item.related||[])].map((v,i)=>[(i<item.videos.length?'新笔记 ':'往期 ')+(i+1),'#note/'+v]):
       item.kind==='trend'?[['群聊管理','#trends']]:item.kind==='delivery'?[['核实回复','#unsent']]:item.number?[['查看任务','/?ui=modern#workbench']]:[['运行维护','#health']];
     const el=card((item.read?'已读':['','优先处理','跟进','日报'][item.priority])+' · '+item.title,item.detail,links);
     if(!item.read)button(el,'标为已读',{action:'ui',ids:[item.id]});
   }
   return;
 }
 if(tool==='health'){
 card(data.listening?'已开启监听':'监听关闭','抖音连接 '+data.adapter+' · Codex '+(data.authenticated?'已认证':'待检查')+' · 共享连接'+(data.shared?'已建立':'未建立'),[['核对回执','#unsent']]);
 for(const w of data.writerWaits||[])card('任务 '+w.number+' · 尚未提交',w.paused?'会话写入受阻，已暂停。请在原会话核实后再决定是否继续。':'正在等待会话空闲，下次检查 '+new Date(w.next_attempt).toLocaleTimeString(),[['查看任务','/?ui=modern#workbench']]);
 for(const r of data.unresolved)card(label(r.kind),label(r.status)+' · '+r.count);return;
 }
 if(tool==='note')return card(data.video,data.note+(data.truncated?'\n内容过长，已截取':''));
 for(const r of data){
 const date=r.created?new Date(r.created).toLocaleString():'';
 if(tool==='videos')videoCard(r,card(r.title,(r.archived?'已归档 · ':'')+date+'\n'+(r.summary||''),[['笔记','#note/'+r.id],['原视频','https://www.douyin.com/video/'+encodeURIComponent(r.id)]]));
 if(tool==='history'){const el=card('#'+r.number+' '+r.title,[date,r.question,r.reply].filter(Boolean).join('\n'),r.video?[['笔记','#note/'+r.video]]:r.question?[]:[['展开历史','#history/'+r.number]]);
 if(r.archived)el.prepend('已归档 · ');
 if(/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(r.thread)){
 const a=document.createElement('a');a.href='codex://threads/'+r.thread;a.textContent='在 Codex 打开';el.append(a);
 }
 }
 if(tool==='trends')card(r.name+' · '+(r.memberCount?r.memberCount+' 人':'人数待核实'),[(r.enabled?(r.paused?'已暂停':'已启用'):'未启用')+' · 每日推荐'+(r.recommend?'已开启':'已关闭'),...r.topics.map(t=>t.topic+' · '+t.recent+' 条 · 前期 '+t.previous+' 条'+(t.completeWindow?'':' · 观察期不足'))].join('\n'),[['群聊设置','/?ui=modern#chats/peer/'+encodeURIComponent(r.key)+'/settings']]);
 if(tool==='inbox'||tool==='unsent'){
 const native={active:'执行中',completed:'执行完成',failed:'失败',interrupted:'已中断',unknown:'未核实'};
 card(r.title||label(r.kind),[date,label(r.status),r.phase,r.excerpt,r.native&&'Codex 回合 '+native[r.native],r.nativeCheckedAt&&'核对于 '+new Date(r.nativeCheckedAt).toLocaleString()].filter(Boolean).join(' · '),r.link?[['在 Codex 打开',r.link]]:[]);
 }
 }
 if(!data.length)$('#result').textContent='当前范围没有匹配记录';
 }catch(e){if(id===revision)$('#result').textContent=e.message}
}
$('form').onsubmit=e=>{e.preventDefault();render()};
window.onhashchange=()=>render(true);render(true);
setInterval(()=>{
 if(!document.hidden&&['','#inbox','#health','#trends','#attention'].includes(location.hash)&&!$('#result').contains(document.activeElement)&&!window.getSelection()?.toString())render();
},30000);
