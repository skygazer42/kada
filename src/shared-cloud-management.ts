import { createHash } from 'node:crypto';
import { isAbsolute,win32 } from 'node:path';
import { z } from 'zod';
import { BoatError } from './ports/boat-provider.js';
import { boatPhoneFileMaxBytes,boatPhoneFileName } from './ports/boat-desktop-files.js';
import { CloudComputerError,type CloudComputers } from './cloud-computers.js';
import type { CloudDesktopActor } from './shared-cloud-desktops.js';
import type { RemoteDevices } from './remote-devices.js';
import type { RemoteDevice } from './remote.js';

// Boat lifecycle/background/file ports from OpenMausBot@3aec210054cdbafec0701100796335f0de1a5b8e (Apache-2.0), retained under third_party/OpenMausBot.
const hash=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const digest=z.string().regex(/^[a-f0-9]{64}$/),providerId=z.string().regex(/^[a-z][a-z0-9_-]{0,31}$/);
export const cloudManagementGrantSchema=z.object({grantId:z.string().uuid(),workspace:z.string().min(1),provider:providerId,bindingKey:digest,
  capabilities:z.array(z.enum(['lifecycle','terminal','files','recovery'])).min(1).max(4).refine(value=>new Set(value).size===value.length,'Choose each management capability once.')}).strict();
export type SharedCloudManagementGrant=z.output<typeof cloudManagementGrantSchema>;
export const cloudManagementScopeId=(grant:SharedCloudManagementGrant)=>hash(['kada/paired-cloud-management/v1',grant.grantId,grant.workspace,grant.provider,grant.bindingKey,grant.capabilities]);
const projectFile=z.string().min(1).max(1000).refine(value=>!isAbsolute(value)&&!win32.isAbsolute(value)&&!/[\x00-\x1f\x7f:]/.test(value)&&!value.split(/[\\/]/).some(part=>part==='..'||part==='.'),'Choose one relative original project file.');
const remoteFile=z.string().min(1).max(4096);
export const cloudManagementInputSchema=z.discriminatedUnion('kind',[
  z.object({kind:z.literal('create'),ttlSeconds:z.number().int().min(300).max(28800).optional()}).strict(),
  z.object({kind:z.literal('start')}).strict(),z.object({kind:z.literal('stop')}).strict(),z.object({kind:z.literal('delete')}).strict(),
  z.object({kind:z.literal('exec'),command:z.string().min(1).max(4000),background:z.literal(true)}).strict(),
  z.object({kind:z.literal('copy_to_computer'),from:projectFile,path:remoteFile}).strict(),
  z.object({kind:z.literal('copy_from_computer'),path:remoteFile,to:projectFile}).strict(),
  z.object({kind:z.literal('phone_upload'),path:remoteFile,name:boatPhoneFileName,bytes:z.number().int().min(0).max(boatPhoneFileMaxBytes),sha256:digest}).strict(),
  z.object({kind:z.literal('phone_download'),path:remoteFile,name:boatPhoneFileName}).strict(),
]);
export type CloudManagementInput=z.output<typeof cloudManagementInputSchema>;
export const cloudManagementApplySchema=z.object({requestId:z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),revision:z.number().int().positive(),previewDigest:digest,input:cloudManagementInputSchema}).strict();
export type CloudManagementApply=z.output<typeof cloudManagementApplySchema>;
export const cloudRecoveryInputSchema=z.discriminatedUnion('kind',[
  z.object({kind:z.literal('rebind'),machineId:z.string().regex(/^bx_[23456789abcdefghjkmnpqrstuvwxyz]{8}$/)}).strict(),
  z.object({kind:z.literal('adopt-create'),operationId:digest,machineId:z.string().regex(/^bx_[23456789abcdefghjkmnpqrstuvwxyz]{8}$/),confirmUnproven:z.literal(true).optional()}).strict(),
  z.object({kind:z.literal('reconcile'),operationId:digest}).strict(),
  z.object({kind:z.literal('release-local'),operationId:digest.optional(),machineId:z.string().regex(/^bx_[23456789abcdefghjkmnpqrstuvwxyz]{8}$/).optional(),acknowledgeUnconfirmed:z.literal(true),reason:z.string().min(1).max(1000)}).strict().refine(value=>!!value.operationId||!!value.machineId,'Choose the original operation or bound machine.'),
]);
export const cloudRecoveryApplySchema=z.object({requestId:z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),revision:z.number().int().positive(),previewDigest:digest,input:cloudRecoveryInputSchema}).strict();
export type CloudRecoveryInput=z.output<typeof cloudRecoveryInputSchema>;
export type CloudRecoveryApply=z.output<typeof cloudRecoveryApplySchema>;
type Cloud=Pick<CloudComputers,'managementBinding'|'managementState'|'managementPreview'|'managementApply'|'managementReceipt'|'managementWorkStatus'|'managementUploadContent'|'managementUploadPart'|'managementCommitUpload'|'managementCancelUpload'|'managementDownloadFile'|'managementDownloadPart'|'nativeRecoveryState'|'nativeRecoveryInventory'|'nativeRecoveryPreview'|'nativeRecoveryApply'|'nativeRecoveryReceipt'|'nativeRecoveryResume'|'nativeRecoveryStop'>;
const capability=(kind:CloudManagementInput['kind'])=>kind==='exec'?'terminal':kind.startsWith('copy_')||kind.startsWith('phone_')?'files':'lifecycle';

