import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {EventEmitter} from 'node:events';
import {Store} from '../src/store.mjs';
import {Needs} from '../src/needs.mjs';
import {Progress} from '../src/progress.mjs';
import {searchHistory,historyReplies} from '../src/history-search.mjs';

test('历史搜索跨过当前列表上限，按需求和任务编号找到归档、视频与原回复，保持只读',()=>{
  const store=new Store(mkdtempSync(join(tmpdir(),'bridge-history-'))),needs=new Needs(store),codex=new EventEmitter();
  const progress=new Progress({store,codex,notify:()=>{}});
  try{
    const need=needs.create('旧资料特别关键词');
    needs.saveMemory(need.id,{title:need.title,goal:'保留原始证据',progress:'完成',pending:[]},0);
    store.db.prepare('INSERT INTO knowledge VALUES(?,?,?,?,?,?)').run('7700000000000000001','旧视频','独特口播词','学习结论','not-exported-private-path',1);
    needs.attach(need.id,'7700000000000000001');
    needs.reserve({id:'origin-message',kind:'video',awemeId:'7700000000000000001',text:'原始要求'},need);
    needs.complete('origin-message','保留的完整原回复');
    const m={id:'owner:1',peer:'owner',platformId:'10000000001',kind:'text',text:'搜索关联任务',created:1};
    store.incoming(m);progress.receive(m);progress.identify(m.id);
    store.db.prepare('UPDATE operations SET need_id=?,title=? WHERE id=?').run(need.id,'旧任务',m.id);
    const out=store.enqueueReply('owner','任务最终回复',{payload:{operationId:m.id}});
    store.delivery(out,'sent');store.setArchived('need',need.id,true);store.setArchived('task',m.id,true);store.setArchived('knowledge','7700000000000000001',true);
    for(let i=0;i<115;i++){needs.create('较新需求 '+i);store.db.prepare('INSERT INTO knowledge VALUES(?,?,?,?,?,?)').run('new-'+i,'较新资料 '+i,'','', 'private',100+i);}
    assert.equal(store.knowledgeList({scope:'all'}).length,100);
    assert.equal(needs.state({scope:'all'}).needs.some(n=>n.id===need.id),false);
    const before=store.db.prepare('SELECT total_changes() n').get().n;
    const found=searchHistory(store,{q:'需求 '+need.number,scope:'all'});
    assert.equal(found.total,1);assert.equal(found.items[0].id,need.id);assert.equal(found.items[0].archived,1);
    assert.equal(found.items[0].videos[0].id,'7700000000000000001');assert.equal(found.items[0].tasks[0].id,m.id);
    assert.equal(searchHistory(store,{q:'任务 '+progress.get(m.id).number}).items[0].id,m.id);
    assert.equal(searchHistory(store,{q:'独特口播词',kind:'knowledge'}).total,1);
    assert.equal(searchHistory(store,{q:'保留的完整原回复',kind:'need'}).total,1);
    assert.equal(searchHistory(store,{q:'旧资料',scope:'current'}).total,0);
    assert.equal(searchHistory(store,{q:'较新',kind:'knowledge',limit:20,offset:100}).items.length,15);
    assert.equal(searchHistory(store,{q:'%_'}).total,0);
    assert.equal(searchHistory(store,{q:"' OR 1=1 --"}).total,0);
    assert.equal(historyReplies(store,{kind:'need',id:need.id}).rows[0].body,'保留的完整原回复');
    assert.equal(historyReplies(store,{kind:'task',id:m.id}).rows[0].body,'任务最终回复');
    assert.equal(JSON.stringify(found).includes('not-exported-private-path'),false);
    assert.equal(store.db.prepare('SELECT total_changes() n').get().n,before);
    assert.throws(()=>searchHistory(store,{q:'x'.repeat(121)}),/120/);
  }finally{store.close();}
});

test('任务卡区分助手端发送与人工收到，并保留后续接收方不可见反馈',()=>{
  const store=new Store(mkdtempSync(join(tmpdir(),'bridge-evidence-')));new Needs(store);
  const codex=new EventEmitter(),progress=new Progress({store,codex,notify:()=>{}});
  try{
    const m={id:'owner:2',peer:'owner',platformId:'10000000002',kind:'text',text:'任务',created:1};store.incoming(m);progress.receive(m);progress.identify(m.id);
    const id=store.enqueueReply('owner','结果',{payload:{operationId:m.id}});store.delivery(id,'sent');
    assert.equal(progress.cards()[0].replies[0].recipientConfirmed,false);
    store.mergeOutboxPayload(id,{deliveryReview:{resolution:'sent',method:'manual'}});
    assert.equal(progress.cards()[0].replies[0].recipientConfirmed,true);
    store.mergeOutboxPayload(id,{recipientVisibility:{state:'reported_invisible'}});
    assert.equal(progress.cards()[0].replies[0].recipientConfirmed,false);
    assert.equal(progress.cards()[0].replies[0].recipientVisibility,'reported_invisible');
  }finally{store.close();}
});
