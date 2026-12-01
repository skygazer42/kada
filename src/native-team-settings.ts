import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { LocalRuntime } from './runtime.js';
import { RoomError } from './assistant-rooms.js';
import { redactCredentials } from './util.js';

// Fixed Rakazo GroupPanel/groups CRUD selection mapped to original Pi room metadata/operations.
// Sources/license: third_party/Rakazo/NATIVE-TEAM-SETTINGS-SOURCES.json; no second auth or operation ledger.
const requestId=z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),uuid=z.string().regex(/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/),revision=z.number().int().positive();
const title=z.string().trim().min(1).max(80).refine(value=>!/[\p{Cc}\u2028\u2029]/u.test(value));
const member=z.object({id:uuid,revision}).strict();
const members=z.array(member).min(2).max(8).refine(rows=>new Set(rows.map(row=>row.id)).size===rows.length,'Choose each original same-project member once.');
export const nativeTeamCreateSchema=z.object({requestId,title,members}).strict();
export const nativeTeamUpdateSchema=nativeTeamCreateSchema.extend({revision}).strict();
export const nativeTeamReceiptSchema=z.discriminatedUnion('kind',[
  z.object({kind:z.literal('create'),requestId,body:nativeTeamCreateSchema}).strict(),
  z.object({kind:z.literal('update'),requestId,teamId:uuid,body:nativeTeamUpdateSchema}).strict(),
]).refine(value=>value.requestId===value.body.requestId,'Keep the same original raw request ID in the complete body.');

export function nativeTeamSettingsInput(pairingId:string,project:string,input:unknown,update=false){
  const parsed=(update?nativeTeamUpdateSchema:nativeTeamCreateSchema).safeParse(input);
  if(!parsed.success)throw new RoomError(400,'Provide only the original request ID, title, 2–8 distinct same-project member IDs/revisions and current team revision when updating.');
  if(!/^[a-f0-9]{64}$/.test(pairingId))throw new RoomError(400,'Use the original current pairing identity.');
  return {...parsed.data,requestId:'phone-team-'+createHash('sha256').update(JSON.stringify([pairingId,project,parsed.data.requestId])).digest('hex')};
}
type TeamSettingsRuntime=Pick<LocalRuntime,'assistants'|'listRooms'|'metadata'|'createTeamSettingsRoom'|'teamSettingsReceipt'|'updateRoom'>;
type RoomSummary=Awaited<ReturnType<LocalRuntime['listRooms']>>[number];
export function publicNativeTeam(team:RoomSummary,editable?:boolean){return {id:team.id,title:redactCredentials(team.title),revision:team.revision,control:team.control,...(editable===undefined?{}:{editable}),members:team.members.map(({id,name,revision})=>({id,name:redactCredentials(name),revision}))};}

export async function nativeTeamSettingsState(runtime:TeamSettingsRuntime,project:string,projectId:string){
  const [rooms,roles]=await Promise.all([runtime.listRooms(),runtime.assistants.list(project)]);const teams:ReturnType<typeof publicNativeTeam>[]=[];
  for(const room of rooms.filter(row=>row.workspace===project)){
    const meta=await runtime.metadata(room.id);if(!meta.room||meta.remotePolicy)continue;
    const editable=room.control==='active'&&!meta.thread?.archivedAt&&!meta.consultation&&meta.room.every(pin=>(pin.workspace??meta.workspace)===project&&pin.project===project);
    teams.push(publicNativeTeam(room,editable));
  }
  return {projectId,teams,roles:roles.map(({id,name,revision,archived})=>({id,name:redactCredentials(name),revision,archived})),minMembers:2,maxMembers:8};
}
export async function saveNativeTeamSettings(runtime:TeamSettingsRuntime,project:string,pairingId:string,input:unknown,teamId?:string){
  if(teamId!==undefined&&!uuid.safeParse(teamId).success)throw new RoomError(400,'Choose the original team identity.');
  const body=nativeTeamSettingsInput(pairingId,project,input,teamId!==undefined);
  const recorded=await runtime.teamSettingsReceipt(project,teamId,body);
  if(!recorded){
    let retained:{id:string;revision:number}[]=[];
    if(teamId){const meta=await runtime.metadata(teamId);if(!meta.room||meta.remotePolicy||meta.workspace!==project)throw new RoomError(404,'Team not found in the original granted project.');if(meta.room.some(pin=>(pin.workspace??meta.workspace)!==project||pin.project!==project))throw new RoomError(409,'This existing team includes another project and is read-only in this manager.');retained=meta.room;}
    for(const ref of body.members)if(!retained.some(pin=>pin.id===ref.id&&pin.revision===ref.revision))await runtime.assistants.select(project,ref);
  }
  if(!teamId)return runtime.createTeamSettingsRoom(project,body);
  const {requestId,...fields}=body;return runtime.updateRoom(teamId,fields,{workspace:project,requestId},false,true);
}
