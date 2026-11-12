// Local-console, read-only search over personal needs, learning and project work.
// Ordinary chat messages, credentials and filesystem paths are never indexed here.
const entries = `WITH entries AS (
  SELECT 'need' kind,n.id,CAST(n.number AS TEXT) number,n.title,
    n.memory summary,n.updated updated,n.id needId,'' videoId,'' operationId,'' status,
    n.title||' '||n.memory||' '||COALESCE((SELECT group_concat(owner_text||' '||reply,' ') FROM need_turns WHERE need_id=n.id),'') searchText
    FROM needs n
  UNION ALL
  SELECT 'knowledge',k.id,'',k.title,k.summary,k.created,'',k.id,'','',
    k.title||' '||COALESCE(k.summary,'')||' '||COALESCE(k.transcript,'') FROM knowledge k
  UNION ALL
  SELECT 'task',o.id,CAST(o.number AS TEXT),COALESCE(o.title,'未命名任务'),o.detail,o.created,COALESCE(NULLIF(o.need_id,''),p.need_id,''),'',o.id,o.status,
    COALESCE(o.title,'')||' '||o.request||' '||o.detail||' '||COALESCE((SELECT group_concat(body,' ') FROM outbox WHERE kind='text' AND json_extract(payload,'$.operationId')=o.id),'')
    FROM operations o LEFT JOIN operations p ON p.id=o.parent WHERE o.status<>'merged' AND o.kind<>'control'
), visible AS (SELECT e.*,COALESCE(a.archived,0) archived,COALESCE(a.state,'done') archiveState,COALESCE(a.error,'') archiveError
  FROM entries e LEFT JOIN archive_records a ON a.kind=e.kind AND a.id=e.id)
`;
const parse = raw => {
  const q=String(raw||'').normalize('NFKC').trim().toLowerCase();
  if(q.length>120)throw new Error('搜索词最多 120 个字符');
  const numbered=q.match(/^(需求|任务)\s*#?\s*(\d+(?:-\d+)?)$/);
  return {q,number:numbered?.[2]||(/^#?\d+(?:-\d+)?$/.test(q)?q.replace(/^#/,''):''),kind:numbered?.[1]==='需求'?'need':numbered?'task':''};
};
export function searchHistory(store,{q='',kind='all',scope='all',offset=0,limit=20}={}){
  const query=parse(q);
  if(!['all','need','knowledge','task'].includes(kind)||!['all','current','archived'].includes(scope))throw new Error('未知搜索范围');
  offset=Math.max(0,Math.min(100000,Number(offset)||0));limit=Math.max(1,Math.min(50,Number(limit)||20));
  offset=Math.floor(offset);limit=Math.floor(limit);
  if(!query.q)return {items:[],total:0,offset,limit};
  const where=`WHERE (?='all' OR kind=?) AND (?='all' OR archived=?) AND (?='' OR kind=?)
    AND (CASE WHEN ?<>'' THEN number=? OR id=? ELSE instr(lower(searchText),?)>0 OR instr(lower(id),?)>0 END)`;
  const args=[kind,kind,scope,Number(scope==='archived'),query.kind,query.kind,query.number,query.number,query.q,query.q,query.q];
  const total=store.db.prepare(entries+'SELECT COUNT(*) total FROM visible '+where).get(...args).total;
  const rows=store.db.prepare(entries+'SELECT * FROM visible '+where+' ORDER BY updated DESC,kind,id LIMIT ? OFFSET ?').all(...args,limit,offset);
  const videos=needId=>store.db.prepare('SELECT k.id,k.title FROM knowledge k JOIN need_assets a ON a.video_id=k.id WHERE a.need_id=? ORDER BY k.created DESC').all(needId);
  const operationsForNeed=store.db.prepare("SELECT id,number,title FROM operations WHERE need_id=? AND kind<>'control' AND status<>'merged' ORDER BY created DESC");
  return {total,offset,limit,items:rows.map(({searchText,...r})=>{
    if(r.kind==='need'){try{const m=JSON.parse(r.summary);r.summary=[m.goal,m.progress,...(m.pending||[])].filter(Boolean).join('\n');}catch{r.summary='';}}
    r.summary=String(r.summary||'').slice(0,300);
    r.videos=r.videoId?[{id:r.videoId,title:r.title}]:r.needId?videos(r.needId):[];
    if(r.kind==='task'){
      const direct=store.db.prepare("SELECT DISTINCT k.id,k.title FROM operation_messages om JOIN messages m ON m.id=om.message_id JOIN knowledge k ON k.id=json_extract(m.body,'$.awemeId') WHERE (om.operation_id=? OR om.operation_id=(SELECT parent FROM operations WHERE id=?)) AND m.kind='video' AND json_valid(m.body)").all(r.id,r.id);
      r.videos=[...new Map([...direct,...r.videos].map(v=>[v.id,v])).values()];
    }
    if(r.kind==='knowledge')r.needs=store.db.prepare('SELECT n.id,n.number,n.title FROM needs n JOIN need_assets a ON a.need_id=n.id WHERE a.video_id=?').all(r.id);
    r.tasks=r.operationId?[{id:r.id,number:r.number,title:r.title}]:r.needId?operationsForNeed.all(r.needId):
      r.kind==='knowledge'?store.db.prepare("SELECT DISTINCT o.id,o.number,o.title FROM operations o JOIN need_assets a ON a.need_id=o.need_id WHERE a.video_id=? AND o.kind<>'control' AND o.status<>'merged'").all(r.id):[];
    return r;
  })};
}
export function historyReplies(store,{kind,id}){
  if(kind==='task')return {title:'任务原回复',rows:store.db.prepare("SELECT id,body,status,created FROM outbox WHERE kind='text' AND json_extract(payload,'$.operationId')=? ORDER BY created,rowid").all(String(id))};
  if(kind==='need')return {title:'需求原记录',rows:store.db.prepare("SELECT message_id id,owner_text input,reply body,status,created FROM need_turns WHERE need_id=? ORDER BY created").all(String(id))};
  throw new Error('请选择需求或任务原记录');
}
