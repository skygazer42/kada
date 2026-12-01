// Adapted from Rakazo@e64d73292179c16b29e4282b4ce6255e6e05d8be (Apache-2.0).
// Original OpenAI image execution, prompt/MIME/base64/size contracts and download policy:
// third_party/Rakazo/MEDIA-SOURCES.json. Pi owns approval, usage, persistence and replay.
import { lookup } from 'node:dns/promises';
import type { IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP,type LookupFunction } from 'node:net';
import { z } from 'zod';
import { publicCredentialAddress,type CredentialNetwork } from '../application-credentials.js';

export const mediaProviderSchema=z.object({
  tokenEnv:z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/),
  imageModel:z.string().regex(/^[\w.:/@+-]{1,200}$/),
  baseUrl:z.string().max(2048).default('https://api.openai.com/v1').refine(value=>{
    const url=URL.parse(value);return !!url&&!url.username&&!url.password&&!url.href.includes('?')&&!url.href.includes('#')&&
      (url.protocol==='https:'||url.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(url.hostname));
  },'Use a configured HTTPS image API base URL, or loopback HTTP.'),
}).strict();
export type MediaProviderConfig=z.output<typeof mediaProviderSchema>;
export type GeneratedImage={bytes:Buffer;mimeType:'image/png'|'image/jpeg'|'image/webp'};
export type MediaGenerationErrorCode='invalid_input'|'unsupported'|'authentication'|'rate_limit'|'provider_failure'|'output_limit';
export class MediaGenerationError extends Error{
  constructor(readonly code:MediaGenerationErrorCode,readonly status?:number,readonly uncertain=false){super('Media generation: '+code);this.name='MediaGenerationError';}
}
export const MEDIA_IMAGE_MAX_BYTES=10*1024*1024;
const MAX_BASE64_LENGTH=Math.ceil(MEDIA_IMAGE_MAX_BYTES/3)*4;
const MAX_RESPONSE_BYTES=Math.ceil(MAX_BASE64_LENGTH*(1+4/64))+64*1024;
const promptSchema=z.string().trim().min(1).max(4000);
const imagesResponse=z.object({data:z.array(z.union([z.object({b64_json:z.string().min(1)}),z.object({url:z.string().min(1)})])).min(1)});

