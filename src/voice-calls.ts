import { createHash } from 'node:crypto';
import { defineDoc, type Harness } from '@earendil-works/pi-durable';
import type { Context } from '@earendil-works/chord';
import { z } from 'zod';
import type { RealtimeVoiceConfig } from './config.js';
import { redactCredentials } from './util.js';

// Codync voice session/tool/transcript contracts adapted to the original Pi conversation.
// Source: third_party/Codync/VOICE-SOURCES.json. No separate voice Agent runtime.
const lineSchema=z.object({id:z.string().uuid(),from:z.enum(['user','voice']),text:z.string().trim().min(1).max(16000),at:z.number().int().nonnegative()}).strict();
export type CallLine=z.output<typeof lineSchema>;
const voiceBudget=z.object({maxEstimatedCostUsd:z.number().positive().max(1000),maxDurationMs:z.number().int().positive().max(24*60*60000),maxTotalTokens:z.number().int().positive().optional()}).strict();
const memberScope=z.object({id:z.string().uuid(),revision:z.number().int().positive(),workspace:z.string().min(1).max(8192)}).strict();
export const voiceTargetSchema=z.discriminatedUnion('kind',[
  z.object({kind:z.literal('chat')}).strict(),
  z.object({kind:z.literal('room'),roomRevision:z.number().int().positive(),memberId:z.string().uuid(),memberRevision:z.number().int().positive(),budget:voiceBudget.optional(),scope:z.array(memberScope).min(2).max(8).optional()}).strict(),
]);
export type VoiceTarget=z.output<typeof voiceTargetSchema>;
export type VoiceUsage={estimatedCostUsd:number;totalTokens:number};
export type VoiceWorkBudget=z.output<typeof voiceBudget>;
export type VoiceCall={id:string;createdAt:number;expiresAt:number;endedAt?:number;binding?:string;sessions:number;lines:CallLine[];sent:string[];
  target?:VoiceTarget;usageStart?:VoiceUsage;workBudget?:VoiceWorkBudget;
  tools:Record<string,{hash:string;message?:string;lineIds?:string[];result?:unknown}>};
