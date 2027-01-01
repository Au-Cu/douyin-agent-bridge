import {DatabaseSync} from 'node:sqlite';
import {join,resolve} from 'node:path';
import {resolveDataRoot} from '../src/data-root.mjs';
import {tools,queryAssistant} from '../src/assistant-tools.mjs';

const [tool,...args]=process.argv.slice(2);
const proactive=['pulse','reported','advice'].includes(tool);
if(!proactive&&tool!=='native'&&!tools.includes(tool)){
  console.error('node scripts/assistant.mjs '+[...tools,'native','pulse','reported','advice'].join('|')+' [关键词或编号]');
  process.exit(2);
}
const root=resolveDataRoot();
async function status(db){
  const config=JSON.parse(db.prepare("SELECT value FROM app_settings WHERE key='config'").get()?.value||'{}');
  const port=Number(process.env.BRIDGE_PORT||config.port||39361);
  const base='http://127.0.0.1:'+port;
  const get=(path,cookie='')=>fetch(base+path,{redirect:'error',signal:AbortSignal.timeout(1800),headers:{cookie}});
  try{
    const cookie=(await get('/')).headers.get('set-cookie')?.split(';')[0];
    if(!cookie?.startsWith('bridge_session='))return {service:'unknown'};
    const instance=await (await get('/api/instance',cookie)).json();
    if(instance.app!=='douyin-codex-bridge'||resolve(instance.dataRoot)!==resolve(root))return {service:'different instance'};
    if(proactive){
      if(tool==='pulse'){
        const res=await get('/api/assistant?tool=attention',cookie);
        if(!res.ok)throw Error();
        const state=await res.json();
        if(!state.enabled)return {live:{enabled:false}};
        return {live:{...state,items:state.items.filter(i=>!i.reported).slice(0,60)}};
      }
      const body=tool==='reported'?{action:'dot',ids:args}:{action:'advice',source:'dot',choice:args[0],topic:args[1],video:args[2]};
      const res=await fetch(base+'/api/attention',{method:'POST',headers:{cookie,origin:base,'content-type':'application/json'},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(5000)});
      return {live:await res.json()};
    }
    if(['inbox','projects','digest'].includes(tool)){
      const response=await get('/api/assistant?tool='+tool,cookie);
      if(response.ok)return {live:await response.json()};
    }
    const h=await (await get('/api/assistant?tool=health',cookie)).json();
    return {service:'online',adapter:h.adapter,listening:h.listening,authenticated:h.authenticated,shared:h.shared};
  }catch{return {service:'unreachable',port};}
}
let db;
try{
  db=new DatabaseSync(join(root,'bridge.sqlite'),{readOnly:true,timeout:2500});
  const runtime=proactive||['digest','health','inbox','projects'].includes(tool)?await status(db):{};
  if(proactive&&!runtime.live)throw Error('无法核验本机助手，请检查服务与版本，未确认写入');
  if(runtime.live?.error)throw Error(runtime.live.error);
  if(tool==='native'){
    const {CodexClient}=await import('../src/codex.mjs');
    const {nativeOverview}=await import('../src/native-overview.mjs');
    const client=new CodexClient({cwd:process.cwd(),preferDesktopCodex:true});
    try{console.log(JSON.stringify(await nativeOverview(client,db,args.join(' ').slice(0,100)),null,2));}
    finally{await client.close();}
  }else{
  db.exec('BEGIN');
  console.log(JSON.stringify(runtime.live??queryAssistant(db,root,tool,args.join(' '),runtime),null,2));
  }
}catch(e){
  console.error(e.code||'查询失败',e.code?'请检查本机 Bridge 数据目录和版本':e.message);
  process.exitCode=1;
}finally{db?.close();}
