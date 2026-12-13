import test from 'node:test';
import assert from 'node:assert/strict';
import {createNativeVideoReader} from '../src/native-video.mjs';

test('native video accepts only actual media from the exact requested window and deduplicates pages',async()=>{
  const path='fixture.mp4', source_ref='sediment://file_fixture';
  let wrongWindow=false, calls=0;
  const codex={harnessName:'codex',runReadOnly:async (input,{onMcpResult})=>{
    calls++;
    const item={server:'codex_apps',status:'completed'};
    if(calls===1)onMcpResult({...item,tool:'video_understanding.get_metadata',arguments:{path},result:{content:[{type:'text',text:source_ref}]}});
    else assert.match(input[0].text,/sediment:\/\/file_fixture/);
    const view={...item,tool:'video_understanding.video_view',
      arguments:{source_ref,start:0,end:wrongWindow?2:1,fps:2},
      result:{content:[{type:'image',data:'AA=='},{type:'image',data:'AA=='}]}};
    onMcpResult(view);
    onMcpResult(view);
    return {text:'observed'};
  }};
  const read=createNativeVideoReader(codex,path);
  const segment={start:0,end:1,fps:2,settings:{model:'gpt-6.3-astra'},prompt:''};
  assert.equal((await read(segment)).text,'observed');
  wrongWindow=true;
  await assert.rejects(read(segment),/覆盖要求/);
  assert.equal(await read({...segment,settings:{model:'gpt-6.2-astra'}}),null);
  assert.equal(calls,2);
});
