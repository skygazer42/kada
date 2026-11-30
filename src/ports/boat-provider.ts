// Boat v1 protocol adapted from OpenMausBot@3aec210054cdbafec0701100796335f0de1a5b8e server/boat.ts (Apache-2.0).
// Original sources and differences: third_party/OpenMausBot/COMPUTER-SOURCES.json.
import { createHash } from 'node:crypto';
import { z } from 'zod';

export const boatId=z.string().regex(/^bx_[23456789abcdefghjkmnpqrstuvwxyz]{8}$/);
export const boatProviderSchema=z.object({id:z.string().regex(/^[a-z][a-z0-9_-]{0,31}$/),name:z.string().min(1).max(80),provider:z.literal('boat'),
  tokenEnv:z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/),api:z.string().default('https://boat.dev/api/v1').refine(value=>{const url=URL.parse(value);return !!url&&!url.username&&!url.password&&!url.search&&!url.hash&&(url.protocol==='https:'||url.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(url.hostname));},'Use HTTPS or loopback HTTP for the configured provider API.')}).strict();
export type BoatProviderConfig=z.output<typeof boatProviderSchema>;
export const boatAccountSchema=z.object({id:z.string().min(1).max(200).optional(),login:z.string().min(1).max(200).optional(),displayName:z.string().max(200).optional()}).refine(value=>!!value.id||!!value.login,'The provider must identify its actual account.');
export type BoatAccount=z.output<typeof boatAccountSchema>;
export const boatMachineSchema=z.object({id:boatId,state:z.enum(['init','provisioning','provisioned','cloning','ready','idle','running','archiving','archived','error','cancelled','removing']),name:z.string().max(200).nullish(),createdAt:z.string().max(100).optional(),createdById:z.string().max(200).optional(),access:z.enum(['owner','use','view']).optional()});
export type BoatMachine=z.output<typeof boatMachineSchema>;
export const boatReady=(state:string)=>['idle','ready','running'].includes(state);
export class BoatError extends Error{constructor(readonly status:number,message:string,readonly uncertain=false){super(message);}}

