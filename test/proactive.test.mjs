import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Store} from '../src/store.mjs';
import {Needs} from '../src/needs.mjs';
import {Progress} from '../src/progress.mjs';
import {GroupInterests} from '../src/group-interests.mjs';
import {attention,initAttention,updateAttention} from '../src/proactive.mjs';

function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'proactive-')),store=new Store(root),db=store.db;
 t.after(()=>{store.close();rmSync(root,{recursive:true,force:true});});
 new Needs(store);new Progress({store,codex:{on(){}}});initAttention(db);
 const interests=new GroupInterests(store),now=Date.now();
 const runtime={listening:true,authenticated:true,adapter:'ready',visibleGroups:new Set(['a'])};
 return {db,store,interests,runtime,now,read:()=>attention(db,runtime,now),update:b=>updateAttention(store,runtime,b,now)};
}
test('attention separates UI read, Dot report and actual task status, rejects stale events',t=>{
 const {db,read,update,now}=fixture(t);
 db.prepare("INSERT INTO operations(id,status,number,changed,title) VALUES('o','waiting',99,?,'demo')").run(now);
 const item=read().items.find(x=>x.number===99);
 assert.equal(item.priority,1);
 update({action:'ui',ids:[item.id]});
 assert.equal(read().items[0].reported,false);
 update({action:'dot',ids:[item.id]});
 assert.equal(read().items[0].reported,true);
 assert.equal(db.prepare("SELECT status FROM operations WHERE id='o'").get().status,'waiting');
 db.exec("UPDATE operations SET status='uncertain'");
 assert.equal(read().items[0].reported,false);
 assert.throws(()=>update({action:'dot',ids:[item.id]}));
});
test('topic advice only changes existing public topic ordering or veto, expires and respects pause',t=>{
 const {db,read,store,interests,runtime,now,update}=fixture(t);
 const chat={enabled:true,type:'group',chatKey:'a',selfUid:'1',videoRecommendations:true,videoRecommendationsSince:now-100};
 store.saveConfig({aiChats:[chat]});
 interests.observe(chat,[1,2].map(i=>({awemeId:'770000000000000'+i,sender:'2',conversation:'a',created:now,direction:'in',kind:'video',title:'人工智能'})),now);
 assert.equal(read().topics.length,1);
 const topic=read().topics[0];
 assert.throws(()=>update({action:'advice',choice:'prefer',topic:'arbitrary'}));
 assert.throws(()=>update({action:'advice',choice:'prefer',topic,video:'not a video'}));
 update({action:'advice',choice:'prefer',topic,video:'7700000000000004'});
 assert.equal(interests.candidate(topic,now),'7700000000000004');
 assert.equal(interests.candidate(topic,now+86400000),null);
 update({action:'advice',choice:'skip',topic});
 assert.equal(interests.candidate(topic,now),null);
 assert.equal(interests.nextTopic(chat,now),undefined);
 assert.equal(interests.nextTopic(chat,now+86400000),topic);
 runtime.visibleGroups.clear();assert.deepEqual(read().topics,[]);
 update({action:'toggle',enabled:false});assert.equal(read().enabled,false);
 assert.equal(db.prepare('SELECT count(*) n FROM topic_advice').get().n,0);
 assert.equal(db.prepare('SELECT count(*) n FROM outbox').get().n,0);
});
test('research links older evidence and excludes archived notes',t=>{
 const {db,read,now}=fixture(t);
 for(let i=1;i<=5;i++)db.prepare("INSERT INTO knowledge(id,title,created) VALUES(?,'交互设计',?)").run(String(i),i<=3?now:now-864000000);
 db.exec("INSERT INTO archive_records(kind,id,archived,changed) VALUES('knowledge','5',1,1)");
 const research=read().items.find(i=>i.kind==='research');
 assert.equal(research.videos.length,3);assert.deepEqual(research.related,['4']);
});
