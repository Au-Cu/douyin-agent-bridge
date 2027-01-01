import {GroupInterests} from './group-interests.mjs';
import {createHash} from 'node:crypto';
const hour=3600000, day=24*hour;
const fingerprint=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0,24);
export const tracks=[
 ['人工智能与 Agent',/人工智能|大模型|智能体|\b(?:ai|gpt|agent|codex|llm)\b/i],
 ['金融市场与资产配置',/金融|资产配置|股票|指数基金|债券|ETF/i],
 ['量化与机器学习',/量化|回测|机器学习|深度学习|因子投资/],
 ['产品与交互设计',/交互设计|界面设计|用户体验|[Uu][IXix]\s*设计|产品设计/],
 ['软件工程',/编程|软件开发|自动化测试|开源项目|GitHub|JavaScript|Python/i]
];
export function initAttention(db){
 new GroupInterests({db});
 db.exec(`CREATE TABLE IF NOT EXISTS topic_manual(topic TEXT PRIMARY KEY,expires INTEGER); CREATE TABLE IF NOT EXISTS attention_seen(scope TEXT,id TEXT,at INTEGER,PRIMARY KEY(scope,id));`);
}
export function attention(db,runtime,now=Date.now()){
 const rows=(sql,...args)=>db.prepare(sql).all(...args);
 const config=JSON.parse(db.prepare("SELECT value FROM app_settings WHERE key='config'").get()?.value||'{}');
 const seen=rows('SELECT scope,id FROM attention_seen WHERE at>=?',now-90*day);
 const read=new Set(seen.filter(x=>x.scope==='ui').map(x=>x.id));
 const reported=new Set(seen.filter(x=>x.scope==='dot').map(x=>x.id));
 const items=[];
 function add(priority,kind,title,detail,identity,extra={}){
   const id=fingerprint([kind,identity]);
   items.push({id,priority,kind,title,detail,read:read.has(id),reported:reported.has(id),...extra});
 }
 if(!runtime.listening||!runtime.authenticated||runtime.adapter!=='ready')
   add(1,'health','检查助手连接','请到运行维护核对监听、抖音登录和模型认证',[runtime.listening,runtime.authenticated,runtime.adapter,Math.floor(now/day)]);
 const ops=rows(`SELECT o.id,o.number,o.status,o.title,o.changed,o.thread,o.turn,o.phase
 FROM operations o LEFT JOIN archive_records a ON a.id=o.id AND a.kind='task'
 WHERE coalesce(a.archived,0)=0 AND o.status IN ('running','waiting','blocked','uncertain','failed') ORDER BY o.changed DESC`);
 for(const o of ops){
   const state=runtime.turns?.get(o.thread+'|'+o.turn);
   const native=state&&now-state.at<=120000?state.state:'unknown';
   const key=[o.id,o.status,o.changed,native];
   const info={number:o.number,native,changed:o.changed};
   if(o.status==='running'&&now-o.changed>=hour/2)
     add(1,'stall','任务 '+o.number+' · 超过 30 分钟未更新',o.phase||'核对原回合进度',key,info);
   if(['waiting','blocked','uncertain'].includes(o.status))
     add(1,'decision','任务 '+o.number+' · '+({waiting:'等待决定',blocked:'受阻',uncertain:'结果待核实'})[o.status],o.title,key,info);
 }
 const failures=ops.filter(o=>o.status==='failed'&&o.changed>=now-day);
 if(failures.length>=2)add(1,'failures','一天内多次失败',failures.length+' 项，检查共同原因',failures.map(x=>x.id),{numbers:failures.slice(0,10).map(o=>o.number)});
 for(const t of rows(`SELECT t.id,t.alias,o.number,o.changed FROM tasks t JOIN operations o ON o.id=json_extract(t.context,'$.operationId')
 LEFT JOIN archive_records a ON a.id=o.id AND a.kind='task'
 WHERE t.status='done' AND coalesce(a.archived,0)=0 AND o.changed BETWEEN ? AND ?`,now-30*day,now-day))
   add(2,'review','任务 '+t.number+' · 验收状态未知',t.alias+' · 请核对执行结果和测试证据',t.id,{number:t.number});
 for(const r of rows(`SELECT kind,status,count(*) n,max(created) latest FROM outbox
 WHERE status IN ('held','uncertain') OR (status IN ('pending','sending') AND created<=?) GROUP BY kind,status`,now-hour/4))
   add(r.status==='uncertain'?1:2,'delivery','投递待核对',({text:'文字',progress_reaction:'进度表情',video_ack:'视频回执'}[r.kind]||'其他回执')+' · '+({pending:'等待发送',sending:'发送中',held:'已暂存',uncertain:'结果未知'}[r.status]||'待核实')+' · '+r.n+' 条，先查原聊天',[r.kind,r.status,r.latest,r.n]);
 const errors=db.prepare("SELECT count(*) n,max(id) last FROM events WHERE created>=? AND level='error'").get(now-day);
 if(errors.n)add(errors.n>=3?1:2,'errors','最近一天运行错误',errors.n+' 条，请检查运行日志',errors.last);
 const library=rows(`SELECT k.id,k.title,k.created,substr(k.summary,1,400) summary FROM knowledge k
 LEFT JOIN archive_records a ON a.kind='knowledge' AND a.id=k.id
 WHERE coalesce(a.archived,0)=0 ORDER BY k.created DESC,k.id`);
 for(const v of library.filter(v=>v.created>=now-day))add(3,'learned','新学习 · '+v.title,'纳入日报',v.id,{videos:[v.id]});
 for(const [topic,pattern] of tracks){
   const all=library.filter(v=>pattern.test(v.title+' '+(v.summary||'')));
   const fresh=all.filter(v=>v.created>=now-7*day);
   if(!fresh.length)continue;
   const related=all.slice(fresh.length,fresh.length+4);
   add(fresh.length>=3?2:3,'research',topic,'近七天 '+fresh.length+' 条，关联往期 '+related.length+' 条。比较重复观点、分歧和应用条件',[topic,fresh.map(v=>v.id)],{videos:fresh.slice(0,6).map(v=>v.id),related:related.map(v=>v.id)});
 }
 const topics=new Set();
 for(const [i,c] of (config.aiChats||[]).entries()){
   if(!c.enabled||c.type!=='group'||!c.videoRecommendations||!c.videoRecommendationsSince||!runtime.visibleGroups?.has(c.chatKey))continue;
   for(const t of rows(`SELECT topic,count(DISTINCT CASE WHEN observed>=? THEN video END) recent,
    count(DISTINCT CASE WHEN observed<? THEN video END) previous FROM group_interest_samples
    WHERE account=? AND peer=? AND observed BETWEEN ? AND ? GROUP BY topic`,now-7*day,now-7*day,c.selfUid,c.chatKey,Math.max(c.videoRecommendationsSince,now-14*day),now)){
     topics.add(t.topic);
     if(t.recent>=2&&t.recent>=t.previous+2)add(2,'trend','群 '+(i+1)+' · '+t.topic,'近七天 '+t.recent+' 条，前七天 '+t.previous+' 条'+(c.videoRecommendationsSince>now-14*day?'（观察期不足）':''),[c.chatKey,c.selfUid,t]);
   }
 }
 const advice=rows('SELECT a.*,c.video FROM topic_advice a LEFT JOIN topic_candidate c ON c.topic=a.topic AND c.expires>? WHERE a.expires>?',now,now).filter(a=>topics.has(a.topic));
 return {enabled:config.dotWatch!==false,tracks:tracks.map(t=>t[0]),topics:[...topics],advice,items:items.sort((a,b)=>a.priority-b.priority)};
}
export function updateAttention(store,runtime,body,now=Date.now()){
 const db=store.db;
 if(body.action==='toggle'&&typeof body.enabled==='boolean'){
   store.saveConfig({dotWatch:body.enabled});
   if(!body.enabled)db.exec('DELETE FROM topic_advice; DELETE FROM topic_candidate; DELETE FROM topic_manual');
   return {enabled:body.enabled};
 }
 const state=attention(db,runtime,now);
 if(body.action==='advice'&&state.enabled&&state.topics.includes(body.topic)&&['prefer','skip','normal'].includes(body.choice)){
   if(body.source==='dot'&&db.prepare("SELECT 1 FROM topic_manual WHERE topic=? AND expires>?").get(body.topic,now))throw Error('该主题已由本人设置，保留手动选择');
   if(body.video!==undefined&&(!/^\d{12,24}$/.test(body.video)||typeof body.video!=='string'||body.choice!=='prefer'))throw Error('候选视频编号无效');
   if(body.source!=='dot')db.prepare('INSERT OR REPLACE INTO topic_manual VALUES(?,?)').run(body.topic,now+day);
   db.prepare('DELETE FROM topic_candidate WHERE topic=?').run(body.topic);
   if(body.video)db.prepare('INSERT OR REPLACE INTO topic_candidate VALUES(?,?,?)').run(body.topic,body.video,now+day);
   db.prepare('INSERT OR REPLACE INTO topic_advice VALUES (?,?,?)').run(body.topic,body.choice,now+day);
   return {saved:true};
 }
 if(['ui','dot'].includes(body.action)&&(body.action==='ui'||state.enabled)&&Array.isArray(body.ids)&&body.ids.length<=100){
   const valid=new Set(state.items.map(i=>i.id));
   if(!body.ids.every(id=>valid.has(id)))throw Error('提醒已有变化，请刷新');
   db.prepare('DELETE FROM attention_seen WHERE at<?').run(now-90*day);
   const ack=db.prepare('INSERT OR REPLACE INTO attention_seen VALUES (?,?,?)');
   for(const id of body.ids)ack.run(body.action,id,now);
   return {count:body.ids.length};
 }
 throw Error('提醒已暂停或参数无效');
}
