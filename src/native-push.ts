import { randomUUID,createHash } from 'node:crypto';
import { join } from 'node:path';
import { atomicJson,readJson,SerialQueue } from './util.js';
import type { PushScope,PushEvent } from './remote-push.js';

// Codync opaque APNs/FCM ticket transport adapted to original Kada pairing/event cursors.
// Actual provider code: push-relay/; upstream: third_party/Codync/MOBILE-SOURCES.json.
type Registration={ticket:string;revision:string;since:number;cursors:Record<string,number>};
type State={version:1;registrations:Record<string,Registration>};
export class NativePushError extends Error{constructor(readonly status:number,message:string){super(message);}}
export class NativePush{
  private file:string;
  private changes=new SerialQueue();
  private polling=false;
  constructor(directory:string,private origin:string,private computerId:string,private pairings:()=>Promise<PushScope[]>,private events:(scope:PushScope,since:number,cursors:Record<string,number>)=>Promise<PushEvent[]>){this.file=join(directory,'native-push.json');}
  private async load():Promise<State>{const input=await readJson<State>(this.file).catch(error=>{if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;});return input??{version:1,registrations:{}};}
  async status(scope:PushScope){return {relayOrigin:this.origin,computerId:this.computerId,subscribed:!!(await this.load()).registrations[scope.pairingId]};}
  subscribe(scope:PushScope,input:unknown){
    const value=input as {ticket?:unknown}|null;if(!value||Object.keys(value).some(key=>key!=='ticket')||typeof value.ticket!=='string'||!/^[A-Za-z0-9_-]{32,16384}$/.test(value.ticket))throw new NativePushError(400,'Provide this native device’s original relay ticket.');
    const ticket=value.ticket;
    return this.changes.run(async()=>{const state=await this.load(),previous=state.registrations[scope.pairingId];if(previous?.ticket===ticket)return {subscribed:true};state.registrations[scope.pairingId]={ticket,revision:randomUUID(),since:Date.now(),cursors:{}};await atomicJson(this.file,state);return {subscribed:true};});
  }
  unsubscribe(scope:PushScope){return this.changes.run(async()=>{const state=await this.load();delete state.registrations[scope.pairingId];await atomicJson(this.file,state);return {subscribed:false};});}
  async poll(){
    if(this.polling)return;this.polling=true;
    try{const state=await this.load(),pairings=await this.pairings();
      for(const [id,registration]of Object.entries(state.registrations)){
        const scope=pairings.find(pairing=>pairing.pairingId===id);if(!scope){await this.unsubscribe({pairingId:id,accountId:'',deviceId:''});continue;}
        for(const event of await this.events(scope,registration.since,registration.cursors)){
          const current=(await this.load()).registrations[id];if(current?.revision!==registration.revision||!(await this.pairings()).some(pairing=>pairing.pairingId===id))break;
          try{
            const response=await fetch(this.origin+'/push',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ticket:registration.ticket,alert:{title:'Kada 有新进展',body:'打开原会话查看结果或待处理事项。'},threadId:createHash('sha256').update(event.conversationId).digest('hex'),data:{kind:'kada',ctx:'local',computerId:this.computerId,conversationId:event.conversationId,pairingId:id},category:'kada.work'}),redirect:'error',signal:AbortSignal.timeout(15000)});await response.body?.cancel();
            if(response.status===404||response.status===410){await this.unsubscribe(scope);break;}if(!response.ok)continue;
          }catch{continue;}
          await this.changes.run(async()=>{const saved=await this.load();if(saved.registrations[id]?.revision===registration.revision){saved.registrations[id]!.cursors[event.taskId]=event.sequence;await atomicJson(this.file,saved);}});
        }
      }
    }finally{this.polling=false;}
  }
}
