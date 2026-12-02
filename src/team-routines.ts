import { createHash } from 'node:crypto';
import { RoomError } from './assistant-rooms.js';
import { assistantCollaboratorRef } from './assistants.js';
import type { LocalRuntime } from './runtime.js';
import type { Routine,RoutineBudget,RoutineInput,RoutineSchedule,RoutineWorkflowTarget } from './routines.js';
import { workflowObjectInput } from './workflow-context.js';
import { GmailError } from './project-gmail.js';
import { CalendarError } from './project-calendars.js';
import { stableJson } from './mcp-tools.js';

export async function teamRoutineSources(runtime:LocalRuntime,workspace:string) {
  const gmail=async()=>{
    const {source}=await runtime.gmail.source(workspace);if(!source)return {configured:false as const};
    try{const binding=await runtime.gmail.watchMailbox(workspace,true,true),selected=binding.source!;return {configured:true as const,available:true,id:selected.id,revision:selected.revision,email:selected.email,sourceFingerprint:binding.fingerprint};}
    catch(error){if(!(error instanceof GmailError))throw error;return {configured:true as const,available:false,id:source.id,revision:source.revision,email:source.email};}
  };
  const calendar=async()=>{
    const {source}=await runtime.calendars.source(workspace);if(!source)return {configured:false as const};
    try{const binding=await runtime.calendars.watchCalendar(workspace,true,true),selected=binding.source!;return {configured:true as const,available:true,id:selected.id,revision:selected.revision,account:selected.account,calendarId:selected.calendarId,timeZone:selected.timeZone,sourceFingerprint:binding.fingerprint};}
    catch(error){if(!(error instanceof CalendarError))throw error;return {configured:true as const,available:false,id:source.id,revision:source.revision,account:source.account,calendarId:source.calendarId,timeZone:source.timeZone};}
  };
  const [mail,events]=await Promise.all([gmail(),calendar()]);return {workspace,gmail:mail,calendar:events};
}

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
export const teamRoutineRequestId=(workspace:string,teamId:string,requestId:string)=>'team-'+createHash('sha256').update(JSON.stringify([workspace,teamId,requestId])).digest('hex');

export async function saveTeamRoutine(runtime:LocalRuntime,workspace:string,teamId:string,raw:Record<string,unknown>,id?:string) {
  if(Object.keys(raw).some(key=>!['requestId','revision','roomRevision','memberId','objective','workflow','input','scope','schedule','budget','precheck','sourceFingerprint','continuity','event','message'].includes(key))||
    typeof raw.requestId!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(raw.requestId)||!Number.isSafeInteger(raw.roomRevision)||Number(raw.roomRevision)<1||
    typeof raw.memberId!=='string'||!raw.memberId||!id&&raw.revision!==undefined)throw new RoomError(400,'Provide the original team, member, routine request and per-run budget.');
  const request=id?{...mutation(raw),inputFingerprint:createHash('sha256').update(stableJson([workspace,teamId,raw])).digest('hex')}:undefined;
  const routineId=id??teamRoutineRequestId(workspace,teamId,raw.requestId);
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
  if(raw.continuity!==undefined){if(typeof raw.continuity!=='boolean')throw new RoomError(400,'Choose whether to reference the previous completed report.');input.continuity=raw.continuity;}
  if(raw.event!==undefined){if(raw.event===null)delete input.event;else input.event=raw.event as RoutineInput['event'];}
  if(raw.message!==undefined){if(raw.message===null){delete input.message;if(input.event?.source==='message')delete input.event;}else input.message=raw.message as RoutineInput['message'];}
  const check=raw.precheck;
  if(check!==undefined&&check!==null&&(!check||typeof check!=='object'||Array.isArray(check)||Object.keys(check).length!==1||!Object.keys(check).every(key=>['files','gmail','calendar','tool','http'].includes(key))))throw new RoomError(400,'Choose one supported original watch condition.');
  if(check===null)delete input.precheck;else if(check!==undefined)input.precheck=check as RoutineInput['precheck'];
  let sourceFingerprint=raw.sourceFingerprint;
  if(sourceFingerprint!==undefined&&(typeof sourceFingerprint!=='string'||!/^[a-f0-9]{64}$/.test(sourceFingerprint)))throw new RoomError(400,'Use the original displayed application source.');
  if(check&&typeof check==='object'&&('gmail' in check||'calendar' in check)) {
    if(typeof sourceFingerprint!=='string')throw new RoomError(400,'Read and select the original mailbox or calendar source.');
  }else if(check===undefined&&id) {
    const source=await runtime.routines.watchSource(id);sourceFingerprint??=source?.fingerprint;
    if(previous?.revision===raw.revision&&sourceFingerprint!==source?.fingerprint)throw new RoomError(409,'The original source changed; explicitly choose the watch condition again.');
  }else if(sourceFingerprint!==undefined)throw new RoomError(400,'Only a mailbox or calendar watch uses an application source.');
  return id?runtime.routines.update(id,input,request,sourceFingerprint as string|undefined):runtime.routines.create({...input,id:routineId},sourceFingerprint as string|undefined);
}

function preservedSettings(rule:Routine):Partial<RoutineInput> {
  const {originChat,originNative,acceptance,missedPolicy,budgetPolicy,overlapPolicy,notifyOnChange,precheck,activity,accountBackoff,event,continuity,message}=rule;
  return {originChat,originNative,acceptance,missedPolicy,budgetPolicy,overlapPolicy,notifyOnChange,precheck,activity,accountBackoff,event,continuity,message};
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