/** One frozen credential per operation; provider secrets never enter the sandbox or a model result. */
export class BoatProvider{
  readonly credentialHash:string;
  private readonly token:string;
  constructor(readonly config:BoatProviderConfig,private readonly send:typeof fetch=fetch){
    const token=process.env[config.tokenEnv];if(!token||token.length>8192||/[^\x21-\x7e]/.test(token))throw new BoatError(503,'The original configured cloud provider credential is unavailable.');
    this.token=token;this.credentialHash=createHash('sha256').update(token).digest('hex');
  }
  credentialCurrent(){return process.env[this.config.tokenEnv]===this.token;}
  async account(signal?:AbortSignal){const raw=await this.request('/me',{},signal),parsed=z.object({user:boatAccountSchema}).safeParse(raw);if(!parsed.success||[parsed.data.user.id,parsed.data.user.login,parsed.data.user.displayName].some(value=>value?.includes(this.token)))throw new BoatError(502,'The provider did not identify its original account safely.');return parsed.data.user;}
  async request(path:string,init:RequestInit={},signal?:AbortSignal,maxBytes=1024*1024){
    const base=this.config.api.replace(/\/$/,''),url=new URL(base+path),origin=new URL(base).origin;
    if(!path.startsWith('/')||url.origin!==origin)throw new BoatError(400,'The original cloud provider endpoint changed.');
    let response:Response;
    try{response=await this.send(url,{...init,headers:{...Object.fromEntries(new Headers(init.headers)),Authorization:'Bearer '+this.token,'Content-Type':'application/json'},redirect:'error',signal:AbortSignal.any([...(signal?[signal]:[]),AbortSignal.timeout(45000)])});}
    catch{throw new BoatError(503,'The cloud provider did not return an answer.',init.method!==undefined&&init.method!=='GET');}
    const reader=response.body?.getReader(),chunks:Uint8Array[]=[];let bytes=0;
    if(reader)try{for(;;){const part=await reader.read();if(part.done)break;bytes+=part.value.length;if(bytes>maxBytes)throw new BoatError(502,'The cloud provider response exceeds its original bound.',init.method!==undefined&&init.method!=='GET');chunks.push(part.value);}}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
    let body:unknown={};try{if(bytes)body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));}catch(error){if(error instanceof BoatError)throw error;throw new BoatError(502,'The cloud provider returned an invalid response.',init.method!==undefined&&init.method!=='GET');}
    const value=body&&typeof body==='object'?body as Record<string,unknown>:{};
    if(!response.ok||value.ok===false)throw new BoatError(response.ok?400:response.status,'The original cloud provider refused this request.',response.status>=500||response.status===409||value.code==='idempotency_in_progress');
    return body;
  }
  /** Provider-issued path-specific transfer links deliberately receive no account headers. */
  async transfer(link:string,init:RequestInit,signal:AbortSignal){const url=URL.parse(link),api=new URL(this.config.api),headers=new Headers(init.headers),loopback=api.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(api.hostname);
    if(!url||url.username||url.password||url.hash||url.protocol!=='https:'&&!(loopback&&url.protocol==='http:'&&url.hostname===api.hostname)||['authorization','proxy-authorization','cookie'].some(name=>headers.has(name)))throw new BoatError(502,'The original cloud transfer link is unusable.');
    try{return await this.send(url,{...init,headers,signal,redirect:'error'});}catch{throw new BoatError(503,'The original cloud file transfer was interrupted; its outcome must be read from the same receipt.',init.method==='PUT');}
  }
  private machine(body:unknown){const value=body&&typeof body==='object'&&'sandbox'in body?(body as {sandbox:unknown}).sandbox:body,result=boatMachineSchema.safeParse(value);if(!result.success||result.data.name?.includes(this.token))throw new BoatError(502,'The original cloud computer identity is invalid.',true);return result.data;}
  async get(id:string,signal?:AbortSignal){boatId.parse(id);try{const machine=this.machine(await this.request('/sandboxes/'+id,{},signal));if(machine.id!==id)throw new BoatError(502,'The provider answered for another original cloud computer.',true);return machine;}catch(error){if(error instanceof BoatError&&[404,410].includes(error.status))return null;throw error;}}
  async list(signal?:AbortSignal){const machines:BoatMachine[]=[];let cursor:string|undefined;const seen=new Set<string>(),ids=new Set<string>();
    for(let page=0;page<10;page++){const body=await this.request('/sandboxes?limit=200'+(cursor?'&cursor='+encodeURIComponent(cursor):''),{},signal),value=z.object({sandboxes:z.array(boatMachineSchema).max(200),pageInfo:z.object({nextCursor:z.string().max(4096).nullish()}).optional()}).safeParse(body);
      if(!value.success)throw new BoatError(502,'The original cloud provider inventory is invalid.');for(const raw of value.data.sandboxes){const machine=this.machine(raw);if(ids.has(machine.id))throw new BoatError(502,'The original cloud inventory contains conflicting computer IDs.');ids.add(machine.id);machines.push(machine);}const next=value.data.pageInfo?.nextCursor;
      if(!next)return machines;if(seen.has(next))throw new BoatError(502,'The cloud inventory repeated its cursor.');seen.add(next);cursor=next;
    }throw new BoatError(502,'The original cloud inventory exceeds ten pages.');
  }
  async create(ttlSeconds:number,idempotencyKey:string,signal?:AbortSignal){return this.machine(await this.request('/sandboxes',{method:'POST',headers:{'Idempotency-Key':idempotencyKey},body:JSON.stringify({ttlSeconds,noEnv:true})},signal));}
  async rename(id:string,name:string,signal?:AbortSignal){boatId.parse(id);await this.request('/sandboxes/'+id,{method:'PATCH',body:JSON.stringify({name})},signal);}
  async resume(id:string,signal?:AbortSignal){boatId.parse(id);await this.request('/sandboxes/'+id+'/resume',{method:'POST'},signal);}
  async stop(id:string,signal?:AbortSignal){boatId.parse(id);await this.request('/sandboxes/'+id+'/stop',{method:'POST'},signal);}
  async remove(id:string,signal?:AbortSignal){boatId.parse(id);await this.request('/sandboxes/'+id,{method:'DELETE',headers:{'X-Ascii-Confirm-Delete':id}},signal);}
}