function imageMime(bytes:Buffer):GeneratedImage['mimeType']|undefined{
  if(bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return 'image/png';
  if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'image/jpeg';
  if(bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP')return 'image/webp';
}
function decodeImage(raw:string):Buffer{
  const encoded=raw.replace(/\s/g,'');
  if(encoded.length>MAX_BASE64_LENGTH)throw new MediaGenerationError('output_limit',undefined,true);
  if(!encoded||encoded.length%4||!/^[A-Za-z0-9+/]*={0,2}$/.test(encoded))throw new MediaGenerationError('provider_failure',undefined,true);
  return Buffer.from(encoded,'base64');
}
async function abortable<T>(promise:Promise<T>,signal:AbortSignal):Promise<T>{
  let abort!:()=>void;
  const cancelled=new Promise<never>((_,reject)=>{abort=()=>reject(signal.reason);if(signal.aborted)abort();else signal.addEventListener('abort',abort,{once:true});});
  try{return await Promise.race([promise,cancelled]);}finally{signal.removeEventListener('abort',abort);}
}
async function responseBytes(response:Response,limit:number,signal:AbortSignal){
  if(Number(response.headers.get('content-length'))>limit){await response.body?.cancel();throw new MediaGenerationError('output_limit',undefined,true);}
  const reader=response.body?.getReader();if(!reader)throw new MediaGenerationError('provider_failure',undefined,true);
  const chunks:Uint8Array[]=[];let length=0;
  try{for(;;){const part=await abortable(reader.read(),signal);if(part.done)break;length+=part.value.length;if(length>limit)throw new MediaGenerationError('output_limit',undefined,true);chunks.push(part.value);}return Buffer.concat(chunks,length);}
  finally{void reader.cancel().catch(()=>undefined);reader.releaseLock();}
}

/** Original single-image Images API; callers retain unknown external outcomes in their Pi tool state. */
export class RakazoMediaProvider{
  readonly id='openai-compatible-images';
  readonly capabilities={images:true,video:false,offline:false} as const;
  readonly config:Readonly<MediaProviderConfig>;
  private readonly endpoint:string;
  constructor(config:MediaProviderConfig,private readonly options:{fetch?:typeof fetch;network?:CredentialNetwork}={}){
    this.config=Object.freeze(mediaProviderSchema.parse(config));this.endpoint=this.config.baseUrl.replace(/\/$/,'')+'/images/generations';
  }
  async generateImage(prompt:string,parentSignal:AbortSignal):Promise<GeneratedImage>{
    const parsed=promptSchema.safeParse(prompt);if(!parsed.success)throw new MediaGenerationError('invalid_input');parentSignal.throwIfAborted();
    const token=process.env[this.config.tokenEnv];if(!token||!/^[\x21-\x7e]{1,8192}$/.test(token))throw new MediaGenerationError('authentication');
    const signal=AbortSignal.any([parentSignal,AbortSignal.timeout(180000)]);
    let dispatched=false;
    try{
      signal.throwIfAborted();
      dispatched=true;
      const response=await(this.options.fetch??fetch)(this.endpoint,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({model:this.config.imageModel,prompt:parsed.data,n:1}),signal,redirect:'error'});
      if(!response.ok){await response.body?.cancel();throw new MediaGenerationError(response.status===429?'rate_limit':[401,403].includes(response.status)?'authentication':'provider_failure',response.status,response.status>=500||response.status===408);}
      const raw=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await responseBytes(response,MAX_RESPONSE_BYTES,signal))),result=imagesResponse.safeParse(raw);
      if(!result.success)throw new MediaGenerationError('provider_failure',undefined,true);
      const item=result.data.data[0]!,bytes='b64_json'in item?decodeImage(item.b64_json):await this.download(item.url,token,signal),mimeType=imageMime(bytes);
      if(bytes.length>MEDIA_IMAGE_MAX_BYTES)throw new MediaGenerationError('output_limit',undefined,true);
      if(!bytes.length||!mimeType)throw new MediaGenerationError('provider_failure',undefined,true);
      return {bytes,mimeType};
    }catch(error){if(error instanceof MediaGenerationError)throw error;throw new MediaGenerationError('provider_failure',undefined,dispatched);}
  }
  private async download(value:string,token:string,parentSignal:AbortSignal):Promise<Buffer>{
    const url=URL.parse(value),signal=AbortSignal.any([parentSignal,AbortSignal.timeout(60000)]);
    if(!url||value.length>8192||url.protocol!=='https:'||url.username||url.password||url.href.includes('#')||url.port&&url.port!=='443'||url.href.includes(token)||url.href.includes(encodeURIComponent(token)))throw new MediaGenerationError('provider_failure',undefined,true);
    const hostname=url.hostname.replace(/^\[|\]$/g,'').replace(/\.$/,'');
    if(!hostname.includes('.')&&!isIP(hostname)||/(?:^|\.)(?:localhost|local|internal|home\.arpa)$/i.test(hostname))throw new MediaGenerationError('provider_failure',undefined,true);
    const addresses=await abortable(isIP(hostname)?Promise.resolve([{address:hostname,family:isIP(hostname)}]):(this.options.network?.lookup??(host=>lookup(host,{all:true,verbatim:true})))(hostname),signal);
    if(!addresses.length||addresses.some(row=>!publicCredentialAddress(row.address)||isIP(row.address)!==row.family))throw new MediaGenerationError('provider_failure',undefined,true);
    const pinned:LookupFunction=(_host,options,callback)=>{if(typeof options==='object'&&options.all)callback(null,addresses);else callback(null,addresses[0]!.address,addresses[0]!.family);};
    let response:IncomingMessage|undefined;
    try{
      signal.throwIfAborted();response=await new Promise<IncomingMessage>((resolve,reject)=>{
        const request=(this.options.network?.request??httpsRequest)({protocol:'https:',hostname,servername:isIP(hostname)?undefined:hostname,port:443,path:url.pathname+url.search,method:'GET',headers:{accept:'image/png,image/jpeg,image/webp','accept-encoding':'identity'},lookup:pinned,agent:false,rejectUnauthorized:true,signal},resolve);
        request.once('error',()=>reject(new MediaGenerationError('provider_failure',undefined,true)));request.end();
      });
      if(!response.statusCode||response.statusCode<200||response.statusCode>=300||response.headers['content-encoding']&&response.headers['content-encoding'].toLowerCase()!=='identity')throw new MediaGenerationError('provider_failure',undefined,true);
      if(Number(response.headers['content-length'])>MEDIA_IMAGE_MAX_BYTES)throw new MediaGenerationError('output_limit',undefined,true);
      const chunks:Buffer[]=[];let length=0;
      for await(const chunk of response){length+=chunk.length;if(length>MEDIA_IMAGE_MAX_BYTES)throw new MediaGenerationError('output_limit',undefined,true);chunks.push(chunk);}
      return Buffer.concat(chunks,length);
    }finally{response?.destroy();}
  }
  async generateVideo():Promise<never>{throw new MediaGenerationError('unsupported');}
  async pollVideo():Promise<never>{throw new MediaGenerationError('unsupported');}
}
