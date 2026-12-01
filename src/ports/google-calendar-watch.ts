import { createHash } from 'node:crypto';
import { z } from 'zod';

// GoogleApis@93e74520dcababb23642937107e5e6e1b8097405 (Apache-2.0):
// Calendar events.list/watch, calendarList.get, channels.stop and OAuth2 userinfo.get.
// Fixed original methods/Channel contracts: third_party/GoogleApis/CALENDAR-WATCH-SOURCES.json.
const env=z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/);
const email=z.string().trim().max(320).regex(/^[^\s@\p{Cc}]+@[^\s@\p{Cc}]+\.[^\s@\p{Cc}]+$/u).transform(value=>value.toLowerCase());
const origin=z.string().max(2048).refine(value=>{const url=URL.parse(value);return !!url&&url.protocol==='https:'&&!url.username&&!url.password&&url.pathname==='/'&&!url.search&&!url.hash;}).transform(value=>new URL(value).origin);
export const calendarProfileSchema=z.object({id:z.string().regex(/^[a-z][a-z0-9-]{0,47}$/),account:email,calendarId:z.string().min(1).max(1024).refine(value=>value!=='primary'&&!/[\p{Cc}]/u.test(value)),accessTokenEnv:env,callbackSecretEnv:env,callbackOrigin:origin,channelMinutes:z.number().int().min(10).max(1440).default(1440)}).strict();
export const calendarWatchProfilesSchema=z.array(calendarProfileSchema).max(32).default([]).superRefine((rows,context)=>{if(new Set(rows.map(row=>row.id)).size!==rows.length||new Set(rows.map(row=>JSON.stringify([row.account,row.calendarId]))).size!==rows.length)context.addIssue({code:'custom',message:'Configure each original calendar/account and profile ID once.'});});
export type CalendarWatchProfile=z.output<typeof calendarProfileSchema>;
export const calendarSyncToken=z.string().min(1).max(8192).refine(value=>!/[\p{Cc}]/u.test(value));
export const calendarChangeSchema=z.object({eventId:z.string().min(1).max(1024),version:z.string().regex(/^[a-f0-9]{64}$/),change:z.enum(['updated','cancelled']),updatedAt:z.string().max(100).optional()}).strict();
export type CalendarChange=z.output<typeof calendarChangeSchema>;
export type CalendarChannel={id:string;resourceId:string;expiration:number};
export class CalendarWatchError extends Error{constructor(readonly status:number,message:string,readonly uncertain=false,readonly retryAt?:number){super(message);}}
async function json(response:Response,maximum:number,signal:AbortSignal):Promise<unknown>{
  if(Number(response.headers.get('content-length'))>maximum){await response.body?.cancel();throw new CalendarWatchError(502,'The calendar metadata response exceeds its bound.');}
  const reader=response.body?.getReader();if(!reader)throw new CalendarWatchError(502,'The calendar metadata response is missing.');const parts:Uint8Array[]=[];let bytes=0;
  try{for(;;){signal.throwIfAborted();const part=await reader.read();if(part.done)break;bytes+=part.value.length;if(bytes>maximum)throw new CalendarWatchError(502,'The calendar metadata response exceeds its bound.');parts.push(part.value);}return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(parts,bytes)));}
  catch(error){if(error instanceof CalendarWatchError)throw error;throw new CalendarWatchError(502,'The original calendar metadata could not be read.');}
  finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
