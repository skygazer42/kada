import { createPublicKey,verify,type KeyObject } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { z } from 'zod';
import type { GmailWatches } from './gmail-watches.js';
import { GmailWatchError,gmailHistoryIdSchema,gmailWatchResponseJson,type GmailWatchProfile } from './ports/gogcli-gmail-watch.js';

// Gogcli fixed gmailwatch.Authorizer/HTTPHandler/DecodePushPayload boundaries (MIT).
// Google idtoken.NewValidator is adapted to standard Node RSA verification with the fixed Google cert endpoint.
// Source and differences: third_party/Gogcli/GMAIL-WATCH-SOURCES.json.
const jwtHeader=z.object({alg:z.literal('RS256'),kid:z.string().regex(/^[A-Za-z0-9_-]{1,200}$/),typ:z.literal('JWT').optional()}).strict();
const claims=z.object({iss:z.enum(['accounts.google.com','https://accounts.google.com']),aud:z.string().max(1024),exp:z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),iat:z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),email:z.string().max(320),email_verified:z.literal(true),sub:z.string().min(1).max(200).optional(),nbf:z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional()});
const envelopeSchema=z.object({subscription:z.string().min(1).max(512),message:z.object({data:z.string().min(1).max(87384),messageId:z.string().regex(/^[A-Za-z0-9_-]{1,200}$/),publishTime:z.string().min(1).max(100),attributes:z.record(z.string().max(200),z.string().max(2048)).optional(),orderingKey:z.string().max(1024).optional()}),deliveryAttempt:z.number().int().nonnegative().optional()}).strict();
function unauthorized(){return new GmailWatchError(401,'The Pub/Sub identity token is invalid or outside the configured original callback scope.');}
function base64Url(raw:string,maximum:number){if(!raw||raw.length>maximum||raw.length%4===1||!/^[A-Za-z0-9_-]+$/.test(raw))throw unauthorized();const bytes=Buffer.from(raw,'base64url');if(bytes.toString('base64url')!==raw)throw unauthorized();return bytes;}

export class GmailPubsubOidc{
  private cache?:{until:number;keys:Map<string,KeyObject>};
  private loading?:Promise<Map<string,KeyObject>>;
  private nextFetchAt=0;
  constructor(private send:typeof fetch=fetch,private now:()=>number=Date.now){}
  private async certificates():Promise<Map<string,KeyObject>>{
    if(this.cache&&this.cache.until>this.now())return this.cache.keys;
    if(this.loading)return this.loading;
    if(this.now()<this.nextFetchAt)throw new GmailWatchError(503,'The Google Pub/Sub identity certificates are temporarily unavailable.');
    this.nextFetchAt=this.now()+30000;
    this.loading=(async()=>{
      const signal=AbortSignal.timeout(15000);let response:Response;
      try{response=await this.send('https://www.googleapis.com/oauth2/v1/certs',{redirect:'error',signal,headers:{Accept:'application/json'}});}catch{throw new GmailWatchError(503,'The Google Pub/Sub identity certificates could not be read.');}
      if(!response.ok){await response.body?.cancel();throw new GmailWatchError(503,'The Google Pub/Sub identity certificates were unavailable.');}
      const parsed=z.record(z.string().regex(/^[A-Za-z0-9_-]{1,200}$/),z.string().min(100).max(32768)).safeParse(await gmailWatchResponseJson(response,256*1024,signal));
      if(!parsed.success||!Object.keys(parsed.data).length||Object.keys(parsed.data).length>32)throw new GmailWatchError(503,'The Google identity certificate response was malformed.');
      const keys=new Map<string,KeyObject>();for(const [id,pem] of Object.entries(parsed.data)){let key:KeyObject;try{key=createPublicKey(pem);}catch{throw new GmailWatchError(503,'The Google identity certificate response was malformed.');}if(key.asymmetricKeyType!=='rsa'||(key.asymmetricKeyDetails?.modulusLength??0)<2048)throw new GmailWatchError(503,'The Google identity certificate key type is unsupported.');keys.set(id,key);}
      const raw=response.headers.get('cache-control')?.match(/(?:^|,)\s*max-age=(\d+)/i)?.[1],age=Number(raw),duration=Number.isFinite(age)?Math.min(21600000,Math.max(0,age*1000)):300000;
      this.cache={keys,until:this.now()+duration};return keys;
    })();
    try{return await this.loading;}finally{this.loading=undefined;}
  }
  async authorize(authorization:unknown,profile:GmailWatchProfile):Promise<void>{
    if(typeof authorization!=='string'||authorization.length>16384||!/^Bearer [A-Za-z0-9_.-]+$/.test(authorization))throw unauthorized();const token=authorization.slice(7),parts=token.split('.');if(parts.length!==3)throw unauthorized();
    let header:z.output<typeof jwtHeader>,payload:z.output<typeof claims>;
    try{header=jwtHeader.parse(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(base64Url(parts[0]!,2048))));payload=claims.parse(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(base64Url(parts[1]!,12000))));}catch{throw unauthorized();}
    const now=Math.floor(this.now()/1000),audience=profile.callbackOrigin+'/hooks/gmail/'+profile.id;
    if(payload.aud!==audience||payload.email.toLowerCase()!==profile.pushServiceAccountEmail||payload.exp<=now||payload.iat>now+60||payload.iat<now-3900||payload.exp<=payload.iat||payload.exp-payload.iat>3900||payload.nbf!==undefined&&payload.nbf>now+60)throw unauthorized();
    const key=(await this.certificates()).get(header.kid);if(!key)throw unauthorized();const signature=base64Url(parts[2]!,2048);
    try{if(payload.exp<=Math.floor(this.now()/1000)||!verify('RSA-SHA256',Buffer.from(parts[0]+'.'+parts[1],'ascii'),key,signature))throw unauthorized();}catch{throw unauthorized();}
  }
}
const identity=new GmailPubsubOidc();

