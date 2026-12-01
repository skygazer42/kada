// Fal submit/status/result/download adapted from Rakazo@e64d73292179c16b29e4282b4ce6255e6e05d8be (Apache-2.0).
// Fixed actual implementation and changes: third_party/Rakazo/FAL-MEDIA-SOURCES.json.
// Pi owns the original durable job, approval, budget and next poll; this adapter never runs a poll loop.
import { createHash } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import type { IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP,type LookupFunction } from 'node:net';
import { z } from 'zod';
import { publicCredentialAddress,type CredentialNetwork } from '../application-credentials.js';
import { MEDIA_IMAGE_MAX_BYTES,MediaGenerationError } from './rakazo-media-provider.js';

const model=z.string().regex(/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*(?:\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*)+$/);
export const falMediaProviderSchema=z.object({
  tokenEnv:z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/),
  baseUrl:z.string().max(2048).default('https://queue.fal.run').refine(value=>{
    const url=URL.parse(value);return !!url&&!url.username&&!url.password&&!url.href.includes('?')&&!url.href.includes('#')&&
      (url.protocol==='https:'||url.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(url.hostname));
  },'Use a configured HTTPS Fal queue base, or explicit loopback HTTP.').transform(value=>new URL(value).href.replace(/\/$/,'')),
  imageModel:model.optional(),videoModel:model.optional(),
}).strict().refine(value=>!!value.imageModel||!!value.videoModel,'Configure at least one explicit Fal image or video model.');
export type FalMediaProviderConfig=z.output<typeof falMediaProviderSchema>;
export const falMediaJobSchema=z.object({
  version:z.literal(1),kind:z.enum(['image','video']),requestId:z.string().regex(/^[A-Za-z0-9_-]{1,200}$/),model,
  statusUrl:z.string().min(1).max(8192),responseUrl:z.string().min(1).max(8192),
  configScope:z.string().regex(/^[a-f0-9]{64}$/),credentialScope:z.string().regex(/^[a-f0-9]{64}$/),
}).strict();
export type FalMediaJob=z.output<typeof falMediaJobSchema>;
export type FalGeneratedMedia={bytes:Buffer;mimeType:'image/png'|'video/mp4'};
export type FalMediaPoll={job:FalMediaJob;status:'queued'|'running'|'failed'}|{job:FalMediaJob;status:'completed';output:FalGeneratedMedia};
const promptSchema=z.string().trim().min(1).max(4000);
const queueJob=z.object({request_id:z.string().regex(/^[A-Za-z0-9_-]{1,200}$/),status_url:z.string().min(1).max(8192),response_url:z.string().min(1).max(8192)});
const queueStatus=z.object({status:z.enum(['IN_QUEUE','IN_PROGRESS','COMPLETED']),error:z.unknown().optional()});
const fileResult=z.object({url:z.string().min(1).max(8192)});
const digest=(value:string)=>createHash('sha256').update(value).digest('hex');

async function abortable<T>(promise:Promise<T>,signal:AbortSignal):Promise<T>{
  let abort!:()=>void;
  const stopped=new Promise<never>((_,reject)=>{abort=()=>reject(signal.reason);if(signal.aborted)abort();else signal.addEventListener('abort',abort,{once:true});});
  try{return await Promise.race([promise,stopped]);}finally{signal.removeEventListener('abort',abort);}
}
async function boundedJson(response:Response,signal:AbortSignal,uncertain:boolean):Promise<unknown>{
  if(Number(response.headers.get('content-length'))>100000){await response.body?.cancel();throw new MediaGenerationError('output_limit',undefined,uncertain);}
  const reader=response.body?.getReader();if(!reader)throw new MediaGenerationError('provider_failure',undefined,uncertain);
  const chunks:Uint8Array[]=[];let length=0;
  try{for(;;){const part=await abortable(reader.read(),signal);if(part.done)break;length+=part.value.length;if(length>100000)throw new MediaGenerationError('output_limit',undefined,uncertain);chunks.push(part.value);}return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,length)));}
  finally{void reader.cancel().catch(()=>undefined);reader.releaseLock();}
}

