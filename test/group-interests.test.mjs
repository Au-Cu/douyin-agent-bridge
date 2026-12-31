import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {GroupInterests} from '../src/group-interests.mjs';
import {Chats} from '../src/chats.mjs';

test('topic threshold pools group members and uses distinct videos, with a durable daily limit',()=>{
  const db=new DatabaseSync(':memory:');
  try{
    const interests=new GroupInterests({db}), now=Date.now();
    const chat={chatKey:'group-a',type:'group',selfUid:'1',videoRecommendations:true,videoRecommendationsSince:now-100};
    const video=(id,sender='2')=>({awemeId:'770000000000000'+id,sender,conversation:'group-a',created:now,direction:'in',kind:'video',title:'旅行攻略'});
    interests.observe(chat,[video(1),video(1),video(1,'3'),video(4,'1')],now);
    assert.equal(interests.nextTopic(chat,now),undefined);
    interests.observe(chat,[video(3,'3')],now);
    assert.equal(interests.nextTopic(chat,now),'旅行');
    assert.equal(interests.nextTopic({...chat,chatKey:'group-b'},now),undefined);
    interests.reserve(chat,now);
    assert.equal(new GroupInterests({db}).nextTopic(chat,now+1000),undefined);
    assert.equal(interests.nextTopic(chat,now+86400000),'旅行');
    assert.equal(interests.nextTopic({...chat,videoRecommendationsSince:now+1},now+86400000),undefined);
    const queued=[],store={enqueueReply:(...args)=>queued.push(args)};
    interests.enqueue(store,chat,'旅行','https://www.douyin.com/video/7700000000000001');
    interests.enqueue(store,chat,'旅行','https://example.com/video/7700000000000009');
    interests.enqueue(store,chat,'旅行','https://www.douyin.com/video/7700000000000009');
    interests.enqueue(store,chat,'旅行','https://www.douyin.com/video/7700000000000009');
    assert.equal(queued.length,1);
    assert.doesNotMatch(queued[0][1],/http/);
    assert.equal(queued[0][2].payload.videoId,'7700000000000009');
    assert.equal(queued[0][2].payload.groupRecommendation,true);
  }finally{db.close();}
});

test('scheduled search shares only its topic and discards results if disabled while searching',async()=>{
  const db=new DatabaseSync(':memory:');
  try{
    db.exec('CREATE TABLE outbox(peer TEXT,status TEXT,payload TEXT)');
    const chat={chatKey:'group-a',type:'group',mode:'chat',enabled:true,revision:'a',videoRecommendations:true,videoRecommendationsSince:1};
    const ctx=Object.create(Chats.prototype);
    let enqueueCount=0;
    Object.assign(ctx,{
      store:{db,config:{enabled:true,chatWebSearch:true}},
      get:()=>chat,
      interests:{nextTopic:()=> '旅行',reserve(){},enqueue(){enqueueCount++;}},
      preferences:{chatWork:async()=>({model:'fixture'})},
      controller:()=>new AbortController(),
      sandbox:{reply:async input=>{
        assert.deepEqual(Object.keys(input).sort(),['task','topic']);
        chat.videoRecommendations=false;
        return {usedWebSearch:true,text:'https://www.douyin.com/video/7700000000000009'};
      }},
    });
    await ctx.recommend(chat);
    assert.equal(enqueueCount,0);
  }finally{db.close();}
});

test('group rename follows verified identity and preserves preferences and revision',()=>{
 const group={chatKey:'A',peerUid:'group:A',type:'group',selfUid:'12345',revision:'r',displayName:'old',videoRecommendations:true};
 const ctx=Object.create(Chats.prototype);
 ctx.store={config:{aiChats:[group]},saveConfig(p){Object.assign(this.config,p)}};
 ctx.get=()=>ctx.store.config.aiChats[0];
 for(const bad of [{selfUid:'other'},{chatKey:'B'},{displayName:'123456789012345'},{type:'single'}])ctx.syncGroupName({...group,displayName:'new',...bad});
 assert.equal(ctx.get(),group);
 ctx.syncGroupName({...group,displayName:'new(7)'});
 assert.deepEqual(ctx.get(),{...group,displayName:'new',memberCount:7});
 ctx.syncGroupName({...group,displayName:'new（8）'});
 assert.deepEqual(ctx.get(),{...group,displayName:'new',memberCount:8});
 const before=ctx.get();
 ctx.syncGroupName({...group,displayName:'new(8)'});
 assert.equal(ctx.get(),before);
 ctx.syncGroupName({...group,displayName:'new'});
 assert.deepEqual(ctx.get(),{...group,displayName:'new',memberCount:null});
});
