// A wake-up is only a hint. Existing scans still verify account, peer and message IDs.
export function waitForInboxChange(timeout=15000){
  const rows='[class*="MessageBoxContentrowBox"],[class*="messageMessageBoxcontentBox"],[data-e2e*="message-item"],[class*="conversationConversationItemwrapper"],[data-e2e*="conversation-item"],[data-conversation-id]';
  return new Promise(resolve=>{
    const finish=changed=>{observer.disconnect();clearTimeout(timer);resolve(changed);};
    const observer=new MutationObserver(records=>{
      for(const item of records){
        const el=item.target.nodeType===1?item.target:item.target.parentElement;
        if(el?.closest(rows)||Array.from(item.addedNodes).some(n=>n.matches?.(rows)||n.querySelector?.(rows)))return finish(true);
      }
    });
    const timer=setTimeout(()=>finish(false),timeout);
    observer.observe(document,{subtree:true,childList:true,characterData:true});
  });
}

export function inboxEvents(pageFor,scan){
  const watching=new Set();
  let stopped=false,queued,last=0;
  function wake(){
    if(stopped||queued)return;
    queued=setTimeout(()=>{queued=null;last=Date.now();scan();},Math.max(100,750-(Date.now()-last)));
  }
  async function watch(frame){
    watching.add(frame);
    try{
      while(!stopped&&pageFor()?.frames?.().includes(frame)&&/^https:\/\/(www\.)?douyin\.com\//.test(frame.url())){
        if(await frame.evaluate(waitForInboxChange))wake();
      }
    }catch{/* Navigation destroys observers. The next tick attaches again. */}
    finally{watching.delete(frame);}
  }
  function tick(){
    for(const frame of pageFor()?.frames?.()||[])if(!watching.has(frame))void watch(frame);
    if(!watching.size||Date.now()-last>=5000)wake();
  }
  const timer=setInterval(tick,1000);
  tick();
  return ()=>{stopped=true;clearInterval(timer);clearTimeout(queued);};
}