export class RakazoFalMediaProvider{
  readonly id='fal';
  readonly config:Readonly<FalMediaProviderConfig>;
  readonly capabilities:{images:boolean;video:boolean;offline:false};
  private readonly scope:string;
  constructor(config:FalMediaProviderConfig,private readonly options:{fetch?:typeof fetch;network?:CredentialNetwork}={}){
    this.config=Object.freeze(falMediaProviderSchema.parse(config));this.scope=digest(JSON.stringify(this.config));
    this.capabilities={images:!!this.config.imageModel,video:!!this.config.videoModel,offline:false};
  }
  private token(){const value=process.env[this.config.tokenEnv];if(!value||!/^[\x21-\x7e]{1,8192}$/.test(value))throw new MediaGenerationError('authentication');return value;}
  private path(raw:string,token:string,uncertain=false){
    const url=URL.parse(raw,this.config.baseUrl+'/');
    if(!url||url.origin!==new URL(this.config.baseUrl).origin||!url.href.startsWith(this.config.baseUrl+'/')||url.username||url.password||url.href.includes('#')||url.href.includes(token)||url.href.includes(encodeURIComponent(token)))throw new MediaGenerationError('provider_failure',undefined,uncertain);
    return url.href;
  }
  private jobPaths(job:Pick<FalMediaJob,'requestId'|'statusUrl'|'responseUrl'>,token:string,uncertain=false){
    const statusUrl=this.path(job.statusUrl,token,uncertain),responseUrl=this.path(job.responseUrl,token,uncertain),status=new URL(statusUrl),response=new URL(responseUrl);
    if(status.search||response.search||!response.pathname.endsWith('/requests/'+job.requestId)||status.pathname!==response.pathname+'/status')throw new MediaGenerationError('provider_failure',undefined,uncertain);
    return {statusUrl,responseUrl};
  }
  private async request(path:string,token:string,parentSignal:AbortSignal,body?:unknown):Promise<unknown>{
    parentSignal.throwIfAborted();const url=this.path(path,token),signal=AbortSignal.any([parentSignal,AbortSignal.timeout(30000)]);let dispatched=false;
    try{
      signal.throwIfAborted();dispatched=true;
      const response=await(this.options.fetch??fetch)(url,{method:body===undefined?'GET':'POST',headers:{Authorization:'Key '+token,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)}),signal,redirect:'error'});
      if(!response.ok){await response.body?.cancel();throw new MediaGenerationError(response.status===429?'rate_limit':[401,403].includes(response.status)?'authentication':'provider_failure',response.status,body!==undefined&&(response.status>=500||response.status===408));}
      return await boundedJson(response,signal,body!==undefined);
    }catch(error){if(error instanceof MediaGenerationError)throw error;throw new MediaGenerationError('provider_failure',undefined,dispatched&&body!==undefined);}
  }
  async submit(kind:'image'|'video',prompt:string,signal:AbortSignal):Promise<FalMediaJob>{
    if(kind!=='image'&&kind!=='video')throw new MediaGenerationError('invalid_input');
    const selected=kind==='video'?this.config.videoModel:this.config.imageModel;if(!selected)throw new MediaGenerationError('unsupported');
    const parsed=promptSchema.safeParse(prompt);if(!parsed.success)throw new MediaGenerationError('invalid_input');signal.throwIfAborted();
    const token=this.token(),raw=await this.request(this.config.baseUrl+'/'+selected,token,signal,{prompt:parsed.data,...(kind==='video'?{num_frames:65,frames_per_second:16,resolution:'480p'}:{num_images:1,image_size:'square',output_format:'png'})}),result=queueJob.safeParse(raw);
    if(!result.success||result.data.request_id.includes(token))throw new MediaGenerationError('provider_failure',undefined,true);
    const paths=this.jobPaths({requestId:result.data.request_id,statusUrl:result.data.status_url,responseUrl:result.data.response_url},token,true);
    return {version:1,kind,requestId:result.data.request_id,model:selected,...paths,configScope:this.scope,credentialScope:digest(token)};
  }
  async poll(raw:FalMediaJob,signal:AbortSignal):Promise<FalMediaPoll>{
    const parsed=falMediaJobSchema.safeParse(raw);if(!parsed.success)throw new MediaGenerationError('invalid_input');const job=parsed.data;
    signal.throwIfAborted();const token=this.token(),selected=job.kind==='image'?this.config.imageModel:this.config.videoModel;
    if(job.configScope!==this.scope||job.credentialScope!==digest(token)||job.model!==selected)throw new MediaGenerationError('authentication');
    const {statusUrl,responseUrl}=this.jobPaths(job,token),status=queueStatus.safeParse(await this.request(statusUrl,token,signal));
    if(!status.success)throw new MediaGenerationError('provider_failure');
    if(status.data.error)return {job,status:'failed'};
    if(status.data.status!=='COMPLETED')return {job,status:status.data.status==='IN_QUEUE'?'queued':'running'};
    const result=await this.request(responseUrl,token,signal),file=(job.kind==='video'?z.object({video:fileResult}).transform(value=>value.video):z.object({images:z.array(fileResult).length(1)}).transform(value=>value.images[0]!)).safeParse(result);
    if(!file.success)throw new MediaGenerationError('provider_failure');
    return {job,status:'completed',output:await this.download(file.data.url,job.kind,token,signal)};
  }
  private async download(raw:string,kind:'image'|'video',token:string,parentSignal:AbortSignal):Promise<FalGeneratedMedia>{
    const url=URL.parse(raw),signal=AbortSignal.any([parentSignal,AbortSignal.timeout(60000)]);
    if(!url||url.protocol!=='https:'||url.username||url.password||url.href.includes('#')||url.port&&url.port!=='443'||url.href.includes(token)||url.href.includes(encodeURIComponent(token)))throw new MediaGenerationError('provider_failure');
    const hostname=url.hostname.replace(/^\[|\]$/g,'').replace(/\.$/,'');
    if(!hostname.includes('.')&&!isIP(hostname)||/(?:^|\.)(?:localhost|local|internal|home\.arpa)$/i.test(hostname))throw new MediaGenerationError('provider_failure');
    let response:IncomingMessage|undefined;
    try{
      const addresses=await abortable(isIP(hostname)?Promise.resolve([{address:hostname,family:isIP(hostname)}]):(this.options.network?.lookup??(host=>lookup(host,{all:true,verbatim:true})))(hostname),signal);
      if(!addresses.length||addresses.some(row=>!publicCredentialAddress(row.address)||isIP(row.address)!==row.family))throw new MediaGenerationError('provider_failure');
      const pinned:LookupFunction=(_host,options,callback)=>{if(typeof options==='object'&&options.all)callback(null,addresses);else callback(null,addresses[0]!.address,addresses[0]!.family);};
      signal.throwIfAborted();response=await new Promise<IncomingMessage>((resolve,reject)=>{
        const request=(this.options.network?.request??httpsRequest)({protocol:'https:',hostname,servername:isIP(hostname)?undefined:hostname,port:443,path:url.pathname+url.search,method:'GET',headers:{accept:kind==='image'?'image/png':'video/mp4','accept-encoding':'identity'},lookup:pinned,agent:false,rejectUnauthorized:true,signal},resolve);
        request.once('error',()=>reject(new MediaGenerationError('provider_failure')));request.end();
      });
      const mimeType=kind==='image'?'image/png':'video/mp4';
      if(!response.statusCode||response.statusCode<200||response.statusCode>=300||response.headers['content-type']?.split(';')[0]?.trim().toLowerCase()!==mimeType||response.headers['content-encoding']&&response.headers['content-encoding'].toLowerCase()!=='identity')throw new MediaGenerationError('provider_failure');
      if(Number(response.headers['content-length'])>MEDIA_IMAGE_MAX_BYTES)throw new MediaGenerationError('output_limit');
      const chunks:Buffer[]=[];let length=0;
      for await(const chunk of response){length+=chunk.length;if(length>MEDIA_IMAGE_MAX_BYTES)throw new MediaGenerationError('output_limit');chunks.push(chunk);}
      const bytes=Buffer.concat(chunks,length),matches=kind==='image'?bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):bytes.length>=12&&bytes.toString('ascii',4,8)==='ftyp';
      if(!length||!matches)throw new MediaGenerationError('provider_failure');return {bytes,mimeType};
    }catch(error){if(error instanceof MediaGenerationError)throw error;throw new MediaGenerationError('provider_failure');}
    finally{response?.destroy();}
  }
}
