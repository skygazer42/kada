import { z } from 'zod';
import type { LocalRuntime } from './runtime.js';
import type { RemoteDevice } from './remote.js';
import { RoomError } from './assistant-rooms.js';
import { Workspace } from './workspace.js';
import { redactCredentials } from './util.js';

// Suparagent's retained canvas on original Kada/Pi definitions, with the existing explicit native grant pattern.
// Sources: third_party/Suparagent/WORKFLOW-SOURCES.json and NATIVE-WORKFLOW-EDITOR-SOURCES.json.
export const workflowEditorGrantSchema=z.object({roomId:z.string().uuid(),grantId:z.string().uuid(),workspace:z.string().min(1),revision:z.number().int().positive()}).strict();
export type WorkflowEditorGrant=z.output<typeof workflowEditorGrantSchema>;
const requestId=z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),definitionId=z.string().regex(/^[a-z][a-z0-9-]{0,47}$/);
export const workflowEditorActionSchema=z.discriminatedUnion('action',[
  z.object({action:z.enum(['state','models','media']),body:z.object({}).strict()}).strict(),
  z.object({action:z.literal('definition'),body:z.object({id:definitionId}).strict()}).strict(),
  z.object({action:z.literal('save'),body:z.record(z.string(),z.unknown()).refine(value=>requestId.safeParse(value.requestId).success)}).strict(),
  z.object({action:z.literal('receipt'),body:z.object({requestId}).strict()}).strict(),
]);

export async function workflowEditorScope(runtime:LocalRuntime,device:RemoteDevice,roomId:string,grantId:string,purpose:'editor'|'runner'|'schedule'='editor'){
  const row=(purpose==='editor'?device.sharedWorkflowEditors:purpose==='runner'?device.sharedWorkflowRunners:device.sharedWorkflowSchedules)?.find(value=>value.roomId===roomId&&value.grantId===grantId);
  if(!row)throw new RoomError(404,'The original workflow editing grant is unavailable.');
  const grant=workflowEditorGrantSchema.parse(row),meta=await runtime.metadata(roomId);
  if(device.organizationThreadIds?.includes(roomId)&&!device.sharedThreads?.some(value=>value.taskId===roomId&&value.replies))throw new RoomError(403,'Current organization participant access is required for this original workflow editor.');
  if(!meta.room||meta.remotePolicy||meta.consultation||meta.thread?.archivedAt||meta.workspace!==grant.workspace||(meta.roomRevision??1)!==grant.revision)throw new RoomError(409,'The original team or editing scope changed. Obtain a fresh owner grant.');
  if((await Workspace.open(grant.workspace,{create:false})).root!==grant.workspace)throw new RoomError(409,'The original workflow project changed.');
  return {grant,meta};
}
export async function workflowEditorDirectory(runtime:LocalRuntime,device:RemoteDevice,purpose:'editor'|'runner'|'schedule'='editor'){
  const rows=[];
  for(const raw of (purpose==='editor'?device.sharedWorkflowEditors:purpose==='runner'?device.sharedWorkflowRunners:device.sharedWorkflowSchedules)??[]){
    const grant=workflowEditorGrantSchema.parse(raw);
    try{const {meta}=await workflowEditorScope(runtime,device,grant.roomId,grant.grantId,purpose);rows.push({roomId:grant.roomId,grantId:grant.grantId,revision:grant.revision,title:redactCredentials(meta.objective),available:true});}
    catch(error){if(error instanceof RoomError&&[403,404,409].includes(error.status)||(error as NodeJS.ErrnoException).code==='ENOENT')rows.push({roomId:grant.roomId,grantId:grant.grantId,revision:grant.revision,title:'原流程编辑授权不可用，请在原电脑更新',available:false});else throw error;}
  }
  return rows;
}
export function originalWorkflowDefinition<T>(value:T):T{
  const text=JSON.stringify(value);
  if(redactCredentials(text)!==text)throw new RoomError(403,'Edit this protected workflow on its original host. No redacted copy was saved.');
  return value;
}
