// Read snapshots only. Never resume a thread just to inspect it.
export async function nativeOverview(client,db,search=''){
  const targets=JSON.parse(db.prepare("SELECT value FROM app_settings WHERE key='config'").get()?.value||'{}').targets||[];
  const aliases=new Map(targets.filter(t=>client.threadUrl(t.id)).map(t=>[t.id,t.alias]));
  const threads=await client.threads(search);
  // The native list is paginated. A configured destination may be older than the first page.
  for(const [id,alias] of aliases){
    if(threads.some(t=>t.id===id)||!alias.toLowerCase().includes(search.toLowerCase()))continue;
    try{
      const {thread}=await client.request('thread/read',{threadId:id,includeTurns:false},4000);
      threads.push({id,name:alias,status:thread?.id===id?thread.status?.type:'unknown'});
    }catch{threads.push({id,name:alias,status:'unknown'});}
  }
  const known=db.prepare("SELECT turn,status FROM tasks WHERE thread=? ORDER BY created DESC LIMIT 1");
  const result=[];
  for(const t of threads){
    if(!t.id||!client.threadUrl(t.id))continue;
    const last=known.get(t.id);
    const entry={alias:aliases.get(t.id),name:t.name,link:client.threadUrl(t.id),activity:t.status||'unknown'};
    if(last){
      entry.bridgeStatus=last.status;
      entry.matchedTurn='unknown';
      if(last.turn&&['uncertain','running','waiting','submitted'].includes(last.status)){
        try{
          const snap=await client.request('thread/read',{threadId:t.id,includeTurns:true},5000);
          const turn=snap.thread?.id===t.id&&snap.thread?.turns?.find(x=>x.id===last.turn);
          if(turn?.status)entry.matchedTurn=turn.status;
        }catch{/* preserve uncertainty */}
      }
    }
    result.push(entry);
  }
  return result;
}
