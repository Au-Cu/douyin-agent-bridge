import test from 'node:test';
import assert from 'node:assert/strict';
import {createNativeAudioReader} from '../src/native-audio.mjs';

test('personal Astra audio uses a real localAudio attachment only on a catalog-confirmed route',async()=>{
  let model='gpt-6.3-astra', modalities=['text','image','audio'],calls=[];
  const codex={harnessName:'codex',runReadOnly:async(...args)=>{
    calls.push(args);
    return {text:JSON.stringify({transcript:'[0:01] 测试'})};
  }};
  const read=createNativeAudioReader({codex,preferences:{
    agentWork:async()=>({model,effort:'medium'}),
    catalog:async()=>({models:[{model,inputModalities:modalities}]}),
  }});
  const audio={path:'fixture.wav',seconds:4};
  assert.equal(await read(audio),'[0:01] 测试');
  assert.deepEqual(calls[0][0][1],{type:'localAudio',path:'fixture.wav'});
  assert.equal(calls[0][1].model,model);
  assert.equal(await read({...audio,seconds:121}),null);
  modalities=['text','image'];
  assert.equal(await read(audio),null);
  model='gpt-6.2-astra';
  modalities.push('audio');
  assert.equal(await read(audio),null);
  codex.harnessName='dsh';
  assert.equal(await read(audio),null);
  assert.equal(calls.length,1);
});
