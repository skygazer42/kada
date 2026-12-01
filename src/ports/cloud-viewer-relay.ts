// noVNC 1.7.0 raw-channel contract + existing Codync encrypted Portal RPC; no provider or Agent runtime.
// Fixed sources/licenses: third_party/OpenMausBot/NATIVE-DESKTOP-RELAY-SOURCES.json.
import { EventEmitter } from 'node:events';
import { createHash,randomBytes } from 'node:crypto';
import { WebSocket,type RawData } from 'ws';

export interface ViewerPeer{
  readonly readyState:number;readonly bufferedAmount:number;readonly isPaused:boolean;
  send(data:string|Buffer):void;
  send(data:string|Buffer,options:{binary?:boolean},callback?:(error?:Error)=>void):void;
  close(code?:number,reason?:string):void;terminate():void;ping():void;pause():void;resume():void;
  on(event:'message',listener:(data:RawData,binary:boolean)=>void):unknown;
  on(event:'error',listener:(error:Error)=>void):unknown;
  on(event:'pong',listener:()=>void):unknown;
  once(event:'close',listener:()=>void):unknown;
}
type Frame={sequence:number;binary:boolean;data:string;bytes:number;done?:(error?:Error)=>void};
export class CloudViewerRelayPeer extends EventEmitter implements ViewerPeer{
  readonly id=randomBytes(32).toString('base64url');readyState:number=WebSocket.OPEN;bufferedAmount=0;isPaused=false;
  private frames:Frame[]=[];private output=0;private delivered=0;private acknowledged=0;private input=0;private inputHash='';private reading=false;private lastRead=Date.now();private wake?:()=>void;
  send(data:string|Buffer,options?:{binary?:boolean},done?:(error?:Error)=>void){
    if(this.readyState!==WebSocket.OPEN){done?.(new Error('The original relay stream ended.'));return;}
    const payload=Buffer.isBuffer(data)?data:Buffer.from(data),binary=options?.binary===true;
    if(payload.length+this.bufferedAmount>8*1024*1024||this.frames.length+Math.max(1,Math.ceil(payload.length/65536))>2048){this.terminate();done?.(new Error('The original relay consumer is too slow.'));return;}
    const count=Math.max(1,Math.ceil(payload.length/65536));for(let part=0;part<count;part++){const chunk=payload.subarray(part*65536,Math.min(payload.length,(part+1)*65536));this.frames.push({sequence:++this.output,binary,data:chunk.toString('base64'),bytes:chunk.length,...(part===count-1?{done}:{})});this.bufferedAmount+=chunk.length;}
    this.wake?.();
  }
  close(){if(this.readyState===WebSocket.CLOSED)return;this.readyState=WebSocket.CLOSED;const previous=this.frames;this.frames=[];this.bufferedAmount=0;this.wake?.();for(const frame of previous)frame.done?.(new Error('The original relay stream ended.'));this.emit('close');}
  terminate(){this.close();}
  ping(){if(Date.now()-this.lastRead>45000){this.terminate();return;}this.emit('pong');}
  pause(){this.isPaused=true;}
  resume(){this.isPaused=false;this.emit('resume');}
  async read(cursor:number){
    if(this.reading)throw Object.assign(new Error('Only one original desktop read may be active.'),{status:409});
    if(!Number.isSafeInteger(cursor)||cursor<this.acknowledged||cursor>this.delivered)throw Object.assign(new Error('Use the exact original desktop frame cursor.'),{status:409});
    this.reading=true;this.lastRead=Date.now();try{
      this.acknowledged=cursor;while(this.frames.length&&this.frames[0]!.sequence<=cursor){const frame=this.frames.shift()!;this.bufferedAmount-=frame.bytes;frame.done?.();}
      if(!this.frames.length&&this.readyState===WebSocket.OPEN)await new Promise<void>(resolve=>{const timer=setTimeout(finish,10000);timer.unref();const peer=this;function finish(){clearTimeout(timer);if(peer.wake===finish)peer.wake=undefined;resolve();}this.wake=finish;});
      const frames=[];let size=0;for(const frame of this.frames){if(frame.sequence<=cursor)continue;if(size+frame.bytes>512*1024&&frames.length)break;frames.push({sequence:frame.sequence,binary:frame.binary,data:frame.data});size+=frame.bytes;}
      const next=frames.at(-1)?.sequence??cursor;this.delivered=Math.max(this.delivered,next);this.lastRead=Date.now();return {relayId:this.id,cursor:next,frames,closed:this.readyState!==WebSocket.OPEN};
    }finally{this.reading=false;}
  }
  async write(sequence:number,encoded:string){
    if(!Number.isSafeInteger(sequence)||sequence<1||sequence>Number.MAX_SAFE_INTEGER||encoded.length>350000||encoded.length%4!==0||!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded))throw Object.assign(new Error('Invalid original desktop input frame.'),{status:400});
    const data=Buffer.from(encoded,'base64');if(data.length>256*1024||data.toString('base64')!==encoded)throw Object.assign(new Error('The original desktop input exceeds its bound.'),{status:400});const digest=createHash('sha256').update(data).digest('hex');
    if(sequence===this.input&&digest===this.inputHash)return {relayId:this.id,sequence,accepted:true};
    if(sequence!==this.input+1||this.readyState!==WebSocket.OPEN)throw Object.assign(new Error('This original desktop input is stale or the stream ended. It was not replayed.'),{status:409});
    if(this.isPaused)await new Promise<void>(resolve=>{const timer=setTimeout(finish,5000);timer.unref();const peer=this;function finish(){clearTimeout(timer);peer.removeListener('resume',finish);peer.removeListener('close',finish);resolve();}this.once('resume',finish);this.once('close',finish);});
    if(this.isPaused||this.readyState!==WebSocket.OPEN)throw Object.assign(new Error('The original desktop input is backpressured or closed.'),{status:409});
    this.input=sequence;this.inputHash=digest;this.lastRead=Date.now();this.emit('message',data,true);return {relayId:this.id,sequence,accepted:true};
  }
}