export const RealtimeVoiceCalls=defineDoc<{calls:Record<string,VoiceCall>}>({scope:'session',kind:'local.realtime_voice_calls',version:1,initial:()=>({calls:{}}),checkpointWhen:()=>true});
export class VoiceCallError extends Error{constructor(readonly status:number,message:string){super(message);}}
export const voiceCallId=(input:unknown)=>{if(typeof input!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(input))throw new VoiceCallError(400,'Provide the original voice call ID.');return input;};
const key=(id:string)=>'call:'+id;
function active(call:VoiceCall|undefined){if(!call||call.endedAt||Date.now()>=call.expiresAt)throw new VoiceCallError(409,'The original voice call ended or expired.');return call;}
function authorized(call:VoiceCall|undefined,binding?:string){if(call&&call.binding!==binding)throw new VoiceCallError(403,'This voice call belongs to another original device or owner session.');return call;}
function addLines(call:VoiceCall,input:unknown){
  const parsed=z.array(lineSchema).max(40).safeParse(input);if(!parsed.success)throw new VoiceCallError(400,'Provide bounded original voice transcript lines.');
  for(const line of parsed.data){
    const previous=call.lines.find(item=>item.id===line.id);
    if(previous){if(previous.from!==line.from||previous.text!==line.text||previous.at!==line.at)throw new VoiceCallError(409,'A voice transcript line already has different content.');continue;}
    if(call.lines.length>=1200||call.lines.reduce((sum,item)=>sum+item.text.length,0)+line.text.length>512000)throw new VoiceCallError(409,'This call reached its transcript limit. End it before starting another.');
    call.lines.push(line);
  }
}
export const voiceCallTools=[
  {name:'send_to_bot',description:'Send the person’s newly transcribed words to this original Pi assistant. The actual reply arrives later. Do not send from voice responses, history, reports or silence.',parameters:{type:'object',properties:{text:{type:'string'}},required:['text'],additionalProperties:false}},
  {name:'bot_status',description:'Read the original assistant state. Approvals, confirmation, login and budget decisions remain in its original owner interface.',parameters:{type:'object',properties:{},additionalProperties:false}},
  {name:'recent_messages',description:'Read at most 20 actual assistant results from the original requests submitted by this call. Other conversations or team work are not returned.',parameters:{type:'object',properties:{count:{type:'integer',minimum:1,maximum:20}},additionalProperties:false}},
];
export function voiceTarget(input:unknown):VoiceTarget{const result=voiceTargetSchema.safeParse(input);if(!result.success)throw new VoiceCallError(400,'Choose the original voice conversation or exact team/member revision and explicit work budget.');return result.data;}
export const voiceScopeHash=(target:VoiceTarget)=>createHash('sha256').update(JSON.stringify(voiceTarget(target))).digest('hex');
export async function beginVoiceCall(harness:Harness,id:string,settings:RealtimeVoiceConfig,context:Context,binding?:string,target?:VoiceTarget,usageStart?:VoiceUsage,workBudget?:VoiceWorkBudget){
  return harness.commit(async tx=>{
    const state=await tx.doc(RealtimeVoiceCalls);let call=authorized(state.calls[key(id)],binding);
    if(call&&target&&voiceScopeHash(call.target??{kind:'chat'})!==voiceScopeHash(target))throw new VoiceCallError(409,'The original voice target, member, revision or budget changed. End it before selecting another.');
    if(!call){if(Object.values(state.calls).some(item=>!item.endedAt&&Date.now()<item.expiresAt))throw new VoiceCallError(409,'End the current call before starting a second microphone session.');if(Object.keys(state.calls).length>=256)throw new VoiceCallError(409,'This conversation reached its retained voice-call limit.');call={id,createdAt:Date.now(),expiresAt:Date.now()+settings.maxDurationMinutes*60000,...(binding?{binding}:{}),...(target?{target:voiceTarget(target)}:{}),...(usageStart?{usageStart:{...usageStart}}:{}),...(workBudget?{workBudget:voiceBudget.parse(workBudget)}:{}),sessions:0,lines:[],sent:[],tools:{}};state.calls[key(id)]=call;}
    active(call);if(call.sessions>=12)throw new VoiceCallError(409,'This call reached its provider-session limit.');call.sessions++;
    return {expiresAt:call.expiresAt,lines:call.lines.slice(-30).map(item=>({from:item.from,text:redactCredentials(item.text)}))};
  },context);
}
export function recordVoiceLines(harness:Harness,id:string,lines:unknown,context:Context,binding?:string){return harness.commit(async tx=>{const call=active(authorized((await tx.doc(RealtimeVoiceCalls)).calls[key(id)],binding));addLines(call,lines);return {recorded:true};},context);}
export function endVoiceCall(harness:Harness,id:string,lines:unknown,context:Context,binding?:string){return harness.commit(async tx=>{const call=authorized((await tx.doc(RealtimeVoiceCalls)).calls[key(id)],binding);if(!call)throw new VoiceCallError(404,'Original voice call not found.');if(call.endedAt)return {ended:true};addLines(call,lines);call.endedAt=Date.now();return {ended:true};},context);}
export async function voiceToolClaim(harness:Harness,id:string,input:unknown,context:Context,binding?:string){
  const parsed=z.object({id:z.string().regex(/^[A-Za-z0-9_-]{1,120}$/),name:z.enum(['send_to_bot','bot_status','recent_messages']),arguments:z.record(z.string(),z.unknown()),lines:z.array(lineSchema).max(40),lineIds:z.array(z.string().uuid()).max(1200).optional()}).strict().safeParse(input);
  if(!parsed.success)throw new VoiceCallError(400,'Provide the original provider tool call and transcript.');
  const value=parsed.data;
  if(value.lineIds!==undefined&&(value.name!=='send_to_bot'||new Set(value.lineIds).size!==value.lineIds.length))throw new VoiceCallError(400,'Only an original spoken instruction selects distinct user transcript lines.');
  if(value.name==='send_to_bot'&&(!z.object({text:z.string().min(1).max(32000)}).strict().safeParse(value.arguments).success)||value.name==='bot_status'&&Object.keys(value.arguments).length||value.name==='recent_messages'&&!z.object({count:z.number().int().min(1).max(20).optional()}).strict().safeParse(value.arguments).success)throw new VoiceCallError(400,'Unsupported voice tool parameters.');
  const fingerprint=createHash('sha256').update(JSON.stringify([value.name,value.arguments,...(value.lineIds===undefined?[]:[{lineIds:value.lineIds}])])).digest('hex');
  return harness.commit(async tx=>{
    const call=active(authorized((await tx.doc(RealtimeVoiceCalls)).calls[key(id)],binding));addLines(call,value.lines);
    let receipt=call.tools[value.id];
    if(receipt){if(receipt.hash!==fingerprint)throw new VoiceCallError(409,'The voice tool call changed.');return {value,receipt:JSON.parse(JSON.stringify(receipt)) as typeof receipt};}
    receipt={hash:fingerprint};
    if(value.name==='send_to_bot'){
      const reserved=new Set(Object.values(call.tools).flatMap(item=>item.lineIds??[])),available=call.lines.filter(line=>line.from==='user'&&!call.sent.includes(line.id)&&!reserved.has(line.id));
      const said=value.lineIds===undefined?available:value.lineIds.map(id=>available.find(line=>line.id===id));
      if(said.some(line=>!line))throw new VoiceCallError(409,'An original selected spoken line is missing or already belongs to another request.');
      if(!said.length)throw new VoiceCallError(409,'No new words from the person are available to send.');
      const message=said.map(line=>line!.text).join('\n');if(message.length>32000)throw new VoiceCallError(400,'Send a shorter spoken instruction.');
      receipt.message=message;receipt.lineIds=said.map(line=>line!.id);
    }
    call.tools[value.id]=receipt;return {value,receipt:JSON.parse(JSON.stringify(receipt)) as typeof receipt};
  },context);
}
export function voiceToolDone(harness:Harness,id:string,toolId:string,result:unknown,context:Context,binding?:string){return harness.commit(async tx=>{const call=authorized((await tx.doc(RealtimeVoiceCalls)).calls[key(id)],binding),receipt=call?.tools[toolId];if(!call||!receipt)throw new VoiceCallError(409,'The original voice tool receipt is unavailable.');receipt.result=result;for(const line of receipt.lineIds??[])if(!call.sent.includes(line))call.sent.push(line);return result;},context);}
export function requireVoiceCall(harness:Harness,id:string,context:Context,binding?:string){return harness.commit(async tx=>{const call=active(authorized((await tx.doc(RealtimeVoiceCalls)).calls[key(id)],binding));return {expiresAt:call.expiresAt};},context);}
export function readVoiceCall(harness:Harness,id:string,context:Context,binding?:string,ending=false){return harness.commit(async tx=>{const saved=authorized((await tx.doc(RealtimeVoiceCalls)).calls[key(id)],binding);if(!saved)throw new VoiceCallError(404,'Original voice call not found.');const call=ending?saved:active(saved);return structuredClone(call);},context);}
export function currentVoiceCall(harness:Harness,context:Context,binding?:string){return harness.commit(async tx=>{const calls=Object.values((await tx.doc(RealtimeVoiceCalls)).calls).filter(call=>!call.endedAt&&Date.now()<call.expiresAt),own=calls.find(call=>call.binding===binding);return {current:own?{id:own.id,expiresAt:own.expiresAt}:null,busy:calls.length>0&&!own};},context);}

