import { createHash } from 'node:crypto';
import { z } from 'zod';
import { browserRoomWorkId,type LocalRuntime } from './runtime.js';
import { RoomError } from './assistant-rooms.js';
import type { WorkflowEditorGrant } from './native-workflow-editors.js';

// Original owner workflow run/decision/question contracts over the same Pi turn and durable receipts.
// Fixed source: Suparagent WORKFLOW-SOURCES.json and existing Kada assistant-teams owner actions.
const requestId=z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),hash=z.string().regex(/^[a-f0-9]{64}$/),positive=z.number().int().positive();
const literal=(max:number)=>z.string().min(1).max(max).refine(value=>!value.includes('\0'));
const member=z.object({id:z.string().uuid(),revision:positive,workspace:z.string().min(1)}).strict();
export const nativeWorkflowTurnId=z.string().regex(/^(?:browser|routine)-[a-f0-9]{64}$/);
const originalTarget={runRequestId:requestId.optional(),turnId:nativeWorkflowTurnId.optional()};
const oneTarget=(value:{runRequestId?:string;turnId?:string})=>Number(value.runRequestId!==undefined)+Number(value.turnId!==undefined)===1;
const run=z.object({requestId,revision:positive,memberId:z.string().uuid(),message:literal(8000),workflow:z.object({id:z.string().regex(/^[a-z][a-z0-9-]{0,47}$/),revision:positive}).strict(),budget:z.object({maxEstimatedCostUsd:z.number().finite().positive(),maxDurationMs:positive,maxTotalTokens:positive.optional()}).strict(),scope:z.array(member).min(2).max(8),input:z.record(z.string(),z.unknown()).optional()}).strict();
export const workflowRunnerMutationSchema=z.discriminatedUnion('action',[
  z.object({action:z.literal('run'),body:run}).strict(),
  z.object({action:z.literal('stop'),body:z.object({requestId,...originalTarget,version:hash}).strict().refine(oneTarget)}).strict(),
  z.object({action:z.literal('answer'),body:z.object({requestId,...originalTarget,questionId:z.string().regex(/^\d{1,20}$/),text:literal(32000)}).strict().refine(oneTarget)}).strict(),
  z.object({action:z.literal('decision'),body:z.object({requestId,...originalTarget,approvalId:z.string().regex(/^approval-\d+$/),digest:hash,decision:z.enum(['approve','reject']),notes:z.string().max(1000).refine(value=>!value.includes('\0')).optional()}).strict().refine(oneTarget)}).strict(),
]);
export const workflowRunnerActionSchema=z.union([workflowRunnerMutationSchema,z.discriminatedUnion('action',[
  z.object({action:z.literal('state'),body:z.object({}).strict()}).strict(),
  z.object({action:z.literal('history'),body:z.object({}).strict()}).strict(),
  z.object({action:z.literal('result'),body:z.object({requestId:requestId.optional(),turnId:nativeWorkflowTurnId.optional()}).strict().refine(value=>Number(value.requestId!==undefined)+Number(value.turnId!==undefined)===1)}).strict(),
  z.object({action:z.literal('receipt'),body:z.object({operation:z.enum(['run','stop','answer','decision']),input:z.record(z.string(),z.unknown())}).strict()}).strict(),
])]);
type Mutation=z.output<typeof workflowRunnerMutationSchema>;
export const workflowRunRequest=(pairingId:string,roomId:string,grantId:string,operation:string,id:string)=>'phone-flow-'+createHash('sha256').update(JSON.stringify([pairingId,roomId,grantId,operation,id])).digest('hex');
export async function workflowRunReceipt(runtime:LocalRuntime,roomId:string,grantId:string,pairingId:string,query:Mutation){
  const scoped=(operation:string,id:string)=>workflowRunRequest(pairingId,roomId,grantId,operation,id);
  if(query.action==='run')return runtime.browserRoomWorkReceipt(roomId,{...query.body,requestId:scoped('run',query.body.requestId)});
  const body=query.body,runRequest=body.turnId??scoped('run',body.runRequestId!),exact=body.turnId!==undefined;
  if(query.action==='stop')return runtime.browserRoomActionReceipt(roomId,runRequest,{kind:'stop',requestId:scoped('stop',query.body.requestId),version:query.body.version},exact);
  if(query.action==='answer')return runtime.browserRoomActionReceipt(roomId,runRequest,{kind:'answer',requestId:scoped('answer',query.body.requestId),questionId:query.body.questionId,text:query.body.text},exact);
  return runtime.browserRoomActionReceipt(roomId,runRequest,{kind:'decision',approvalId:query.body.approvalId,digest:query.body.digest,decision:query.body.decision,...(query.body.notes===undefined?{}:{notes:query.body.notes})},exact);
}
export async function performWorkflowRun(runtime:LocalRuntime,grant:WorkflowEditorGrant,pairingId:string,query:Mutation){
  const scoped=(operation:string,id:string)=>workflowRunRequest(pairingId,grant.roomId,grant.grantId,operation,id);
  if(query.action==='run'){
    if(query.body.revision!==grant.revision)throw new RoomError(409,'Use the original granted team revision.');
    await runtime.browserRoomWork(grant.workspace,grant.roomId,{...query.body,requestId:scoped('run',query.body.requestId)});
  }else{
    const turnId=query.body.turnId??browserRoomWorkId(grant.workspace,scoped('run',query.body.runRequestId!));
    if(!(await runtime.workflowNativeRuns(grant.roomId,0,turnId)).some(row=>row.turnId===turnId&&row.roomRevision===grant.revision))throw new RoomError(404,'The original run is outside this granted team revision.');
    if(query.action==='stop')await runtime.stopRoomWork(grant.roomId,turnId,{version:query.body.version,requestId:scoped('stop',query.body.requestId)},{workspace:grant.workspace});
    else if(query.action==='answer')await runtime.answerRoomQuestion(grant.roomId,turnId,query.body.questionId,scoped('answer',query.body.requestId),query.body.text);
    else await runtime.decideRoomWorkflow(grant.roomId,turnId,query.body.approvalId,query.body.decision,query.body.digest,query.body.notes);
  }
  const result=await workflowRunReceipt(runtime,grant.roomId,grant.grantId,pairingId,query);if(!result)throw new RoomError(409,'The original operation receipt remains unresolved. Keep the same request.');return result;
}