export class SharedCloudManagement{
  private closed=false;
  constructor(private cloud:Cloud,private devices:Pick<RemoteDevices,'withPairedDevice'>,private sourceLive:()=>boolean){}
  private actor(actor:CloudDesktopActor){return hash([actor.accountId,actor.deviceId,actor.pairingId,actor.tokenHash]);}
  private async paired<T>(actor:CloudDesktopActor,work:(device:RemoteDevice)=>Promise<T>,identity=false){
    const result=await this.devices.withPairedDevice(actor.tokenHash,async device=>{
      const pairingId=createHash('sha256').update('kada:browser-pairing:'+device.tokenHash).digest('hex');
      if(device.accountId!==actor.accountId||device.deviceId!==actor.deviceId||pairingId!==actor.pairingId)throw new CloudComputerError(401,'The original paired cloud management identity changed.');
      return work(device);
    },identity?'identity':undefined);
    if(result===undefined)throw new CloudComputerError(401,'The original device is no longer paired.');return result;
  }
  private grants(device:RemoteDevice){const parsed=z.array(cloudManagementGrantSchema).max(64).safeParse(device.sharedCloudManagement??[]);if(!parsed.success)throw new CloudComputerError(409,'The original cloud management grants are invalid.');return parsed.data;}
  private live(){if(this.closed||!this.sourceLive())throw new CloudComputerError(503,'The original paired cloud management source is unavailable.');}
  private async grant(device:RemoteDevice,scopeId:string,required?:SharedCloudManagementGrant['capabilities'][number]){
    this.live();
    const grant=this.grants(device).find(row=>cloudManagementScopeId(row)===scopeId);if(!grant)throw new CloudComputerError(404,'The original cloud management grant was withdrawn or replaced.');
    if(required&&!grant.capabilities.includes(required))throw new CloudComputerError(403,'This original device has no explicit grant for this management capability.');
    const binding=await this.cloud.managementBinding(grant.workspace,grant.provider);
    if(binding.workspace!==grant.workspace||binding.bindingKey!==grant.bindingKey)throw new CloudComputerError(409,'The original project, provider or account configuration changed.');
    return {grant,binding};
  }
  async list(actor:CloudDesktopActor){return this.paired(actor,async device=>{
    const result=[];for(const grant of this.grants(device)){
      let name=grant.provider,available=false;
      try{const binding=await this.cloud.managementBinding(grant.workspace,grant.provider);name=binding.name;available=!this.closed&&this.sourceLive()&&binding.workspace===grant.workspace&&binding.bindingKey===grant.bindingKey;}
      catch(error){if(!(error instanceof CloudComputerError&&[404,409].includes(error.status)||error instanceof BoatError&&error.status===503))throw error;}
      result.push({scopeId:cloudManagementScopeId(grant),provider:grant.provider,name,capabilities:grant.capabilities,available});
    }return result;
  });}
  async state(actor:CloudDesktopActor,scopeId:string){return this.paired(actor,async device=>{const {grant}=await this.grant(device,scopeId);return this.cloud.managementState(grant,this.actor(actor),scopeId);});}
  async preview(actor:CloudDesktopActor,scopeId:string,raw:unknown){const parsed=cloudManagementInputSchema.safeParse(raw);if(!parsed.success)throw new CloudComputerError(400,'Choose one exact original cloud management action and its supported fields.');return this.paired(actor,async device=>{
    const {grant}=await this.grant(device,scopeId,capability(parsed.data.kind));return this.cloud.managementPreview(grant,this.actor(actor),scopeId,parsed.data);
  });}
  async apply(actor:CloudDesktopActor,scopeId:string,raw:unknown){const parsed=cloudManagementApplySchema.safeParse(raw);if(!parsed.success)throw new CloudComputerError(400,'Confirm the exact original preview, revision, input and stable management request.');return this.paired(actor,async device=>{
    const {grant}=await this.grant(device,scopeId,capability(parsed.data.input.kind));return this.cloud.managementApply(grant,this.actor(actor),scopeId,parsed.data,()=>this.live());
  });}
  async receipt(actor:CloudDesktopActor,scopeId:string,raw:unknown){const parsed=cloudManagementApplySchema.safeParse(raw);if(!parsed.success)throw new CloudComputerError(400,'Query the same original management request body.');return this.paired(actor,async device=>{
    let full=false;
    if(!this.closed&&this.sourceLive()&&this.grants(device).some(row=>cloudManagementScopeId(row)===scopeId)){
      try{await this.grant(device,scopeId,capability(parsed.data.input.kind));full=true;}
      catch(error){if(!(error instanceof CloudComputerError&&[403,404,409].includes(error.status)||error instanceof BoatError&&error.status===503))throw error;}
    }
    return this.cloud.managementReceipt(this.actor(actor),scopeId,parsed.data,full);
  },true);}
  async workStatus(actor:CloudDesktopActor,scopeId:string,id:string){if(!digest.safeParse(id).success)throw new CloudComputerError(400,'Choose the exact original background work receipt.');return this.paired(actor,async device=>{
    const {grant}=await this.grant(device,scopeId,'terminal');return {scopeId,id,result:await this.cloud.managementWorkStatus(grant,this.actor(actor),scopeId,id,()=>this.live())};
  });}
  async uploadContent(actor:CloudDesktopActor,scopeId:string,workId:string,bytes:Buffer){if(!digest.safeParse(workId).success)throw new CloudComputerError(400,'Choose the exact original phone upload receipt.');return this.paired(actor,async device=>{
    const {grant}=await this.grant(device,scopeId,'files');return this.cloud.managementUploadContent(grant,this.actor(actor),scopeId,workId,bytes,()=>this.live());
  });}
  async uploadPart(actor:CloudDesktopActor,scopeId:string,workId:string,offset:number,bytes:Buffer){if(!digest.safeParse(workId).success)throw new CloudComputerError(400,'Choose the exact original phone upload receipt.');return this.paired(actor,async device=>{
    const {grant}=await this.grant(device,scopeId,'files');return this.cloud.managementUploadPart(grant,this.actor(actor),scopeId,workId,offset,bytes,()=>this.live());
  });}
  async commitUpload(actor:CloudDesktopActor,scopeId:string,workId:string){if(!digest.safeParse(workId).success)throw new CloudComputerError(400,'Choose the exact original phone upload receipt.');return this.paired(actor,async device=>{
    const {grant}=await this.grant(device,scopeId,'files');return this.cloud.managementCommitUpload(grant,this.actor(actor),scopeId,workId,()=>this.live());
  });}
  async cancelUpload(actor:CloudDesktopActor,scopeId:string,workId:string){if(!digest.safeParse(workId).success)throw new CloudComputerError(400,'Choose the exact original pending phone upload receipt.');return this.paired(actor,async()=>this.cloud.managementCancelUpload(this.actor(actor),scopeId,workId),true);}
  async downloadFile(actor:CloudDesktopActor,scopeId:string,workId:string){if(!digest.safeParse(workId).success)throw new CloudComputerError(400,'Choose the exact original phone download receipt.');return this.paired(actor,async device=>{
    const {grant}=await this.grant(device,scopeId,'files');return this.cloud.managementDownloadFile(grant,this.actor(actor),scopeId,workId,()=>this.live());
  });}
  async downloadPart(actor:CloudDesktopActor,scopeId:string,workId:string,offset:number){if(!digest.safeParse(workId).success)throw new CloudComputerError(400,'Choose the exact original phone download receipt.');return this.paired(actor,async device=>{
    const {grant}=await this.grant(device,scopeId,'files');return this.cloud.managementDownloadPart(grant,this.actor(actor),scopeId,workId,offset,()=>this.live());
  });}
  async recoveryState(actor:CloudDesktopActor,scopeId:string){return this.paired(actor,async device=>{const {grant}=await this.grant(device,scopeId,'recovery');return this.cloud.nativeRecoveryState(grant,this.actor(actor),scopeId);});}
  async recoveryInventory(actor:CloudDesktopActor,scopeId:string){return this.paired(actor,async device=>{const {grant}=await this.grant(device,scopeId,'recovery');return this.cloud.nativeRecoveryInventory(grant,this.actor(actor),scopeId,()=>this.live());});}
  async recoveryPreview(actor:CloudDesktopActor,scopeId:string,raw:unknown){const input=cloudRecoveryInputSchema.safeParse(raw);if(!input.success)throw new CloudComputerError(400,'Choose the exact original recovery and its supported fields.');return this.paired(actor,async device=>{const {grant}=await this.grant(device,scopeId,'recovery');return this.cloud.nativeRecoveryPreview(grant,this.actor(actor),scopeId,input.data,()=>this.live());});}
  async recoveryApply(actor:CloudDesktopActor,scopeId:string,raw:unknown){const input=cloudRecoveryApplySchema.safeParse(raw);if(!input.success)throw new CloudComputerError(400,'Confirm the exact original recovery preview and request.');return this.paired(actor,async device=>{const {grant}=await this.grant(device,scopeId,'recovery');return this.cloud.nativeRecoveryApply(grant,this.actor(actor),scopeId,input.data,()=>this.live());});}
  async recoveryReceipt(actor:CloudDesktopActor,scopeId:string,raw:unknown){const input=cloudRecoveryApplySchema.safeParse(raw);if(!input.success)throw new CloudComputerError(400,'Query the identical original recovery command.');return this.paired(actor,async()=>this.cloud.nativeRecoveryReceipt(this.actor(actor),scopeId,input.data),true);}
  async recoveryResume(actor:CloudDesktopActor,scopeId:string,raw:unknown){const input=cloudRecoveryApplySchema.safeParse(raw);if(!input.success)throw new CloudComputerError(400,'Continue only the identical original recovery command.');return this.paired(actor,async device=>{const {grant}=await this.grant(device,scopeId,'recovery');return this.cloud.nativeRecoveryResume(grant,this.actor(actor),scopeId,input.data,()=>this.live());});}
  async recoveryStop(actor:CloudDesktopActor,scopeId:string,raw:unknown){const input=cloudRecoveryApplySchema.safeParse(raw);if(!input.success)throw new CloudComputerError(400,'Stop only the identical original recovery command.');return this.paired(actor,async()=>this.cloud.nativeRecoveryStop(this.actor(actor),scopeId,input.data),true);}
  close(){this.closed=true;}
}
