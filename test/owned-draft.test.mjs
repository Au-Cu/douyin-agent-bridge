import test from 'node:test';import assert from 'node:assert/strict';
import {recoverOwnedDraft,repairReviewedDraft} from '../src/owned-draft.mjs';
test('draft timeout only clears exact persisted pre-submit text and quote, with a two-recovery limit',async()=>{
  let clears=0;const saved={body:'回复',text:'回复',quoteId:'123456',state:'prepared',created:1000,recoveries:0};
  const options={body:'回复',draft:{text:' 回复 '},saved,quoteId:'123456',quote:async()=>({ids:['123456']}),clear:async()=>clears++,now:20000};
  for(const change of [{saved:undefined},{saved:{...saved,state:'planned'}},{saved:{...saved,state:'submitted'}},{saved:{...saved,body:'另一个结果'}},{draft:{text:'用户修改'}},{quote:async()=>({ids:['654321']})}])assert.equal(await recoverOwnedDraft({...options,...change}),false);
  assert.equal(clears,0);await assert.rejects(recoverOwnedDraft({...options,now:2000}),e=>e.code==='OWNED_DRAFT_WAIT');
  await assert.rejects(recoverOwnedDraft({...options,saved:{...saved,recoveries:2}}),e=>e.code==='OWNED_DRAFT_EXHAUSTED');
  assert.equal(await recoverOwnedDraft(options),true);assert.equal(clears,1);
});
test('legacy draft repair fingerprints the exact local snapshot, fences native quotes and persists approval before clearing',async()=>{
  const calls=[],args={draft:{text:' 正文在前@成员',index:0},saved:{state:'prepared',quoteId:'123456'},quote:async()=>({ids:['123456']}),beforeClear:async()=>calls.push('persist'),clear:async()=>calls.push('clear')};
  const preview=await repairReviewedDraft(args);assert.equal(preview.needsConfirmation,true);assert.deepEqual(calls,[]);
  for(const change of [{draft:{...args.draft,text:'人工改动'}},{saved:{...args.saved,state:'submitted'}},{quote:async()=>({ids:['987654']})}])await assert.rejects(repairReviewedDraft({...args,...change,expectedHash:preview.draftHash}));
  assert.deepEqual(calls,[]);assert.equal((await repairReviewedDraft({...args,expectedHash:preview.draftHash})).cleared,true);assert.deepEqual(calls,['persist','clear']);
});