export async function mintRealtimeVoice(settings:RealtimeVoiceConfig){
  const token=process.env[settings.tokenEnv];if(!token||!token.trim()||token.length>8192||/[\r\n]/.test(token))throw new VoiceCallError(503,'The configured realtime voice provider key is unavailable.');
  let response:Response;
  const gemini=settings.provider==='gemini';
  try{response=await fetch(gemini?'https://generativelanguage.googleapis.com/v1alpha/auth_tokens':'https://api.openai.com/v1/realtime/client_secrets',{
    method:'POST',headers:{...(gemini?{'x-goog-api-key':token}:{Authorization:'Bearer '+token}),'Content-Type':'application/json'},
    body:JSON.stringify(gemini?{uses:1,expireTime:new Date(Date.now()+30*60000).toISOString(),newSessionExpireTime:new Date(Date.now()+60000).toISOString()}:{expires_after:{anchor:'created_at',seconds:600},session:{type:'realtime',model:settings.model,audio:{output:{voice:settings.voice}}}}),redirect:'error',signal:AbortSignal.timeout(15000)});}
  catch{throw new VoiceCallError(502,'The realtime voice provider could not be reached.');}
  if(!response.ok){await response.body?.cancel();throw new VoiceCallError(502,'The realtime voice provider refused the session (HTTP '+response.status+').');}
  const value=await response.json() as {value?:unknown;name?:unknown},credential=gemini?value.name:value.value;
  if(typeof credential!=='string'||!credential||credential.length>8192)throw new VoiceCallError(502,'The realtime provider returned no usable ephemeral credential.');return credential;
}
