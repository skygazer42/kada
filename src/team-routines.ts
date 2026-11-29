import { createHash } from 'node:crypto';
import { RoomError } from './assistant-rooms.js';
import { assistantCollaboratorRef } from './assistants.js';
import type { LocalRuntime } from './runtime.js';
import type { Routine,RoutineBudget,RoutineInput,RoutineSchedule,RoutineWorkflowTarget } from './routines.js';
import { workflowObjectInput } from './workflow-context.js';

export async function teamRoutines(runtime:LocalRuntime,workspace:string,teamId:string) {
  return (await runtime.routines.list()).filter(rule=>rule.workspace===workspace&&rule.action==='room'&&rule.room?.id===teamId);
}

export async function teamRoutine(runtime:LocalRuntime,workspace:string,teamId:string,id:string) {
  const rule=(await teamRoutines(runtime,workspace,teamId)).find(rule=>rule.id===id);
  if(!rule)throw new RoomError(404,'Routine not found in the original team.');
  return rule;
}

function mutation(raw:Record<string,unknown>) {
  if(typeof raw.requestId!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(raw.requestId)||!Number.isSafeInteger(raw.revision)||Number(raw.revision)<1)throw new RoomError(400,'Provide the original routine request and displayed revision.');
  return {expectedRevision:Number(raw.revision),requestId:raw.requestId};
}

export async function saveTeamRoutine(runtime:LocalRuntime,workspace:string,teamId:string,raw:Record<string,unknown>,id?:string) {
  if(Object.keys(raw).some(key=>!['requestId','revision','roomRevision','memberId','objective','workflow','input','scope','schedule','budget'].includes(key))||
    typeof raw.requestId!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(raw.requestId)||!Number.isSafeInteger(raw.roomRevision)||Number(raw.roomRevision)<1||
    typeof raw.memberId!=='string'||!raw.memberId||!id&&raw.revision!==undefined)throw new RoomError(400,'Provide the original team, member, routine request and per-run budget.');
  const request=id?mutation(raw):undefined;
  const routineId=id??'team-'+createHash('sha256').update(JSON.stringify([workspace,teamId,raw.requestId])).digest('hex');
  const previous=id?await teamRoutine(runtime,workspace,teamId,id):(await teamRoutines(runtime,workspace,teamId)).find(rule=>rule.id===routineId);
  const room=await runtime.roomDetails(teamId);
  if(raw.scope!==undefined&&!Array.isArray(raw.scope))throw new RoomError(400,'Provide the original member scope.');
  const refs=(raw.scope as unknown[]|undefined)?.map(assistantCollaboratorRef);
  // A saved original request must reach the durable receipt before checking newer team settings.
  if(!previous||id&&previous.revision===raw.revision) {
    if(refs!==undefined||room.members.some(member=>(member.workspace??workspace)!==workspace)) {
      if(!refs||refs.length!==room.members.length||room.members.some(member=>!refs.some(ref=>ref.id===member.id&&ref.revision===member.revision&&ref.workspace===(member.workspace??workspace))))throw new RoomError(409,'Declare every original team member, revision and workspace in scope.');
    }
  }
  const selected=raw.workflow;
  if(selected!==undefined&&selected!==null&&(!selected||typeof selected!=='object'||Array.isArray(selected)||Object.keys(selected).some(key=>!['id','revision'].includes(key))))throw new RoomError(400,'Choose the saved workflow ID and revision.');
  if(raw.input!==undefined&&!selected)throw new RoomError(400,'Choose a saved workflow before providing object input.');
  const workflow=selected?{...selected as Pick<RoutineWorkflowTarget,'id'|'revision'>,...(refs?{scope:refs}:{}),...(raw.input===undefined?{}:{input:workflowObjectInput(raw.input)})}:undefined;
  const schedule=raw.schedule===undefined&&id?previous?.schedule:raw.schedule;
  if(!schedule)throw new RoomError(400,'Choose a routine schedule.');
  const input:RoutineInput={action:'room',objective:raw.objective as string,workspace,room:{id:teamId,revision:Number(raw.roomRevision),memberId:raw.memberId},
    schedule:schedule as RoutineSchedule,budget:raw.budget as RoutineBudget,...(workflow?{workflow}:{}),
    ...(id&&previous?preservedSettings(previous):{})};
  return id?runtime.routines.update(id,input,request):runtime.routines.create({...input,id:routineId});
}

function preservedSettings(rule:Routine):Partial<RoutineInput> {
  const {originChat,acceptance,missedPolicy,budgetPolicy,overlapPolicy,notifyOnChange,precheck,activity,accountBackoff,event}=rule;
  return {originChat,acceptance,missedPolicy,budgetPolicy,overlapPolicy,notifyOnChange,precheck,activity,accountBackoff,event};
}

export async function controlTeamRoutine(runtime:LocalRuntime,workspace:string,teamId:string,id:string,action:string,raw:Record<string,unknown>) {
  if(Object.keys(raw).some(key=>!['requestId','revision'].includes(key)))throw new RoomError(400,'Provide only the original routine decision.');
  const request=mutation(raw);await teamRoutine(runtime,workspace,teamId,id);
  switch(action) {
    case 'pause':return runtime.routines.pause(id,request);
    case 'resume':return runtime.routines.resume(id,request);
    case 'cancel':return runtime.routines.cancel(id,request.expectedRevision,request.requestId);
    case 'run':return runtime.routines.runNow(id,request.requestId,request.expectedRevision);
    default:throw new RoomError(404,'Routine action not found.');
  }
}
