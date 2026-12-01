import { z } from 'zod';

// Gogcli@c235e12a7103b25c2bf0c01e21d5246f0e66655b (MIT): requestGmailWatch,
// Users.Stop, gmailWatchSource.ListHistory/historyPageFromGmail and uint64 state boundaries.
// Originals and changes: third_party/Gogcli/GMAIL-WATCH-SOURCES.json.
const environment=z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/);
const email=z.string().trim().max(320).regex(/^[^\s@\p{Cc}]+@[^\s@\p{Cc}]+\.[^\s@\p{Cc}]+$/u).transform(value=>value.toLowerCase());
const resource=(kind:string)=>z.string().max(512).regex(new RegExp('^projects/[A-Za-z0-9][A-Za-z0-9:._-]{0,127}/'+kind+'/[A-Za-z][A-Za-z0-9._~+%-]{2,254}$'));
const origin=z.string().refine(value=>{const url=URL.parse(value);return !!url&&url.protocol==='https:'&&!url.username&&!url.password&&url.pathname==='/'&&!url.search&&!url.hash;},'Use the original HTTPS callback origin.').transform(value=>new URL(value).origin);
export const gmailWatchProfileSchema=z.object({id:z.string().regex(/^[a-z][a-z0-9-]{0,47}$/),account:email,accessTokenEnv:environment,topic:resource('topics'),subscription:resource('subscriptions'),labelIds:z.array(z.string().min(1).max(200).regex(/^[A-Za-z0-9_-]+$/)).max(32).default([]).refine(values=>new Set(values).size===values.length).transform(values=>[...values].sort()),callbackOrigin:origin,pushServiceAccountEmail:email.refine(value=>/^[^@]+@[^@]+\.gserviceaccount\.com$/.test(value),'Choose the original Pub/Sub push service account email.'),renewalMinutes:z.number().int().min(10).max(1440).default(1440)}).strict();
export const gmailWatchProfilesSchema=z.array(gmailWatchProfileSchema).max(32).default([]).superRefine((values,context)=>{if(new Set(values.map(value=>value.id)).size!==values.length||new Set(values.map(value=>value.account)).size!==values.length)context.addIssue({code:'custom',message:'Configure each normalized mailbox account and watch profile ID once.'});});
export type GmailWatchProfile=z.output<typeof gmailWatchProfileSchema>;
export const gmailHistoryIdSchema=z.string().regex(/^[1-9][0-9]{0,19}$/).refine(value=>/^[1-9][0-9]{0,19}$/.test(value)&&BigInt(value)<=18446744073709551615n,'Use the original decimal uint64 history ID.');
const messageId=z.string().regex(/^[A-Za-z0-9_-]{1,200}$/),eventRef=z.object({message:z.object({id:messageId})});
const recordSchema=z.object({id:gmailHistoryIdSchema,messagesAdded:z.array(eventRef).max(5000).optional(),messagesDeleted:z.array(eventRef).max(5000).optional(),labelsAdded:z.array(eventRef).max(5000).optional(),labelsRemoved:z.array(eventRef).max(5000).optional()});
const historySchema=z.object({historyId:gmailHistoryIdSchema,history:z.array(recordSchema).max(500).optional(),nextPageToken:z.string().min(1).max(4096).optional()});
export type GmailWatchHistoryEvent={historyId:string;messageId:string;kind:'added'|'deleted'|'labels-added'|'labels-removed'};
export class GmailWatchError extends Error{constructor(readonly status:number,message:string,readonly uncertain=false,readonly retryAt?:number){super(message);}}

/** Bounded provider metadata only; callers never retain raw provider error/account payloads. */
export async function gmailWatchResponseJson(response:Response,maximum:number,signal:AbortSignal):Promise<unknown>{
  if(Number(response.headers.get('content-length'))>maximum){await response.body?.cancel();throw new GmailWatchError(502,'The Gmail watch metadata response exceeds its limit.');}
  const reader=response.body?.getReader();if(!reader)throw new GmailWatchError(502,'The Gmail watch metadata response is missing.');
  const chunks:Uint8Array[]=[];let bytes=0;
  try{for(;;){signal.throwIfAborted();const next=await reader.read();if(next.done)break;bytes+=next.value.byteLength;if(bytes>maximum)throw new GmailWatchError(502,'The Gmail watch metadata response exceeds its limit.');chunks.push(next.value);}return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,bytes)));}
  catch(error){if(error instanceof GmailWatchError)throw error;throw new GmailWatchError(502,'The Gmail watch metadata response could not be read.');}
  finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}

