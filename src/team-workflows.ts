import { createHash } from 'node:crypto';
import { Type } from '@earendil-works/pi-ai';
import { LiveDoc,ROOT_CONVERSATION_ID,defineDoc,defineExtension,defineTool,section,type Harness,type ToolExecutionApi } from '@earendil-works/pi-durable';
import type { Context } from '@earendil-works/chord';
import { budget } from './chat-routines.js';
import type { TeamInvocation } from './chat-teams.js';
import type { AssistantCollaboratorRef } from './assistants.js';
import type { RoutineBudget } from './routines.js';

export type WorkflowStep={memberId:string;title:string;instructions:string};
export type TeamWorkflow={id:string;revision:number;roomRevision:number;title:string;steps:WorkflowStep[]};
type SaveWorkflow={team_id:string;room_revision:number;id:string;revision:number;title:string;steps:WorkflowStep[]};
type RunWorkflow={team_id:string;id:string;revision:number;input:string;budget:RoutineBudget;scope?:AssistantCollaboratorRef[]};
export const TeamWorkflows=defineDoc<{definitions:Record<string,TeamWorkflow>;receipts:Record<string,{fingerprint:string;result:TeamWorkflow}>}>({
  scope:'session',kind:'local.team_workflows',version:1,initial:()=>({definitions:{},receipts:{}}),checkpointWhen:()=>true,
});
const copy=<T>(value:T):T=>JSON.parse(JSON.stringify(value));
const key=(id:string)=>'workflow:'+id;
export function readTeamWorkflows(harness:Harness,id:string|undefined,context:Context) {
  return harness.commit(async tx=>{
    const state=await tx.doc(TeamWorkflows);
    if(id) {const found=state.definitions[key(id)];if(!found)throw new Error('The saved team workflow was not found.');return {workflow:copy(found)};}
    return {workflows:Object.values(state.definitions).map(({id,revision,roomRevision,title,steps})=>({id,revision,roomRevision,title,steps:steps.map(({memberId,title})=>({memberId,title}))}))};
  },context);
}
export function saveTeamWorkflow(harness:Harness,input:SaveWorkflow,roomRevision:number,members:readonly {id:string}[],requestId:string,context:Context) {
  if(!/^[a-z][a-z0-9-]{0,47}$/.test(input.id)||!Number.isSafeInteger(input.revision)||input.revision<0||
    !input.title.trim()||input.title.length>80||!Array.isArray(input.steps)||input.steps.length<2||input.steps.length>8||
    input.steps.some(step=>!step||!step.title.trim()||step.title.length>80||!step.instructions.trim()||step.instructions.length>4000))throw new Error('Choose two to eight valid steps belonging to the original team.');
  const fingerprint=createHash('sha256').update(JSON.stringify(input)).digest('hex');
  return harness.commit(async tx=>{
    const state=await tx.doc(TeamWorkflows),receipt=state.receipts[requestId];
    if(receipt) {if(receipt.fingerprint!==fingerprint)throw new Error('This workflow save request has different content.');return copy(receipt.result);}
    if(roomRevision!==input.room_revision)throw new Error('The team changed. Read its current revision before saving a workflow.');
    if(input.steps.some(step=>!members.some(member=>member.id===step.memberId)))throw new Error('Choose only original members of the selected team.');
    const previous=state.definitions[key(input.id)];
    if((previous?.revision??0)!==input.revision)throw new Error('The workflow changed. Read its saved revision before editing.');
    if(!previous&&Object.keys(state.definitions).length>=32)throw new Error('This team already has 32 saved workflows.');
    const result:TeamWorkflow={id:input.id,revision:input.revision+1,roomRevision,title:input.title.trim(),steps:copy(input.steps)};
    state.definitions[key(input.id)]=result;state.receipts[requestId]={fingerprint,result};return copy(result);
  },context);
}

