const $=s=>document.querySelector(s);
const pages={
 inbox:['收件箱','查看本机处理进度。个人任务请在原生界面继续。','','#unsent','核实回复'],
 unsent:['回复核实','结果不明时，先核对原聊天。表情和文字分别记录。','','/?ui=modern&review=all#workbench','人工核实'],
 videos:['视频','按标题、口播、摘要或视频编号搜索。','搜索已学视频','/?ui=modern#library','全部资料'],
 history:['知识库','按需求编号查看最近 30 次问答。','输入需求编号','#videos','查找视频'],
 note:['学习笔记','仅显示本机保存的笔记。','','#videos','返回视频'],
 trends:['群聊管理','已开启推荐的群，近七天与前七天的不同视频数。群序号按当前会话配置排列。','','/?ui=modern#chats','管理会话'],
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
 const res=await fetch('/api/assistant?tool='+tool+'&q='+encodeURIComponent(input.hidden?arg||'':input.value));
 const data=await res.json();if(id!==revision)return;
 if(!res.ok)throw Error(data.error);
 $('#result').replaceChildren();
 if(tool==='health'){
 card(data.listening?'已开启监听':'监听关闭','抖音连接 '+data.adapter+' · Codex '+(data.authenticated?'已认证':'待检查')+' · 共享连接'+(data.shared?'已建立':'未建立'),[['核对回执','#unsent']]);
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
 if(tool==='trends')card('群 '+r.group+' · '+r.topic,r.recent+' 条 · 前期 '+r.previous+' 条'+(r.completeWindow?'':' · 观察期不足'));
 if(tool==='inbox'||tool==='unsent')card(r.title||label(r.kind),[date,label(r.status),r.phase,r.excerpt].filter(Boolean).join(' · '));
 }
 if(!data.length)$('#result').textContent='当前范围没有匹配记录';
 }catch(e){if(id===revision)$('#result').textContent=e.message}
}
$('form').onsubmit=e=>{e.preventDefault();render()};
window.onhashchange=()=>render(true);render(true);
