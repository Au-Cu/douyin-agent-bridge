import {openLegacyDesktop} from '../src/desktop-shared-setup.mjs';
test('desktop launch uses fixed commands without relaunching console or claiming readiness',async t=>{
 const root=mkdtempSync(join(tmpdir(),'bridge 桌面 '));
 t.after(()=>rmSync(root,{recursive:true,force:true}));
 mkdirSync(join(root,'desktop-shared'));
 writeFileSync(join(root,'desktop-shared','connection.json'),'{}');
 for(const platform of ['win32','darwin']){
   const run=async(file,args,opts)=>{
     assert.equal(opts.env.BRIDGE_DATA_DIR,root);
     assert.equal(args.at(-1),platform==='win32'?'-NoOpen':'--no-open');
     await assert.rejects(openLegacyDesktop(root,{platform,run}),/正在打开/);
   };
   assert.deepEqual(await openLegacyDesktop(root,{platform,run}),{requested:true});
 }
});
import {Progress} from '../src/progress.mjs';
import {Needs} from '../src/needs.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../src/store.mjs';
import {GroupInterests} from '../src/group-interests.mjs';
import {queryAssistant} from '../src/assistant-tools.mjs';
import {nativeOverview} from '../src/native-overview.mjs';
import {CodexClient} from '../src/codex.mjs';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

test('assistant tools use existing private records without mutating, expose aggregates only',async t=>{
 const root=mkdtempSync(join(tmpdir(),'bridge-tools-')),s=new Store(root),db=s.db;
 t.after(()=>{s.close();rmSync(root,{recursive:true,force:true})});
 new Needs(s);new Progress({store:s,codex:{on(){}}});
 const interests=new GroupInterests(s),now=Date.now(),id='123456789012345';
 const chat={type:'group',selfUid:'99',chatKey:'private-peer',videoRecommendations:true,videoRecommendationsSince:now-1500000000};
 s.saveConfig({aiChats:[chat]});
 interests.observe(chat,[{direction:'in',conversation:chat.chatKey,sender:'123456',kind:'video',awemeId:id,title:'摄影',created:now}],now);
 db.prepare("INSERT INTO knowledge(id,title,summary,created) VALUES(?,'测试','摘要',?)").run(id,now);
 mkdirSync(join(root,'knowledge',id),{recursive:true});writeFileSync(join(root,'knowledge',id,'note.md'),'学习记录');
 const q=(name,key)=>queryAssistant(db,root,name,key,{},now);
 db.exec('PRAGMA query_only=ON');
 assert.equal(q('videos','摘要').length,1);assert.deepEqual(q('videos',"' OR 1=1"),[]);
 assert.equal(q('note',id).note,'学习记录');assert.throws(()=>q('note','../config.json'));
 assert.deepEqual(q('trends'),[{group:1,topic:'摄影',recent:1,previous:0,completeWindow:true}]);
 assert.equal(q('digest').learned.length,1);
 for(const tool of ['projects','history','inbox','unsent'])assert.deepEqual(q(tool),[]);
 assert.throws(()=>q('other'));
 db.exec('PRAGMA query_only=OFF');
 s.saveConfig({aiChats:[]});assert.deepEqual(q('trends'),[]);
 db.prepare("INSERT INTO tasks(id,thread,status,turn,created) VALUES('a','t','uncertain','exact',?)").run(now);
 const turns=new Map([['t|exact',{state:'completed',at:now}]]);
 const view=(time)=>queryAssistant(db,'','projects','',{turns},time)[0];
 assert.equal(view(now).native,'completed');
 assert.equal(view(now).status,'uncertain');
 assert.equal(view(now+120001).native,'unknown');
 assert.equal(view(now).turn,undefined);
 const client={threads:async()=>[{id:'t'}],threadUrl:()=> 'link',request:async method=>{
 assert.equal(method,'thread/read');return {thread:{id:'t',turns:[{id:'other',status:'completed'}]}}}};
 assert.equal((await nativeOverview(client,db))[0].matchedTurn,'unknown');
});
test('empty IDs never reach Codex',async()=>{
 const c=new CodexClient({cwd:process.cwd()});
 for(const method of ['thread/read','thread/resume','turn/start'])await assert.rejects(c.request(method,{threadId:' '}),{code:'CODEX_THREAD_REQUIRED'});
 assert.equal(c.pending.size,0);await c.close();
});
test('only explicitly created Bridge threads use local ownership across reconnects, no writer fallback',async()=>{
 const {DatabaseSync}=await import('node:sqlite');
 const {runtimeClients}=await import('../src/runtime-clients.mjs');
 const db=new DatabaseSync(':memory:');
 const create=()=>runtimeClients({store:{root:'fixture',config:{},db},cwd:process.cwd()});
 const a=create();
 a.personalLocalCodex.createCoordinator=async()=>'owned';
 assert.equal(await a.codex.createCoordinator([],false,{bridgeOwned:true}),'owned');
 const b=create();
 b.personalLocalCodex.run=async()=>{throw Error('active writer')};
 b.desktopCodex.run=async()=> 'desktop';
 await assert.rejects(b.codex.run('owned',[]),/active writer/);
 assert.equal(await b.codex.run('legacy',[]),'desktop');
 db.close();
});
