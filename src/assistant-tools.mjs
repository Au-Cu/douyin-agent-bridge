import {resolve} from 'node:path';
import {realpathSync,readFileSync} from 'node:fs';

export const tools=['videos','history','note','health','unsent','trends','projects','digest','inbox'];
export function queryAssistant(db,root,tool,input='',runtime={},now=Date.now()){
  const q=String(input).trim().slice(0,160);
  const rows=(sql,...args)=>db.prepare(sql).all(...args);
  const query=(name,key='')=>queryAssistant(db,root,name,key,runtime,now);
  const observation=(thread,turn)=>{
    const item=runtime.turns?.get(thread+'|'+turn);
    return item?{native:now-item.at>120000?'unknown':item.state,nativeCheckedAt:item.at}:{};
  };
  const start=new Date(now); start.setHours(0,0,0,0);
  switch(tool){
    case 'videos':
      return rows(`SELECT k.id,k.title,k.created,coalesce(a.archived,0) archived,
        substr(k.summary,1,320) summary FROM knowledge k LEFT JOIN archive_records a
        ON a.kind='knowledge' AND a.id=k.id WHERE instr(lower(k.title||' '||coalesce(k.summary,' ')||' '||k.id),lower(?))
        OR (?<>'' AND instr(lower(k.transcript),lower(?))) ORDER BY k.created DESC LIMIT 40`,q,q,q);
    case 'history': {
      if(!q)return rows('SELECT n.number,n.title,n.thread,coalesce(a.archived,0) archived FROM needs n LEFT JOIN archive_records a ON a.kind=\'need\' AND a.id=n.id ORDER BY updated DESC LIMIT 60');
      const need=db.prepare('SELECT id,number,title FROM needs WHERE number=? OR id=? ORDER BY number=? DESC LIMIT 1').get(q,q,q);
      if(!need)return [];
      return rows(`SELECT n.number,n.title,t.created,t.status,substr(t.owner_text,1,1800) question,
        substr(t.reply,1,4000) reply,t.video_id video FROM needs n LEFT JOIN need_turns t ON n.id=t.need_id
        WHERE n.id=? ORDER BY t.created DESC LIMIT 30`,need.id);
    }
    case 'note': {
      if(!/^\d{12,24}$/.test(q)||!db.prepare('SELECT 1 FROM knowledge WHERE id=?').get(q))throw Error('请输入已学习的视频编号');
      const file=resolve(realpathSync(root),'knowledge',q,'note.md');
      if(realpathSync(file)!==file)throw Error('笔记路径异常');
      const note=readFileSync(file,'utf8');
      return {video:q,note:note.slice(0,48000),truncated:note.length>48000};
    }
    case 'health':
      return {service:'unknown',...runtime,turns:undefined,writerWaits:rows(`SELECT o.number,w.paused,w.attempts,w.next_attempt FROM task_waits w
        JOIN operations o ON o.id=w.operation_id WHERE o.submitted=0 AND w.attempts>0
        AND o.status NOT IN ('done','cancelled','failed') ORDER BY w.since LIMIT 40`),unresolved:rows("SELECT kind,status,count(*) count FROM outbox WHERE status NOT IN ('sent','superseded') GROUP BY kind,status")};
    case 'unsent':
      return rows(`SELECT kind,status,created,CASE WHEN kind='text' THEN substr(body,1,120) END excerpt
        FROM outbox WHERE status NOT IN ('sent','superseded') ORDER BY kind='text' DESC,status='uncertain' DESC,created DESC LIMIT 100`);
    case 'inbox':
      return rows(`SELECT o.number,o.kind,o.title,o.phase,o.status,o.changed,o.thread,o.turn FROM operations o
        LEFT JOIN archive_records a ON a.kind='task' AND a.id=o.id
        WHERE coalesce(a.archived,0)=0 AND o.status<>'merged' ORDER BY o.changed DESC LIMIT 40`).map(({thread,turn,...row})=>({
          ...row,link:/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(thread)?'codex://threads/'+thread:null,
          ...observation(thread,turn)
        }));
    case 'projects':
      return rows(`SELECT t.alias,t.status,t.thread,t.turn,t.created,o.number,o.phase,o.changed,o.title
        FROM tasks t LEFT JOIN operations o ON o.id=json_extract(t.context,'$.operationId')
        LEFT JOIN archive_records a ON a.kind='task' AND a.id=o.id
        WHERE coalesce(a.archived,0)=0 ORDER BY coalesce(o.changed,t.created) DESC LIMIT 60`)
        .map(({thread,turn,...r})=>({...r,...observation(thread,turn),link:/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(thread)?'codex://threads/'+thread:null}));
    case 'groups': {
      const cfg=JSON.parse(db.prepare("SELECT value FROM app_settings WHERE key='config'").get()?.value||'{}');
      const trends=query('trends');
      return (cfg.aiChats||[]).flatMap((c,i)=>c.type==='group'&&runtime.visibleGroups?.has(c.chatKey)?
        [{key:c.chatKey,name:c.displayName,memberCount:c.memberCount??null,enabled:c.enabled,recommend:c.videoRecommendations===true,paused:c.deliveryPaused===true,
          topics:trends.filter(t=>t.group===i+1)}]:[]);
    }
    case 'trends': {
      const config=JSON.parse(db.prepare("SELECT value FROM app_settings WHERE key='config'").get()?.value||'{}');
      const week=7*86400000;
      return (config.aiChats||[]).flatMap((c,i)=>{
        if(c.type!=='group'||!c.videoRecommendations||!c.videoRecommendationsSince)return [];
        return rows(`SELECT topic,count(DISTINCT CASE WHEN observed>=? THEN video END) recent,
          count(DISTINCT CASE WHEN observed<? THEN video END) previous FROM group_interest_samples
          WHERE account=? AND peer=? AND observed BETWEEN ? AND ? GROUP BY topic HAVING recent>0 ORDER BY recent DESC LIMIT 10`,
          now-week,now-week,c.selfUid,c.chatKey,Math.max(now-2*week,c.videoRecommendationsSince),now)
          .map(r=>({group:i+1,...r,completeWindow:c.videoRecommendationsSince<=now-2*week}));
      });
    }
    case 'digest': {
      const projects=query('projects');
      return {since:+start,learned:rows('SELECT id,title,substr(summary,1,360) summary FROM knowledge WHERE created>=? ORDER BY created DESC',+start),
        decisions:rows(`SELECT o.number,o.title,o.phase,o.status FROM operations o LEFT JOIN archive_records a ON a.kind='task' AND a.id=o.id
          WHERE coalesce(a.archived,0)=0 AND o.status IN ('waiting','blocked','uncertain') ORDER BY o.changed DESC LIMIT 30`),
        projects:projects.filter(t=>!['done','cancelled'].includes(t.status)),
        completedAcceptanceUnknown:projects.filter(t=>t.status==='done'),trends:query('trends'),health:query('health')};
    }
    default: throw Error('未知工具');
  }
}
