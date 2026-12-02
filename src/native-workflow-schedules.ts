import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { LocalRuntime } from './runtime.js';
import type { RemoteDevice } from './remote.js';
import type { Routine, RoutineInput } from './routines.js';
import { RoomError } from './assistant-rooms.js';
import { originalWorkflowDefinition, type WorkflowEditorGrant } from './native-workflow-editors.js';
import { stableJson } from './routine-fingerprint.js';

// Original team-routines contracts on Pi LocalRoutines; no native scheduler or operation store.
// Fixed references: third_party/Suparagent/NATIVE-WORKFLOW-CONTINUITY-SOURCES.json.
const requestId=z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),localId=z.string().regex(/^[a-z][a-z0-9-]{0,47}$/),revision=z.number().int().safe().nonnegative();
const member=z.object({id:z.string().uuid(),revision:revision.positive(),workspace:z.string().min(1)}).strict();
const content={objective:z.string().trim().min(1).max(8000),memberId:z.string().uuid(),workflow:z.object({id:localId,revision:revision.positive()}).strict(),
  scope:z.array(member).min(2).max(8),budget:z.object({maxEstimatedCostUsd:z.number().finite().positive(),maxDurationMs:revision.positive(),maxTotalTokens:revision.positive().optional()}).strict(),
  schedule:z.record(z.string(),z.unknown()),input:z.record(z.string(),z.unknown()).optional(),continuity:z.boolean(),missedPolicy:z.enum(['run_once','skip']),budgetPolicy:z.enum(['pause','skip']),
  event:z.object({source:z.literal('webhook'),type:z.string().min(1).max(120),equals:z.record(z.string(),z.union([z.string(),z.number().finite(),z.boolean(),z.null()]))}).strict().optional(),
  message:z.object({taskId:z.string().uuid(),keyword:z.string().trim().min(1).max(200)}).strict().optional()};