/** Node's original JSON numeric source preserves uint64 Gmail IDs without a Number roundtrip. */
function pushJson(text:string){return JSON.parse(text,(key,value,context?:{source?:string})=>{if(key==='historyId'&&typeof value==='number'){if(!context?.source||!/^[1-9][0-9]*$/.test(context.source))throw new GmailWatchError(400,'Keep the original decimal Gmail history ID.');return context.source;}return value;}) as unknown;}
export function gmailPushNotification(input:unknown,profile:GmailWatchProfile,now=Date.now()):{messageId:string;historyId:string;account:string;publishedAt:number}{
  const parsed=envelopeSchema.safeParse(input);if(!parsed.success)throw new GmailWatchError(400,'Provide the original bounded Pub/Sub push envelope.');const envelope=parsed.data;
  if(envelope.subscription!==profile.subscription)throw new GmailWatchError(409,'This Pub/Sub delivery belongs to another original configured subscription.');
  const encoded=envelope.message.data;if(encoded.length%4===1||!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))throw new GmailWatchError(400,'Provide the original base64 Gmail push data.');
  const bytes=Buffer.from(encoded,'base64');if(bytes.length>65536||bytes.toString('base64').replace(/=+$/,'')!==encoded.replace(/=+$/,''))throw new GmailWatchError(400,'The Gmail push data is malformed or exceeds its limit.');
  let payload:unknown;try{payload=pushJson(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch(error){if(error instanceof GmailWatchError)throw error;throw new GmailWatchError(400,'Invalid original Gmail push JSON.');}
  const data=z.object({emailAddress:z.string().max(320).regex(/^[^\s@\p{Cc}]+@[^\s@\p{Cc}]+\.[^\s@\p{Cc}]+$/u).transform(value=>value.toLowerCase()),historyId:gmailHistoryIdSchema}).strict().safeParse(payload);
  if(!data.success)throw new GmailWatchError(400,'Provide only the original Gmail push account and decimal history ID.');
  if(data.data.emailAddress!==profile.account)throw new GmailWatchError(409,'This Gmail push belongs to another original configured mailbox.');
  const publishedAt=Date.parse(envelope.message.publishTime);if(!Number.isFinite(publishedAt)||publishedAt<0||publishedAt>now+300000)throw new GmailWatchError(400,'Provide the original Pub/Sub publication time.');
  return {messageId:envelope.message.messageId,historyId:data.data.historyId,account:data.data.emailAddress,publishedAt};
}
async function rawPush(request:IncomingMessage):Promise<Buffer>{
  const limit=128*1024;if(Number(request.headers['content-length'])>limit){request.resume();throw new GmailWatchError(400,'The Pub/Sub push body exceeds 128 KiB.');}
  const chunks:Buffer[]=[];let bytes=0;for await(const part of request.iterator({destroyOnReturn:false}) as AsyncIterable<Buffer>){bytes+=part.length;if(bytes>limit){request.resume();throw new GmailWatchError(400,'The Pub/Sub push body exceeds 128 KiB.');}chunks.push(part);}return Buffer.concat(chunks,bytes);
}
export async function gmailWatchWebhook(request:IncomingMessage,path:string,profiles:readonly GmailWatchProfile[],registry:Pick<GmailWatches,'receive'>):Promise<{status:number;data:Record<string,unknown>}|undefined>{
  if(!path.startsWith('/hooks/gmail/'))return;
  try{
    const match=/^\/hooks\/gmail\/([a-z][a-z0-9-]{0,47})$/.exec(path),profile=match?profiles.find(value=>value.id===match[1]):undefined;
    if(!profile||request.headers.host!==new URL(profile.callbackOrigin).host)throw new GmailWatchError(404,'The original Gmail callback is unavailable.');
    if(request.method!=='POST')throw new GmailWatchError(400,'Use POST for the original Pub/Sub push callback.');
    if(request.headers['content-type']?.split(';')[0]?.trim().toLowerCase()!=='application/json'||request.headers['content-encoding']&&request.headers['content-encoding']!=='identity')throw new GmailWatchError(400,'Expected uncompressed application/json Pub/Sub data.');
    await identity.authorize(request.headers.authorization,profile);const raw=await rawPush(request);let payload:unknown;
    try{payload=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));}catch{throw new GmailWatchError(400,'Invalid Pub/Sub JSON envelope.');}
    const notification=gmailPushNotification(payload,profile),result=await registry.receive(profile.id,notification);return {status:200,data:{received:true,accepted:result.accepted}};
  }catch(error){if(error instanceof GmailWatchError&&[400,401,404,409].includes(error.status))return {status:error.status,data:{error:error.message}};return {status:503,data:{error:'Original Gmail event admission is not confirmed. Retry the same authenticated Pub/Sub delivery.'}};}
}
