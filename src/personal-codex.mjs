import {EventEmitter} from 'node:events';
// Login/catalog and disposable analysis may work before desktop cutover.
// Persist the sole writer for new Bridge-owned threads. Never change writers on failure.
export class PersonalCodexClient extends EventEmitter{
  constructor(local,desktop,catalogFallback,db){
    super();
    if(db){
      db.exec('CREATE TABLE IF NOT EXISTS bridge_owned_threads(thread TEXT PRIMARY KEY)');
      this.owned=db.prepare('SELECT 1 FROM bridge_owned_threads WHERE thread=?');
      this.remember=db.prepare('INSERT INTO bridge_owned_threads(thread) VALUES(?)');
    }
    this.catalogFallback=catalogFallback;Object.assign(this,{local,desktop});for(const c of [local,desktop])for(const event of ['notification','approval','disconnected','auth-reconnected'])c.on(event,value=>this.emit(event,value));}
  get ready(){return this.local.ready;}get authState(){return this.local.authState;}
  get approvals(){return new Map([...this.local.approvals,...this.desktop.approvals]);}
  get threadLocks(){return new Map([...this.local.threadLocks,...this.desktop.threadLocks]);}get runs(){return new Map([...this.local.runs,...this.desktop.runs]);}
  get usage(){return new Map([...this.local.usage,...this.desktop.usage]);}
  connect(){return this.local.connect();}ensureAuthenticated(){return this.local.ensureAuthenticated();}
  startAuthWatcher(){return this.local.startAuthWatcher();}
  async reconnect(){const a=await this.local.reconnect();if(this.desktop.ready)await this.desktop.reconnect();return a;}
  async models(){try{return await this.local.models();}catch(e){if(!this.catalogFallback||this.catalogFallback===this.local)throw e;return this.catalogFallback.models();}}threads(query){return this.local.threads(query);}threadUrl(id){return this.desktop.threadUrl(id);}
  localThread(id){return !!(id&&this.owned?.get(id))||this.local.ephemeral.has(id)||[...this.local.runs.values()].some(r=>r.threadId===id);}
  async request(method,params={},timeout){const c=params.threadId&&this.localThread(params.threadId)?this.local:method.startsWith('thread/')||method.startsWith('turn/')?this.desktop:this.local;await c.connect();return c.request(method,params,timeout);}
  async createCoordinator(tools,ephemeral=false,options){
    if(!ephemeral&&options?.bridgeOwned&&this.remember){
      const id=await this.local.createCoordinator(tools,false,options);
      if(!id?.trim())throw Error('未取得会话编号，未提交任务');
      this.remember.run(id);
      return id;
    }
    return (ephemeral?this.local:this.desktop).createCoordinator(tools,ephemeral,options);
  }
  run(id,input,options){return (this.localThread(id)?this.local:this.desktop).run(id,input,options);}interrupt(id,options){return (this.localThread(id)?this.local:this.desktop).interrupt(id,options);}
  runReadOnly(input,options){return this.local.runReadOnly(input,options);}runEphemeral(input,options){return this.local.runEphemeral(input,options);}
  approve(id,allow){const a=this.desktop.approvals.has(String(id)),b=this.local.approvals.has(String(id));if(a&&b)throw new Error('确认编号冲突，请等待临时分析结束后重试');return (a?this.desktop:this.local).approve(id,allow);}
  async close(){await Promise.allSettled([this.local.close(),this.desktop.close()]);}
}