const base={id:localId,requestId,revision,room_revision:revision.positive()};
export const workflowScheduleSaveSchema=z.discriminatedUnion('operation',[
  z.object({...base,operation:z.enum(['create','update']),...content}).strict(),
  z.object({...base,operation:z.enum(['pause','resume','cancel','run'])}).strict(),
]);
export const workflowScheduleActionSchema=z.discriminatedUnion('action',[
  z.object({action:z.literal('state'),body:z.object({}).strict()}).strict(),
  z.object({action:z.literal('detail'),body:z.object({id:localId}).strict()}).strict(),
  z.object({action:z.literal('save'),body:workflowScheduleSaveSchema}).strict(),
  z.object({action:z.literal('receipt'),body:z.object({input:workflowScheduleSaveSchema}).strict()}).strict(),
]);
type Save=z.output<typeof workflowScheduleSaveSchema>;
const digest=(value:unknown)=>createHash('sha256').update(stableJson(value)).digest('hex');
function identity(pairingId:string,roomId:string,grantId:string,id:string){return {pairingId,roomId,grantId,localId:id};}
function ruleId(origin:ReturnType<typeof identity>){return 'native-schedule-'+digest(origin);}
function requestKey(origin:ReturnType<typeof identity>,body:Save){return 'native-schedule-'+digest([origin,body.operation,body.requestId]);}
function belongs(rule:Routine,origin:ReturnType<typeof identity>){return rule.originNative!==undefined&&stableJson(rule.originNative)===stableJson(origin)&&rule.room?.id===origin.roomId;}
function visible(rule:Routine){return originalWorkflowDefinition({...rule,id:rule.originNative!.localId,nativeRuleId:rule.id});}
function definition(workspace:string,origin:ReturnType<typeof identity>,body:Extract<Save,{operation:'create'|'update'}>):RoutineInput{
  return {id:ruleId(origin),action:'room',workspace,objective:body.objective,room:{id:origin.roomId,revision:body.room_revision,memberId:body.memberId},
    workflow:{...body.workflow,scope:body.scope,...(body.input===undefined?{}:{input:body.input})},budget:body.budget,schedule:body.schedule as RoutineInput['schedule'],
    originNative:origin,continuity:body.continuity,missedPolicy:body.missedPolicy,budgetPolicy:body.budgetPolicy,overlapPolicy:'skip',
    ...(body.event?{event:body.event}:{}),...(body.message?{message:body.message}:{})};
}
async function originalRule(runtime:LocalRuntime,origin:ReturnType<typeof identity>){
  const rule=(await runtime.routines.list()).find(row=>row.id===ruleId(origin));
  if(!rule||!belongs(rule,origin))throw new RoomError(404,'The original native scheduling rule is unavailable.');return rule;
}
function result(roomId:string,grantId:string,body:Save,rule:Pick<Routine,'revision'|'status'>){return {roomId,grantId,requestId:body.requestId,id:body.id,operation:body.operation,revision:rule.revision,roomRevision:body.room_revision,status:rule.status,recorded:true};}
export async function nativeScheduleReceipt(runtime:LocalRuntime,roomId:string,grantId:string,pairingId:string,body:Save){
  const origin=identity(pairingId,roomId,grantId,body.id),id=ruleId(origin),request=requestKey(origin,body);let rule:Routine|undefined;
  if(body.operation==='create'){
    const meta=await runtime.metadata(roomId);rule=await runtime.routines.createReceipt(id,definition(meta.workspace,origin,body),undefined,'scheduled');
  }else if(body.operation==='run'){
    const original=await runtime.routines.manualOperation(id,request,body.revision);if(!original)return null;
    if(original.roomTarget?.id!==roomId||original.roomTarget.revision!==body.room_revision)throw new RoomError(409,'The original immediate run has a different team scope.');
    return {...result(roomId,grantId,body,{revision:body.revision,status:'scheduled'}),occurrenceId:original.id};
  }else{
    const recorded=await runtime.routines.updateOperation(id,request);if(!recorded)return null;
    const expected=body.operation==='update'?digest([origin,body]):JSON.stringify([body.operation,body.revision]);
    if(recorded.fingerprint!==expected)throw new RoomError(409,'This original scheduling request already has different fields.');rule=recorded.result;
  }
  if(!rule)return null;
  if(!belongs(rule,origin)||rule.room?.revision!==body.room_revision)throw new RoomError(409,'The original scheduling receipt has a different native scope.');
  return result(roomId,grantId,body,rule);
}
export async function workflowScheduleAction(runtime:LocalRuntime,grant:WorkflowEditorGrant,pairingId:string,query:z.output<typeof workflowScheduleActionSchema>,device:RemoteDevice){
  if(query.action==='state'){
    const room=await runtime.roomDetails(grant.roomId),sources=(await runtime.workflowMessageSources(grant.workspace)).filter(source=>device.sharedThreads?.some(row=>row.taskId===source.id&&row.replies));
    const rules=(await runtime.routines.list()).filter(rule=>rule.workspace===grant.workspace&&rule.originNative?.pairingId===pairingId&&rule.originNative.roomId===grant.roomId&&rule.originNative.grantId===grant.grantId);
    return originalWorkflowDefinition({id:room.id,title:room.title,workspace:grant.workspace,revision:room.revision,control:room.control,members:room.members.map(member=>({...member,workspace:member.workspace??grant.workspace})),workflows:await runtime.roomWorkflows(grant.roomId),sources,rules:rules.map(visible)});
  }
  if(query.action==='detail'){
    const rule=await originalRule(runtime,identity(pairingId,grant.roomId,grant.grantId,query.body.id));
    return {rule:visible(rule),history:(await runtime.routines.history(rule.id,true)).slice(-40).map(row=>({id:row.id,revision:row.revision,status:row.status,scheduledAt:row.scheduledAt,roomStatus:row.roomStatus,roomSummary:row.roomSummary,detail:row.detail,turnId:row.room?.turnId}))};
  }
  if(query.action==='receipt')return {roomId:grant.roomId,grantId:grant.grantId,requestId:query.body.input.requestId,result:await nativeScheduleReceipt(runtime,grant.roomId,grant.grantId,pairingId,query.body.input)};
  const body=originalWorkflowDefinition(query.body),origin=identity(pairingId,grant.roomId,grant.grantId,body.id),id=ruleId(origin),request=requestKey(origin,body);
  if(body.room_revision!==grant.revision||body.operation==='create'&&body.revision!==0||body.operation!=='create'&&body.revision<1)throw new RoomError(409,'Keep the original rule and granted team revisions.');
  const recorded=await nativeScheduleReceipt(runtime,grant.roomId,grant.grantId,pairingId,body);if(recorded)return recorded;
  if(body.operation!=='create')await originalRule(runtime,origin);
  if(body.operation==='create'||body.operation==='update'){
    if(body.message&&!device.sharedThreads?.some(row=>row.taskId===body.message!.taskId&&row.replies))throw new RoomError(403,'The message source is not explicitly shared to this original device.');
    if(body.message&&body.event)throw new RoomError(400,'Choose either a signed application event or original user-message trigger.');
    const input=definition(grant.workspace,origin,body),saved=body.operation==='create'?await runtime.routines.create(input,undefined,'scheduled',true):await runtime.routines.update(id,input,{expectedRevision:body.revision,requestId:request,inputFingerprint:digest([origin,body])});
    return result(grant.roomId,grant.grantId,body,saved);
  }
  const mutation={expectedRevision:body.revision,requestId:request};
  if(body.operation==='run'){const occurrence=await runtime.routines.runNow(id,request,body.revision);return {...result(grant.roomId,grant.grantId,body,{revision:body.revision,status:'scheduled'}),occurrenceId:occurrence.id};}
  const saved=body.operation==='cancel'?await runtime.routines.cancel(id,body.revision,request):body.operation==='pause'?await runtime.routines.pause(id,mutation):await runtime.routines.resume(id,mutation);
  return result(grant.roomId,grant.grantId,body,saved);
}
