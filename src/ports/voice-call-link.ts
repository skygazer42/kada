// Codync CallLink transcript/ordered IPC adapted to Kada's original conversation HTTP scope.
// Source and changes: third_party/Codync/VOICE-SOURCES.json.
export type CallSession={credential?:string;provider:'openai'|'gemini';model:string;voice:string;googleSearch?:boolean;instructions:string;tools:{name:string;description:string;parameters?:Record<string,unknown>}[];expiresAt:number;transcribeModel:string;cursor:number|null};
type Line={id:string;from:'user'|'voice';text:string;at:number};
export class CallLink{
  private lines:Line[]=[];
  private open=false;
  private hearing=false;
  private queue:Promise<unknown>=Promise.resolve();
  onLine?: (line:Line)=>void;
  constructor(readonly call:string,private request:(path:string,input?:unknown)=>Promise<unknown>,private initial?:CallSession){}
  async prepare(){return this.initial=await this.request('/calls/'+this.call+'/start',{}) as CallSession;}
  start(_mode:string,_provider:string,_model:string,_voice:string,_googleSearch=false){if(this.initial){const session=this.initial;this.initial=undefined;return Promise.resolve(session);}return this.request('/calls/'+this.call+'/start',{}) as Promise<CallSession>;}
  async tool(name:string,args:unknown,id:string):Promise<unknown>{
    for(let waited=0;this.hearing&&waited<2000;waited+=100)await new Promise(resolve=>setTimeout(resolve,100));
    return this.serial(async()=>{
      const lines=this.drain(true);
      try{return await this.request('/calls/'+this.call+'/tools',{id,name,arguments:args??{},lines});}
      catch(error){this.lines.unshift(...lines);return {error:error instanceof Error?error.message:String(error)};}
    });
  }
  add(from:Line['from'],piece:string){
    if(from==='user')this.hearing=false;if(!piece)return;
    const previous=this.lines.at(-1);
    if(this.open&&previous?.from===from)previous.text+=piece;
    else{this.endTurn();this.lines.push({id:crypto.randomUUID(),from,text:piece,at:Date.now()});this.open=true;}
    this.onLine?.(this.lines.at(-1)!);
  }
  transcribing(on:boolean){this.hearing=on;}
  endTurn(){
    this.open=false;
    void this.serial(async()=>{const lines=this.drain(false);if(!lines.length)return;try{await this.request('/calls/'+this.call+'/lines',{lines});}catch{this.lines.unshift(...lines);}});
  }
  reply(text:string){return '[Original assistant replied] '+text;}
  notice(text:string){return '[Notice] '+text;}
  progress(text:string){return '[Progress] '+text;}
  end(_seconds:number){return this.serial(async()=>{const lines=this.drain(true);try{return await this.request('/calls/'+this.call+'/end',{lines});}catch(error){this.lines.unshift(...lines);throw error;}});}
  state(after?:number){return this.request('/calls/'+this.call+'/state'+(after===undefined?'':'?after='+after)) as Promise<{cursor:number|null;messages:{sequence:number;text:string}[];status:string;notice:string|null}>;}
  private drain(withOpen:boolean){const count=this.open&&!withOpen?this.lines.length-1:this.lines.length;if(withOpen)this.open=false;return this.lines.splice(0,count).map(line=>({...line,text:line.text.trim()})).filter(line=>line.text);}
  private serial<T>(work:()=>Promise<T>):Promise<T>{const run=this.queue.then(work);this.queue=run.catch(()=>{});return run;}
}