export class GogcliGmailWatchProvider{
  constructor(private send:typeof fetch=fetch){}
  private token(profile:GmailWatchProfile){const token=process.env[profile.accessTokenEnv];if(!token||!/^[\x21-\x7e]{1,8192}$/.test(token))throw new GmailWatchError(503,'The configured Gmail OAuth access token is unavailable.');return token;}
  private async request(path:string,token:string,signal:AbortSignal,body?:object,mutation=false):Promise<Response>{
    signal.throwIfAborted();let response:Response;
    try{response=await this.send('https://gmail.googleapis.com/gmail/v1/users/me'+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(30000)])});}
    catch{throw new GmailWatchError(503,mutation?'The original Gmail watch mutation outcome is unknown; retain the same request.':'The original Gmail account or history read could not be confirmed.',mutation);}
    if(!response.ok){const raw=response.headers.get('retry-after'),seconds=raw===null?NaN:Number(raw),date=raw===null?NaN:Date.parse(raw);const retryAt=response.status===429?Date.now()+Math.min(3600000,Math.max(1000,Number.isFinite(seconds)?seconds*1000:Number.isFinite(date)?date-Date.now():60000)):undefined;await response.body?.cancel();throw new GmailWatchError(response.status,response.status===404&&!mutation?'The original Gmail history/account is unavailable; no replacement cursor was inferred.':'The original Gmail watch request was refused (HTTP '+response.status+').',mutation&&(response.status===408||response.status>=500),retryAt);}
    return response;
  }
  private async account(profile:GmailWatchProfile,token:string,signal:AbortSignal){
    const parsed=z.object({emailAddress:email}).safeParse(await gmailWatchResponseJson(await this.request('/profile',token,signal),128*1024,signal));
    if(!parsed.success)throw new GmailWatchError(502,'The Gmail profile omitted its actual account identity.');
    if(parsed.data.emailAddress!==profile.account)throw new GmailWatchError(409,'The current OAuth token belongs to another original Gmail account.');
  }
  async verifyAccount(input:GmailWatchProfile,signal:AbortSignal):Promise<void>{const profile=gmailWatchProfileSchema.parse(input);await this.account(profile,this.token(profile),signal);}
  async watch(input:GmailWatchProfile,signal:AbortSignal):Promise<{historyId:string;expiration:number}>{
    const profile=gmailWatchProfileSchema.parse(input),token=this.token(profile);await this.account(profile,token,signal);
    const response=await this.request('/watch',token,signal,{topicName:profile.topic,...(profile.labelIds.length?{labelIds:profile.labelIds}:{})},true);
    try{const result=z.object({historyId:gmailHistoryIdSchema,expiration:z.union([z.string().regex(/^[0-9]{1,16}$/),z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)])}).parse(await gmailWatchResponseJson(response,128*1024,signal));const expiration=Number(result.expiration);if(!Number.isSafeInteger(expiration)||expiration<=Date.now())throw new Error('Invalid original expiration.');return {historyId:result.historyId,expiration};}
    catch{throw new GmailWatchError(502,'The original Gmail watch may have been registered, but its history/expiration result is unknown.',true);}
  }
  async stop(input:GmailWatchProfile,signal:AbortSignal):Promise<void>{
    const profile=gmailWatchProfileSchema.parse(input),token=this.token(profile);await this.account(profile,token,signal);const response=await this.request('/stop',token,signal,{},true);await response.body?.cancel();
  }
  async history(input:GmailWatchProfile,startHistoryId:string,signal:AbortSignal):Promise<{historyId:string;events:GmailWatchHistoryEvent[]}>{
    const profile=gmailWatchProfileSchema.parse(input),start=gmailHistoryIdSchema.safeParse(startHistoryId);if(!start.success)throw new GmailWatchError(400,'Use the original exact decimal Gmail history cursor.');
    const token=this.token(profile);await this.account(profile,token,signal);
    const events=new Map<string,GmailWatchHistoryEvent>(),seen=new Set<string>();let pageToken:string|undefined,current=start.data;
    for(let page=0;page<20;page++){
      const query=new URLSearchParams({startHistoryId:start.data,maxResults:'500'});if(pageToken)query.set('pageToken',pageToken);
      const parsed=historySchema.safeParse(await gmailWatchResponseJson(await this.request('/history?'+query,token,signal),4*1024*1024,signal));
      if(!parsed.success)throw new GmailWatchError(502,'The original Gmail history page omitted valid IDs or exceeded its metadata limits.');
      const result=parsed.data;if(BigInt(result.historyId)<BigInt(current))throw new GmailWatchError(502,'The original Gmail history cursor moved backward; the saved cursor was not advanced.');current=result.historyId;
      for(const record of result.history??[]){if(BigInt(record.id)<=BigInt(start.data)||BigInt(record.id)>BigInt(current))throw new GmailWatchError(502,'The original Gmail history record is outside its cursor range.');
        for(const [field,kind] of [['messagesAdded','added'],['messagesDeleted','deleted'],['labelsAdded','labels-added'],['labelsRemoved','labels-removed']] as const)for(const entry of record[field]??[]){const event={historyId:record.id,messageId:entry.message.id,kind};events.set(JSON.stringify([event.historyId,event.messageId,event.kind]),event);if(events.size>5000)throw new GmailWatchError(502,'The original Gmail history batch exceeds 5000 event identities; no partial cursor was returned.');}
      }
      if(!result.nextPageToken)return {historyId:current,events:[...events.values()].sort((a,b)=>BigInt(a.historyId)<BigInt(b.historyId)?-1:BigInt(a.historyId)>BigInt(b.historyId)?1:0)};
      if(seen.has(result.nextPageToken))throw new GmailWatchError(502,'The original Gmail history repeated a page token; no partial cursor was returned.');seen.add(result.nextPageToken);pageToken=result.nextPageToken;
    }
    throw new GmailWatchError(502,'The original Gmail history exceeds 20 pages; no partial cursor was returned.');
  }
}