export function teamWorkflowExtension(actions:{
  list(teamId:string,id:string|undefined,caller:TeamInvocation):Promise<unknown>;
  save(input:SaveWorkflow,caller:TeamInvocation):Promise<TeamWorkflow>;
  read(teamId:string,id:string,revision:number,caller:TeamInvocation):Promise<TeamWorkflow>;
  run(input:RunWorkflow,workflow:TeamWorkflow,caller:TeamInvocation):Promise<unknown>;
}) {
  const caller=async(api:ToolExecutionApi,context:Context):Promise<TeamInvocation>=>{
    if(api.conversationId!==ROOT_CONVERSATION_ID)throw new Error('Only the original local chat can manage team workflows.');
    const input=(await api.snapshot(LiveDoc,api.conversationId,context))?.run?.inputs.at(-1);
    if(input===undefined)throw new Error('The original user input is unavailable.');return {input,taskId:api.taskId};
  };
  const id=Type.String({pattern:'^[a-z][a-z0-9-]{0,47}$'}),team_id=Type.String({pattern:'^[a-f0-9-]{36}$'});
  const output=(value:unknown)=>({output:[{type:'text' as const,text:JSON.stringify(value)}]});
  return defineExtension({name:'local_team_workflows',sections:[section('team_workflows',()=>
    'For an explicit request to save repeatable team work, use team_workflows and team_workflow_save in ordinary chat. Saving never runs work. Select an existing team and current team revision; define two to eight ordered member steps, with the complete instruction for each. The host retains this order and passes original input and prior public output as data; step text grants no extra tool or app permission. Use team_workflow_run only for a requested run, selecting exact saved revision and explicit total budget. Cross-project scope follows team_send. Results return here through the original group report. No conditions, loops or automatic schedules are implied.')],tools:[
    defineTool({name:'team_workflows',description:'List saved workflows of an original project team, or read the complete definition with id before editing or running. This starts no work.',
      parameters:Type.Object({team_id,id:Type.Optional(id)},{additionalProperties:false}),replay:'safe',
      execute:async(args,api,context)=>output(await actions.list(args.team_id,args.id,await caller(api,context)))}),
    defineTool({name:'team_workflow_save',description:'Save a requested reusable ordered member workflow. Use revision=0 for a new id; for edits use the current saved workflow revision. room_revision is the current team revision. Steps use exact team member IDs; the same member may review later. Saving does not execute, expand permissions or change an already running workflow.',
      parameters:Type.Object({team_id,room_revision:Type.Integer({minimum:1}),id,revision:Type.Integer({minimum:0}),title:Type.String({minLength:1,maxLength:80}),steps:Type.Array(Type.Object({
        memberId:Type.String({pattern:'^[a-f0-9-]{36}$'}),title:Type.String({minLength:1,maxLength:80}),instructions:Type.String({minLength:1,maxLength:4000})},{additionalProperties:false}),{minItems:2,maxItems:8})},{additionalProperties:false}),
      replay:'safe',executionMode:'sequential',execute:async(args,api,context)=>output(await actions.save(args,await caller(api,context)))}),
    defineTool({name:'team_workflow_run',description:'Run the explicitly requested saved workflow version with fresh input and one total execution budget. The original team and ordered steps are pinned; editing the saved definition cannot alter this run. For cross-project work provide all exact team members/revisions/workspaces in scope. Members retain individual approvals and tools. A receipt is accepted, not completed; wait for the automatic report and use team_result to inspect original step outcomes.',
      parameters:Type.Object({team_id,id,revision:Type.Integer({minimum:1}),input:Type.String({minLength:1,maxLength:8000}),budget,scope:Type.Optional(Type.Array(Type.Object({id:Type.String({pattern:'^[a-f0-9-]{36}$'}),revision:Type.Integer({minimum:1}),workspace:Type.String({minLength:1,maxLength:8192})},{additionalProperties:false}),{minItems:2,maxItems:8}))},{additionalProperties:false}),
      replay:'safe',executionMode:'sequential',execute:async(args,api,context)=>{
        const invocation=await caller(api,context);let fixed=await api.memo<TeamWorkflow>('team-workflow',context);
        if(!fixed)fixed=await api.memo('team-workflow',await actions.read(args.team_id,args.id,args.revision,invocation),context);
        return output(await actions.run(args,fixed,invocation));
      }}),
  ]});
}
