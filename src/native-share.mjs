import {operationContext,checkWork,browserRead} from './execution.mjs';

// Resolve only a per-conversation native Send button. Never select by nickname or position.
export function locateRecipient({peer,mark,submit=false}){
  document.querySelectorAll('[data-bridge-forward]').forEach(e=>e.removeAttribute('data-bridge-forward'));
  const found=[];
  for(const button of document.querySelectorAll('button,[role="button"]')){
    if(!button.getClientRects().length||button.disabled||button.getAttribute('aria-disabled')==='true'||
       !/^(发送|转发|分享给TA)$/.test(button.innerText.trim()))continue;
    let el=button;
    for(let i=0;el&&i<7;i++,el=el.parentElement){
      if(el.querySelectorAll('button,[role="button"]').length>1)break;
      const ids=new Set();
      const add=v=>{if(typeof v==='string'||Number.isSafeInteger(v))ids.add(String(v));};
      add(el.dataset.conversationId);
      const props=el[Object.keys(el).find(k=>k.startsWith('__reactProps$'))];
      let fiber=el[Object.keys(el).find(k=>k.startsWith('__reactFiber$'))];
      for(const p of [props,fiber?.memoizedProps,fiber?.return?.memoizedProps]){
        for(const x of [p,p?.conversation,p?.item,p?.item?.conversation,p?.data]){
          add(x?.conversationId);add(x?.conversation_id);
        }
      }
      if(ids.size){
        if(ids.size===1&&ids.has(peer))found.push(button);
        break;
      }
    }
  }
  // The desktop video share sheet exposes group identity on a React row.
  for(const el of document.querySelectorAll('div')){
    if(el.childElementCount||el.textContent.trim()!=='分享'||!el.getClientRects().length)continue;
    let f=el[Object.keys(el).find(k=>k.startsWith('__reactFiber$'))];
    for(let i=0;f&&i<9;i++,f=f.return){
      const u=f.memoizedProps?.user;
      if(!u)continue;
      if(u.type===2&&!u.hasShared&&typeof u.conversationShortId==='string'&&u.conversationShortId===peer)found.push(el);
      break;
    }
  }
  if(found.length!==1)return false;
  found[0].setAttribute('data-bridge-forward',mark);
  if(submit)found[0].click();
  return true;
}

export async function shareNative(adapter,owner,video){
  if(owner.type!=='group'||!owner.chatKey||!owner.selfUid||!/^\d{12,24}$/.test(video))throw Error('原生分享参数无效');
  if(adapter.sending)throw Error('已有发送正在进行');
  const scan=async()=>{
    checkWork();
    const state=await adapter.scan();
    if(state.peer?.type!=='group'||state.peer.chatKey!==owner.chatKey||state.peer.selfUid!==owner.selfUid)
      throw Error('无法核对当前群或账号，停止转发');
    return state.messages;
  };
  adapter.sending=true;
  let tab,submitted=false;
  try{
    const before=await scan();
    if(before.some(m=>m.awemeId===video))throw Error('群内已有此视频');
    const url='https://www.douyin.com/video/'+video;
    const params={peer:owner.chatKey,mark:'forward'+Date.now()};
    const submit=()=>{
      checkWork();
      const delivery=operationContext.getStore()?.delivery;
      delivery?.markSubmitted?.();if(delivery)delivery.submitted=true;
      submitted=true;
    };
    if(adapter.openShareTab){
      tab=await adapter.openShareTab(url);
      await tab.prepare(params);
    }else{
    tab=await adapter.context.newPage();
    await tab.goto(url,{waitUntil:'domcontentloaded',timeout:35000});
    await tab.waitForTimeout(4500);
    const valid=()=>{if(tab.url().split(/[?#]/)[0]!==url)throw Error('视频页面已变化');};
    valid();
    const icon=tab.locator('[data-e2e="video-share-icon-container"]:visible');
    await tab.locator('[data-e2e="video-share-icon-container"]:visible,[data-e2e="video-share"]:visible,[data-e2e="video-share-container"]:visible,[aria-label="分享"]:visible').first().waitFor({timeout:16000});
    const share=await icon.count()?icon:tab.locator('[data-e2e="video-share"]:visible,[data-e2e="video-share-container"]:visible,[aria-label="分享"]:visible');
    await share.first().waitFor({timeout:8000});
    if(await share.count()!==1)throw Error('无法唯一定位分享入口');
    checkWork();await share.hover({timeout:2500});
    const {mark}=params;
    const locate=()=>browserRead(tab.evaluate(locateRecipient,params));
    await share.getByText(/更多/).first().waitFor({state:'visible',timeout:3000}).catch(()=>{});
    await tab.waitForTimeout(500);
    if(!await locate()){
      valid();checkWork();
      const more=share.getByText(/更多/);
      if(await more.count()===1)await more.click({timeout:2500});
      else await share.click({timeout:2500});
      await tab.waitForFunction(locateRecipient,params,{timeout:6000}).catch(()=>{});
      const input=tab.locator('input[placeholder="搜索"]:visible');
      if(!await locate()&&await input.count()===1&&owner.displayName){
        const name=owner.displayName.replace(/[(（]\d+[)）]$/,'').trim();
        if(name)await input.fill(name,{timeout:2000});
        await tab.waitForFunction(locateRecipient,params,{timeout:3500}).catch(()=>{});
      }
    }
    if(!await locate())throw Error('未找到唯一匹配的群转发按钮，未发送链接');
    const action=tab.locator('[data-bridge-forward="'+mark+'"]');
    await action.click({trial:true,timeout:2000});
    valid();if(!await locate())throw Error('分享目标已变化');
    }
    const prior=await scan();
    if(prior.some(m=>m.awemeId===video)||tab.url().split(/[?#]/)[0]!==url)throw Error('视频或页面状态变化');
    submit();
    if(!await tab.evaluate(locateRecipient,{...params,submit:true}))throw Error('群转发目标已变化');
    for(let i=0;i<12;i++){
      await tab.waitForTimeout(500);
      const item=(await scan()).find(m=>m.id&&!prior.some(old=>old.id===m.id)&&m.direction==='out'&&m.sender===owner.selfUid&&m.conversation===owner.chatKey&&m.kind==='video'&&m.awemeId===video);
      if(item)return {messageId:item.id,method:'native_video'};
    }
    throw Error('已点击转发，未核实视频卡片，请核对原群');
  }catch(e){if(submitted)e.uncertain=true;throw e;}
  finally{try{await tab?.close().catch(()=>{});}finally{adapter.sending=false;}}
}
