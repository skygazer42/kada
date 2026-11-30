import { createHash,createHmac,timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { eventWebhookPath,type EventWebhookConfig } from './config.js';
import { rawBody,WebhookError } from './github-webhook.js';
import { RoutineError,type LocalRoutines } from './routines.js';
import {unmatchedPayloadField} from './webhook-payload-filter.js';

export function selectedWebhookField(payload:unknown,path:string):unknown {
  let value=payload;
  for(const part of eventWebhookPath(path)){
    if(!value||typeof value!=='object'||!Object.hasOwn(value,part)||Array.isArray(value)&&!/^(?:0|[1-9]\d*)$/.test(part))throw new WebhookError(400,'A selected webhook field is missing.');
    value=(value as Record<string,unknown>)[part];
  }
  return value;
}

export async function eventWebhook(request:IncomingMessage,path:string,grants:readonly EventWebhookConfig[],routines:Pick<LocalRoutines,'receiveEvent'>) {
  if(!path.startsWith('/hooks/events/'))return;
  try {
    const match=/^\/hooks\/events\/([A-Za-z0-9_-]{1,120})$/.exec(path),grant=match&&grants.find(entry=>entry.id===match[1]);
    if(!grant)throw new WebhookError(404,'Webhook not found.');
    if(request.method!=='POST')throw new WebhookError(405,'Use POST for this webhook.');
    const secret=process.env[grant.secretEnv];if(!secret)throw new WebhookError(503,'Webhook credentials are unavailable.');
    const signature=request.headers['x-kada-signature-256'];
    if(typeof signature!=='string'||!/^sha256=[a-f0-9]{64}$/.test(signature))throw new WebhookError(401,'Invalid webhook signature.');
    const raw=await rawBody(request),expected=createHmac('sha256',secret).update(raw).digest();
    if(!timingSafeEqual(Buffer.from(signature.slice(7),'hex'),expected))throw new WebhookError(401,'Invalid webhook signature.');
    if(request.headers['content-type']?.split(';')[0]?.trim().toLowerCase()!=='application/json'||request.headers['content-encoding']&&request.headers['content-encoding']!=='identity')throw new WebhookError(415,'Expected an uncompressed application/json webhook.');
    let payload:unknown;try{payload=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));}catch{throw new WebhookError(400,'Invalid webhook JSON.');}
    if(!payload||typeof payload!=='object'||Array.isArray(payload))throw new WebhookError(400,'Provide a JSON object webhook.');
    const deliveryId=selectedWebhookField(payload,grant.eventIdPath);
    if(typeof deliveryId!=='string'||!/^[A-Za-z0-9_-]{1,120}$/.test(deliveryId))throw new WebhookError(400,'Provide the original stable webhook event ID.');
    if(unmatchedPayloadField(grant.payloadFilter,payload)!==null)return {status:200,data:{accepted:false,filtered:true}};
    const data=Object.fromEntries(Object.entries(grant.fields).map(([name,pointer])=>[name,selectedWebhookField(payload,pointer)]));
    const eventId='webhook-'+createHash('sha256').update(JSON.stringify([grant.id,deliveryId])).digest('hex');
    const result=await routines.receiveEvent(grant.routineId,{source:'webhook',type:grant.type,eventId,data},grant.revision,{id:grant.id,deliveryId});
    return {status:result.outcome==='accepted'?202:200,data:{accepted:result.outcome==='accepted'}};
  } catch(error) {
    if(error instanceof WebhookError)return {status:error.status,data:{error:error.message}};
    if(error instanceof RoutineError)return {status:error.status,data:{error:'The original webhook rule or selected fields cannot accept this event.'}};
    return {status:503,data:{error:'Webhook admission could not be confirmed. Retry the original signed delivery.'}};
  }
}