const event=z.object({id:z.string().min(1).max(1024),etag:z.string().min(1).max(1024),status:z.enum(['confirmed','tentative','cancelled']).optional(),updated:z.string().max(100).optional()});
const pageSchema=z.object({items:z.array(event).max(2500).optional(),nextPageToken:z.string().min(1).max(8192).optional(),nextSyncToken:calendarSyncToken.optional()});
export class GoogleCalendarWatchProvider{
  constructor(private send:typeof fetch=fetch){}
  private token(profile:CalendarWatchProfile){const token=process.env[profile.accessTokenEnv];if(!token||!/^[\x21-\x7e]{1,8192}$/.test(token))throw new CalendarWatchError(503,'The original calendar OAuth access token is unavailable.');return token;}
  private async request(path:string,token:string,signal:AbortSignal,body?:object,missing=false){
    signal.throwIfAborted();let response:Response;
    try{response=await this.send('https://www.googleapis.com'+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),redirect:'error',signal});}
    catch{throw new CalendarWatchError(503,body?'The original calendar mutation outcome is unknown.':'The original calendar read is unconfirmed.',body!==undefined);}
    if(!response.ok&&!(missing&&[404,410].includes(response.status))){const retry=response.headers.get('retry-after'),seconds=Number(retry),retryAt=response.status===429?Date.now()+Math.min(3600000,Math.max(30000,retry!==null&&Number.isFinite(seconds)?seconds*1000:60000)):undefined;await response.body?.cancel();throw new CalendarWatchError(response.status,'The original calendar request was refused (HTTP '+response.status+').',body!==undefined&&(response.status===408||response.status>=500),retryAt);}
    return response;
  }
  private async original(profile:CalendarWatchProfile,token:string,signal:AbortSignal){
    const user=z.object({email,verified_email:z.literal(true)}).safeParse(await json(await this.request('/oauth2/v2/userinfo',token,signal),128*1024,signal));
    if(!user.success||user.data.email!==profile.account)throw new CalendarWatchError(409,'The original verified calendar account does not match this OAuth token.');
    const calendar=z.object({id:z.string(),accessRole:z.enum(['owner','writer','reader'])}).safeParse(await json(await this.request('/calendar/v3/users/me/calendarList/'+encodeURIComponent(profile.calendarId)+'?fields=id,accessRole',token,signal),128*1024,signal));
    if(!calendar.success||calendar.data.id!==profile.calendarId)throw new CalendarWatchError(409,'The exact original calendar or readable access is unavailable.');
  }
  async verifyAccount(raw:CalendarWatchProfile,signal:AbortSignal){const profile=calendarProfileSchema.parse(raw),deadline=AbortSignal.any([signal,AbortSignal.timeout(30000)]);await this.original(profile,this.token(profile),deadline);}
  async watch(raw:CalendarWatchProfile,input:{id:string;token:string;expiration:number},signal:AbortSignal):Promise<CalendarChannel>{
    const profile=calendarProfileSchema.parse(raw),deadline=AbortSignal.any([signal,AbortSignal.timeout(45000)]),token=this.token(profile);
    if(!z.string().uuid().safeParse(input.id).success||!/^[A-Za-z0-9_-]{43}$/.test(input.token)||!Number.isSafeInteger(input.expiration)||input.expiration<=Date.now())throw new CalendarWatchError(400,'Use the original prepared calendar channel.');
    await this.original(profile,token,deadline);
    const response=await this.request('/calendar/v3/calendars/'+encodeURIComponent(profile.calendarId)+'/events/watch',token,deadline,{id:input.id,type:'web_hook',address:profile.callbackOrigin+'/hooks/calendar/'+profile.id,token:input.token,expiration:String(input.expiration)});
    try{const row=z.object({id:z.string().uuid(),resourceId:z.string().min(1).max(1024),expiration:z.string().regex(/^[0-9]{1,16}$/)}).parse(await json(response,128*1024,deadline)),expiration=Number(row.expiration);if(row.id!==input.id||!Number.isSafeInteger(expiration)||expiration<=Date.now()||expiration>input.expiration+60000)throw new Error('Original calendar channel result differs.');return {id:row.id,resourceId:row.resourceId,expiration};}
    catch{throw new CalendarWatchError(502,'The original calendar channel may exist, but its returned resource or expiry is unconfirmed.',true);}
  }
  async stop(raw:CalendarWatchProfile,input:{id:string;resourceId:string},signal:AbortSignal){
    const profile=calendarProfileSchema.parse(raw),deadline=AbortSignal.any([signal,AbortSignal.timeout(45000)]),token=this.token(profile);
    if(!z.string().uuid().safeParse(input.id).success||!input.resourceId||input.resourceId.length>1024)throw new CalendarWatchError(400,'Use the exact original channel and resource identity.');
    await this.original(profile,token,deadline);const response=await this.request('/calendar/v3/channels/stop',token,deadline,{id:input.id,resourceId:input.resourceId},true);await response.body?.cancel();
  }
  async changes(raw:CalendarWatchProfile,cursor:string|undefined,signal:AbortSignal):Promise<{cursor:string;events:CalendarChange[]}>{
    const profile=calendarProfileSchema.parse(raw),deadline=AbortSignal.any([signal,AbortSignal.timeout(120000)]),token=this.token(profile);if(cursor!==undefined)calendarSyncToken.parse(cursor);await this.original(profile,token,deadline);
    const seen=new Set<string>(),events=new Map<string,CalendarChange>();let next:string|undefined;
    for(let page=0;page<20;page++){
      const query=new URLSearchParams({maxResults:'250',showDeleted:'true',singleEvents:'false',fields:'items(id,etag,status,updated),nextPageToken,nextSyncToken'});if(cursor)query.set('syncToken',cursor);if(next)query.set('pageToken',next);
      const result=pageSchema.safeParse(await json(await this.request('/calendar/v3/calendars/'+encodeURIComponent(profile.calendarId)+'/events?'+query,token,deadline),2*1024*1024,deadline));
      if(!result.success)throw new CalendarWatchError(502,'The original calendar delta is incomplete or unsupported; its cursor was retained.');
      for(const row of result.data.items??[]){const version=createHash('sha256').update(JSON.stringify([row.etag,row.status??'confirmed'])).digest('hex'),change:CalendarChange={eventId:row.id,version,change:row.status==='cancelled'?'cancelled':'updated',...(row.updated?{updatedAt:row.updated}:{})};events.set(JSON.stringify([row.id,version]),change);if(events.size>5000)throw new CalendarWatchError(502,'The original calendar delta exceeds 5000 events; no partial cursor was returned.');}
      if(result.data.nextPageToken){if(result.data.nextSyncToken||seen.has(result.data.nextPageToken))throw new CalendarWatchError(502,'The original calendar delta repeated or contradicted a page cursor.');seen.add(result.data.nextPageToken);next=result.data.nextPageToken;continue;}
      if(!result.data.nextSyncToken)throw new CalendarWatchError(502,'The original calendar delta omitted its complete sync token.');return {cursor:result.data.nextSyncToken,events:[...events.values()]};
    }
    throw new CalendarWatchError(502,'The original calendar delta exceeds 20 pages; no partial cursor was returned.');
  }
}
