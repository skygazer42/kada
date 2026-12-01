import { createHash } from 'node:crypto';
import { z } from 'zod';
import { CloudComputerError,type CloudComputers,type CloudViewerOriginal } from './cloud-computers.js';
import type { CloudDesktopViewer,CloudViewerAccess } from './cloud-desktop-viewer.js';
import type { RemoteDevices } from './remote-devices.js';
import type { RemoteDevice } from './remote.js';
import { Workspace } from './workspace.js';
import { cloudMachineId } from './ports/cloud-provider.js';

// Original OpenMaus target/lease viewer on Kada's exact paired device and cloud resource grants.
// Fixed sources/license: third_party/OpenMausBot/NATIVE-CLOUD-DESKTOP-SOURCES.json.
const hash=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const machine=cloudMachineId,revision=z.number().int().positive(),requestId=z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
export const cloudDesktopGrantSchema=z.object({grantId:z.string().uuid(),workspace:z.string().min(1),provider:z.string().regex(/^[a-z][a-z0-9_-]{0,31}$/),machineId:machine,revision}).strict();
export type SharedCloudDesktop=z.output<typeof cloudDesktopGrantSchema>;
export type CloudDesktopActor={accountId:string;deviceId:string;pairingId:string;tokenHash:string};
export const cloudDesktopScopeId=(grant:SharedCloudDesktop)=>hash(['kada/paired-cloud-desktop/v1',grant]);
const openSchema=z.object({requestId,machineId:machine,revision}).strict();
type ViewRecord=NonNullable<ReturnType<CloudDesktopViewer['receipt']>>;
type Original={actor:string;scopeId:string;grant:SharedCloudDesktop;input:z.output<typeof openSchema>;internal:z.output<typeof openSchema>;fingerprint:string;viewId?:string};
export class SharedCloudDesktops{
  private readonly requests=new Map<string,Original>();private closed=false;
  constructor(private cloud:Pick<CloudComputers,'viewerTarget'>,private viewers:Pick<CloudDesktopViewer,'open'|'receipt'|'sharedOriginal'|'closeForProject'|'relayState'|'relayOpen'|'relayRead'|'relayWrite'|'relayClose'|'relayDocument'|'relayAsset'>,private devices:Pick<RemoteDevices,'withPairedDevice'>,private sourceLive:()=>boolean){}
  private actor(actor:CloudDesktopActor){return hash([actor.accountId,actor.deviceId,actor.pairingId,actor.tokenHash]);}
  private async paired<T>(actor:CloudDesktopActor,work:(device:RemoteDevice)=>Promise<T>,identity=false){
    const result=await this.devices.withPairedDevice(actor.tokenHash,async device=>{
      const pairingId=createHash('sha256').update('kada:browser-pairing:'+device.tokenHash).digest('hex');
      if(device.accountId!==actor.accountId||device.deviceId!==actor.deviceId||pairingId!==actor.pairingId)throw new CloudComputerError(401,'The original paired cloud desktop identity changed.');return work(device);
    },identity?'identity':undefined);
    if(result===undefined)throw new CloudComputerError(401,'The original device is no longer paired.');return result;
  }
  private grants(device:RemoteDevice){const result=z.array(cloudDesktopGrantSchema).max(64).safeParse(device.sharedCloudDesktops??[]);if(!result.success)throw new CloudComputerError(409,'The original shared cloud desktop grants are invalid.');return result.data;}
  private async grant(device:RemoteDevice,scopeId:string){const grant=this.grants(device).find(row=>cloudDesktopScopeId(row)===scopeId);if(!grant)throw new CloudComputerError(404,'The original cloud desktop grant was withdrawn or replaced.');if((await Workspace.open(grant.workspace,{create:false})).root!==grant.workspace)throw new CloudComputerError(409,'The original desktop project changed.');return grant;}
  private access(actor:CloudDesktopActor,original:Original):CloudViewerAccess{return work=>this.paired(actor,async device=>{
    if(this.closed||!this.sourceLive())throw new CloudComputerError(503,'The original paired desktop source is unavailable.');const current=await this.grant(device,original.scopeId);if(JSON.stringify(current)!==JSON.stringify(original.grant))throw new CloudComputerError(409,'The original desktop resource or share generation changed.');await this.cloud.viewerTarget(current.workspace,current.provider,{machineId:current.machineId,revision:current.revision});return work();
  });}
  private view(value:ViewRecord){return {id:value.id,provider:value.provider,machineId:value.machineId,state:value.state,held:value.held,computerMode:value.computerMode,canView:value.canView,error:value.error};}
  private remember(actor:string,scopeId:string,record:CloudViewerOriginal){const owner=record.shared;if(!owner||owner.actor!==actor||owner.scopeId!==scopeId)throw new CloudComputerError(404,'The stored viewer does not belong to the original paired identity.');const grant:SharedCloudDesktop={grantId:owner.grantId,workspace:record.workspace,provider:record.provider,machineId:record.input.machineId,revision:record.input.revision},input={...record.input,requestId:owner.requestId},key=hash([actor,scopeId,input.requestId]);if(cloudDesktopScopeId(grant)!==scopeId||record.input.requestId!=='paired-'+key||owner.fingerprint!==hash(input))throw new CloudComputerError(409,'The exact original paired viewer resource or request record changed.');const known=this.requests.get(key);if(known&&(known.fingerprint!==owner.fingerprint||known.viewId&&known.viewId!==record.id||JSON.stringify(known.grant)!==JSON.stringify(grant)))throw new CloudComputerError(409,'The original paired viewer ownership cannot be replaced.');const original:Original={actor,scopeId,grant,input,internal:record.input,fingerprint:owner.fingerprint,viewId:record.id};this.requests.set(key,original);return original;}
  private async original(actor:string,scopeId:string,query:{requestId:string}|{id:string}){const known='requestId'in query?this.requests.get(hash([actor,scopeId,query.requestId])):[...this.requests.values()].find(row=>row.actor===actor&&row.scopeId===scopeId&&(row.viewId??this.viewers.receipt(row.grant.workspace,row.grant.provider,row.internal)?.id)===query.id);if(known)return known;const saved=await this.viewers.sharedOriginal(actor,scopeId,query);return saved?this.remember(actor,scopeId,saved.original):undefined;}
  async list(actor:CloudDesktopActor){return this.paired(actor,async device=>{
    const result=[];for(const raw of this.grants(device)){
      const grant=await this.grant(device,cloudDesktopScopeId(raw));let available=true,mode='unavailable';
      try{const target=await this.cloud.viewerTarget(grant.workspace,grant.provider,{machineId:grant.machineId,revision:grant.revision});mode=target.bridge.status().mode;}catch(error){if(!(error instanceof CloudComputerError&&[404,409].includes(error.status)))throw error;available=false;}
      result.push({scopeId:cloudDesktopScopeId(grant),provider:grant.provider,machineId:grant.machineId,revision:grant.revision,available,mode});
    }return result;
  });}
  async open(actor:CloudDesktopActor,scopeId:string,raw:unknown){
    const parsed=openSchema.safeParse(raw);if(!parsed.success)throw new CloudComputerError(400,'Use the original desktop request, machine and resource revision.');const input=parsed.data,actorKey=this.actor(actor),key=hash([actorKey,scopeId,input.requestId]),fingerprint=hash(input);
    const grant=await this.paired(actor,device=>this.grant(device,scopeId));
    if(grant.machineId!==input.machineId||grant.revision!==input.revision)throw new CloudComputerError(409,'The selected original machine or desktop revision changed.');
    let original=this.requests.get(key);if(original&&original.fingerprint!==fingerprint)throw new CloudComputerError(409,'This original desktop request already has different fields.');
    if(!original){if(this.requests.size>=256||this.closed)throw new CloudComputerError(409,'The paired desktop request registry is full or closed; original holds were preserved.');original={actor:actorKey,scopeId,grant,input,internal:{...input,requestId:'paired-'+key},fingerprint};this.requests.set(key,original);}
    const opened=await this.viewers.open(original.grant.workspace,original.grant.provider,original.internal,()=>!this.closed&&this.sourceLive(),this.access(actor,original),{actor:actorKey,scopeId,grantId:original.grant.grantId,requestId:original.input.requestId,fingerprint:original.fingerprint});if(original.viewId&&original.viewId!==opened.id)throw new CloudComputerError(409,'The original viewer ID cannot be replaced by another open effect.');original.viewId=opened.id;
    return {scopeId,kind:'open' as const,requestId:input.requestId,result:this.view(opened),url:opened.url};
  }
  async receipt(actor:CloudDesktopActor,scopeId:string,raw:unknown){const parsed=openSchema.safeParse(raw);if(!parsed.success)throw new CloudComputerError(400,'Query the same original desktop request fields.');const input=parsed.data;return this.paired(actor,async()=>{
    const actorKey=this.actor(actor),original=await this.original(actorKey,scopeId,{requestId:input.requestId});if(!original)return {scopeId,kind:'open' as const,requestId:input.requestId,result:null};if(original.fingerprint!==hash(input))throw new CloudComputerError(409,'The original desktop request has different fields.');let result=this.viewers.receipt(original.grant.workspace,original.grant.provider,original.internal);if(!result){const saved=await this.viewers.sharedOriginal(actorKey,scopeId,{requestId:input.requestId});if(saved)result=saved.result;else if(original.viewId)throw new CloudComputerError(409,'The acknowledged original viewer receipt is missing; no close was confirmed.');}if(result){if(original.viewId&&original.viewId!==result.id)throw new CloudComputerError(409,'The original viewer receipt ID changed.');original.viewId=result.id;}return {scopeId,kind:'open' as const,requestId:input.requestId,result:result?{...this.view(result),canView:false}:null};
  },true);}
  async closeView(actor:CloudDesktopActor,scopeId:string,viewId:string,raw:unknown){const input=z.object({requestId}).strict().safeParse(raw);if(!input.success||!/^[A-Za-z0-9_-]{43}$/.test(viewId))throw new CloudComputerError(400,'Choose the exact original viewer and close request.');return this.paired(actor,async()=>{
    const original=await this.original(this.actor(actor),scopeId,{id:viewId});
    if(!original)throw new CloudComputerError(404,'This original viewer does not belong to the current paired identity.');const result=await this.viewers.closeForProject(original.grant.workspace,viewId);return {scopeId,kind:'close' as const,requestId:input.data.requestId,viewId,result:this.view(result)};
  },true);}
  private async ownViewer(actor:CloudDesktopActor,scopeId:string,viewId:string){if(!/^[a-f0-9]{64}$/.test(scopeId)||!/^[A-Za-z0-9_-]{43}$/.test(viewId))throw new CloudComputerError(400,'Choose the original paired viewer.');return this.paired(actor,async()=>{const original=await this.original(this.actor(actor),scopeId,{id:viewId});if(!original)throw new CloudComputerError(404,'This viewer does not belong to the original paired identity.');return original;});}
  async relay(actor:CloudDesktopActor,scopeId:string,viewId:string,action:'state'|'open'|'read'|'write'|'close',input:unknown){const original=await this.ownViewer(actor,scopeId,viewId),workspace=original.grant.workspace;
    try{if(action==='state')return await this.viewers.relayState(workspace,viewId);if(action==='open')return await this.viewers.relayOpen(workspace,viewId,input);if(action==='read')return await this.viewers.relayRead(workspace,viewId,input);if(action==='write')return await this.viewers.relayWrite(workspace,viewId,input);return await this.viewers.relayClose(workspace,viewId,input);}
    catch(error){if(error instanceof CloudComputerError)throw error;const status=(error as {status?:unknown}).status;if(typeof status==='number'&&[400,404,409].includes(status))throw new CloudComputerError(status,'The original desktop relay frame or cursor is unavailable. Reconnect explicitly; input was not automatically replayed.');throw error;}
  }
  async relayDocument(actor:CloudDesktopActor,scopeId:string,viewId:string){const original=await this.ownViewer(actor,scopeId,viewId);return this.viewers.relayDocument(original.grant.workspace,viewId);}
  async relayAsset(actor:CloudDesktopActor,scopeId:string,viewId:string,path:string){const original=await this.ownViewer(actor,scopeId,viewId);return this.viewers.relayAsset(original.grant.workspace,viewId,path);}
  close(){this.closed=true;}
}
