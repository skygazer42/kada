import { createHmac,timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { z } from 'zod';
import type { AppEventComposioConfig } from './config.js';
import { rawBody,WebhookError } from './github-webhook.js';
import type { AppTriggerEvent } from './ports/app-trigger-broker.js';
import type { AppEventSubscriptions } from './app-event-subscriptions.js';

// Source app-events.ts signatureHeaders/verifyComposioSignature/composioWebhook/routeEnvelope/statusBody.
// OpenMausBot fixed Apache-2.0 originals: third_party/OpenMausBot/DIRECT-TRIGGER-SOURCES.json.
const envelopeSchema=z.object({id:z.string().min(1).max(200),type:z.string().min(1).max(200),timestamp:z.string().max(100).optional(),metadata:z.record(z.string(),z.unknown()).optional(),data:z.record(z.string(),z.unknown()).optional()});
const text=(value:unknown)=>typeof value==='string'&&value.length>0&&value.length<=200?value:undefined;
function signatureHeaders(headers:IncomingMessage['headers'],now:number){
  const id=headers['webhook-id'],timestamp=headers['webhook-timestamp'],signatures=headers['webhook-signature'];
  if(typeof id!=='string'||!/^[\x21-\x7e]{1,200}$/.test(id)||typeof timestamp!=='string'||!/^\d{1,12}$/.test(timestamp)||Math.abs(now/1000-Number(timestamp))>300||typeof signatures!=='string'||signatures.length>4096)throw new WebhookError(401,'Invalid or expired Composio delivery signature.');
  return {id,timestamp,signatures};
}
export function verifyComposioSignature(headers:IncomingMessage['headers'],body:Buffer,secret:string,now=Date.now()){
  const {id,timestamp,signatures}=signatureHeaders(headers,now);
  const expected=createHmac('sha256',secret).update(id+'.'+timestamp+'.').update(body).digest();
  for(const part of signatures.split(' ')){if(!part.startsWith('v1,')||!/^[A-Za-z0-9+/]+={0,2}$/.test(part.slice(3)))continue;const candidate=Buffer.from(part.slice(3),'base64');if(candidate.length===expected.length&&timingSafeEqual(candidate,expected))return {id,timestamp:Number(timestamp)*1000};}
  throw new WebhookError(401,'Invalid Composio delivery signature.');
}
export function composioEvent(raw:unknown,config:AppEventComposioConfig,signed:{id:string;timestamp:number},now=Date.now()):AppTriggerEvent|undefined{
  const parsed=envelopeSchema.safeParse(raw);if(!parsed.success||parsed.data.id!==signed.id)throw new WebhookError(400,'Provide the original signed Composio V3 envelope.');
  const envelope=parsed.data,metadata=envelope.metadata??{},data=envelope.data??{};
  const time=envelope.timestamp===undefined?signed.timestamp:Date.parse(envelope.timestamp);if(!Number.isFinite(time)||time>now+300000)throw new WebhookError(400,'Provide the original Composio event time.');
  const receivedAt=envelope.timestamp===undefined?now:Math.min(now,time),type=envelope.type;
  const user=type==='composio.trigger.message'?metadata.user_id:type==='composio.connected_account.expired'?data.user_id??metadata.user_id:metadata.user_id??data.user_id;if(user!==undefined&&user!==null&&user!==config.userId)return;
  const base={id:envelope.id,receivedAt};
  if(type==='composio.trigger.message'){
    const triggerId=text(metadata.trigger_id),account=text(metadata.connected_account_id);if(!triggerId||!/^[A-Za-z0-9_-]{1,128}$/.test(triggerId))throw new WebhookError(400,'Provide the original Composio trigger identity.');if(account&&!config.accountIds.includes(account))return;
    const selected=Object.fromEntries(['trigger_slug','trigger_id','connected_account_id','user_id','log_id'].flatMap(key=>text(metadata[key])?[[key,metadata[key]]]:[]));return {...base,kind:'message',triggerId,event:{id:envelope.id,type,metadata:selected,data}};
  }
  if(type==='composio.trigger.disabled'){const triggerId=text(metadata.trigger_id)??text(data.trigger_id)??text(data.id);if(!triggerId||!/^[A-Za-z0-9_-]{1,128}$/.test(triggerId))throw new WebhookError(400,'Provide the original disabled trigger identity.');return {...base,kind:'trigger_disabled',triggerId,event:{id:envelope.id,type,data:{trigger_id:triggerId}}};}
  if(type==='composio.connected_account.expired'){const account=text(data.id)??text(metadata.connected_account_id);if(!account||!config.accountIds.includes(account))return;return {...base,kind:'account_expired',triggerId:null,event:{id:envelope.id,type,data:{connected_account_id:account}}};}
}
export async function composioWebhook(request:IncomingMessage,path:string,config:AppEventComposioConfig|undefined,subscriptions:Pick<AppEventSubscriptions,'receiveDirect'>){
  if(path!=='/hooks/composio')return;
  try{
    if(!config||request.headers.host!==new URL(config.callbackOrigin).host)throw new WebhookError(404,'Composio callback unavailable.');
    if(request.method!=='POST')throw new WebhookError(405,'Use POST for this callback.');
    if(request.headers['content-type']?.split(';')[0]?.trim().toLowerCase()!=='application/json'||request.headers['content-encoding']&&request.headers['content-encoding']!=='identity')throw new WebhookError(415,'Expected an uncompressed JSON callback.');
    const secret=process.env[config.webhookSecretEnv];if(!secret||Buffer.byteLength(secret)>8192)throw new WebhookError(503,'Composio callback credentials unavailable.');
    signatureHeaders(request.headers,Date.now());
    const body=await rawBody(request),signed=verifyComposioSignature(request.headers,body,secret);let raw:unknown;try{raw=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(body));}catch{throw new WebhookError(400,'Invalid Composio JSON envelope.');}
    const event=composioEvent(raw,config,signed);if(!event)return {status:200,data:{received:true,accepted:false}};
    const result=await subscriptions.receiveDirect(event);return {status:200,data:{received:true,accepted:result.accepted}};
  }catch(error){if(error instanceof WebhookError)return {status:error.status,data:{error:error.message}};return {status:503,data:{error:'Original event admission is not confirmed. Retry the same signed Composio event.'}};}
}
