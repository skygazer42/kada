import {createHash,randomUUID} from 'node:crypto';
import { isAbsolute,join } from 'node:path';
import { createRemoteCredential, type RemoteDevice } from './remote.js';
import { atomicJson, readJson, SerialQueue } from './util.js';
import type { Organizations, OrganizationBinding } from './organizations.js';
import { Workspace } from './workspace.js';
import { cloudDesktopGrantSchema,type SharedCloudDesktop } from './shared-cloud-desktops.js';
import { cloudManagementGrantSchema,type SharedCloudManagementGrant } from './shared-cloud-management.js';
import { systemDesktopGrantSchema,type SystemDesktopGrant } from './shared-system-desktops.js';
import { workflowEditorGrantSchema } from './native-workflow-editors.js';
import { nativeConnectionGrantSchema,type NativeConnectionGrant } from './native-connections.js';
import type { NativeRoutineOrigin } from './routines.js';

export type SharedApproval = { taskId: string; approvalId: string; digest: string };
const accountScopes = {
  'shared-rooms': { target: 'roomId', permissions: ['files'] },
  'shared-threads': { target: 'taskId', permissions: ['files', 'controls'] },
  'shared-work-items': { target: 'workItemId', permissions: ['controls', 'edits'] },
} as const;
type AccountScope = keyof typeof accountScopes;
type AccountRole = 'viewer' | 'participant';
type AccountGrant = { accountId: string; role: AccountRole; roomId?: string; taskId?: string; workItemId?: string;
  files?: boolean; controls?: boolean; edits?: boolean };
const pairingId = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/;
const isAccountRole = (value: unknown): value is AccountRole => value === 'viewer' || value === 'participant';
const accountTarget = (grant: AccountGrant, scope: AccountScope) => grant[accountScopes[scope].target]!;

function organizationDevice(device: RemoteDevice, bindings: readonly OrganizationBinding[], scope?: AccountScope): RemoteDevice {
  const threads = bindings.filter(row => row.scope === 'shared-threads' || row.scope === 'shared-rooms');
  const ownedThreads = new Set(threads.map(row => row.id));
  const workItems = bindings.filter(row => row.scope === 'shared-work-items'), ownedWorkItems = new Set(workItems.map(row => row.id));
  const allowedWork = workItems.filter(row => row.access);
  const next: RemoteDevice = { ...device,
    organizationThreadIds: [...ownedThreads],
    organizationWorkItemIds: [...ownedWorkItems],
    sharedThreads: [...(device.sharedThreads ?? []).filter(row => !ownedThreads.has(row.taskId)),
      ...threads.filter(row => row.access && (scope !== 'shared-rooms' && scope !== 'shared-threads' || row.scope === scope)).map(row => ({
        taskId: row.id, ...(row.access!.role === 'participant' ? { replies: true as const } : {}),
        ...(row.access!.files ? { files: true as const } : {}), ...(row.access!.controls ? { controls: true as const } : {}), ...(row.access!.queue ? { queue: true as const } : {}),
      }))],
    sharedWorkItems: [...(device.sharedWorkItems ?? []).filter(id => !ownedWorkItems.has(id)), ...allowedWork.map(row => row.id)],
    sharedWorkItemReplies: [...(device.sharedWorkItemReplies ?? []).filter(id => !ownedWorkItems.has(id)), ...allowedWork.filter(row => row.access!.role === 'participant').map(row => row.id)],
    sharedWorkItemControls: [...(device.sharedWorkItemControls ?? []).filter(id => !ownedWorkItems.has(id)), ...allowedWork.filter(row => row.access!.controls).map(row => row.id)],
    sharedWorkItemEdits: [...(device.sharedWorkItemEdits ?? []).filter(id => !ownedWorkItems.has(id)), ...allowedWork.filter(row => row.access!.edits).map(row => row.id)],
    sharedWorkItemStarts: (device.sharedWorkItemStarts??[]).filter(id=>!ownedWorkItems.has(id)||allowedWork.some(row=>row.id===id&&row.access!.role==='participant'&&row.access!.controls)),
    sharedTemplates: bindings.filter(row => row.scope === 'shared-templates' && row.access).map(row => ({ slug: row.id, ...(row.access!.files ? { files: true as const } : {}) })),
    sharedPages:bindings.filter(row=>row.scope==='shared-pages'&&row.access).map(row=>({id:row.id,comment:row.access!.role==='participant',editData:row.access!.role==='participant'&&row.access!.edits,files:row.access!.files,firstVersion:row.access!.firstVersion})),
    sharedApprovals: device.sharedApprovals?.filter(grant => {
      const resource = threads.find(row => row.id === grant.taskId);
      return !resource || resource.access?.role === 'participant' && resource.access.approvals;
    }),
  };
  const boundChat = threads.find(row => row.id === device.assistantChatTaskId);
  if (boundChat && (!boundChat.access?.assistantInput || boundChat.access.role !== 'participant')) delete next.assistantChatTaskId;
  return next;
}

/** Pairing and approval sharing are available only behind the owner's daemon authentication. */
export class RemoteDevices {
  private changes = new SerialQueue();
  private path:string;
  private accountPaths: Record<AccountScope, string>;
  constructor(dataDir:string, private organizations?: Organizations) {
    this.path = join(dataDir,'remote','devices.json');
    this.accountPaths = {
      'shared-rooms': join(dataDir, 'remote', 'room-accounts.json'),
      'shared-threads': join(dataDir, 'remote', 'thread-accounts.json'),
      'shared-work-items': join(dataDir, 'remote', 'work-item-accounts.json'),
    };
  }
  async credentials():Promise<RemoteDevice[]> {
    try { return await readJson<RemoteDevice[]>(this.path); }
    catch(error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []; throw error; }
  }
  async list() { return (await this.credentials()).map(({accountId,deviceId,assistantChatTaskId}) => ({accountId,deviceId,...(assistantChatTaskId?{assistantChatTaskId}:{})})); }
  async connectionGrants(accountId:string,deviceId:string){this.validate(accountId,deviceId);const device=(await this.credentials()).find(row=>row.accountId===accountId&&row.deviceId===deviceId);if(!device)throw Object.assign(new Error('Original paired device not found.'),{status:404});return (device.sharedConnections??[]).map(row=>nativeConnectionGrantSchema.parse(row));}
  async setSharedConnection(accountId:string,deviceId:string,input:Omit<NativeConnectionGrant,'grantId'>&{grantId?:string},shared:boolean){
    this.validate(accountId,deviceId);nativeConnectionGrantSchema.extend({grantId:nativeConnectionGrantSchema.shape.grantId.optional()}).parse(input);
    return this.changes.run(async()=>{
      const devices=await this.credentials(),device=devices.find(row=>row.accountId===accountId&&row.deviceId===deviceId);if(!device)throw Object.assign(new Error('Original paired device not found.'),{status:404});
      const rows=device.sharedConnections??[],prior=rows.find(row=>row.connectionId===input.connectionId);
      if(prior&&prior.grantId!==input.grantId)throw Object.assign(new Error('Read the original connection grant before replacing or withdrawing it.'),{status:409});
      if(!shared){device.sharedConnections=rows.filter(row=>row!==prior);await atomicJson(this.path,devices);return {shared:false};}
      if(prior?.binding===input.binding&&JSON.stringify(prior.tools)===JSON.stringify(input.tools))return {shared:true,grant:prior};
      const grant=nativeConnectionGrantSchema.parse({...input,grantId:randomUUID()});device.sharedConnections=[...rows.filter(row=>row!==prior),grant];await atomicJson(this.path,devices);return {shared:true,grant};
    });
  }
  async setSharedApproval(accountId: string, deviceId: string, approval: SharedApproval, shared: boolean) {
    this.validate(accountId, deviceId);
    return this.changes.run(async () => {
      const devices = await this.credentials();
      const device = devices.find(item => item.accountId === accountId && item.deviceId === deviceId);
      if (!device) throw Object.assign(new Error('Device pairing not found.'), { status: 404 });
      const grants = device.sharedApprovals ?? [];
      const matches = (item: SharedApproval) => item.taskId === approval.taskId &&
        item.approvalId === approval.approvalId && item.digest === approval.digest;
      if (grants.some(matches) === shared) return { shared };
      device.sharedApprovals = shared ? [...grants, approval] : grants.filter(item => !matches(item));
      await atomicJson(this.path, devices);
      return { shared };
    });
  }

  async setSharedThread(accountId: string, deviceId: string, taskId: string, shared: boolean, access: 'view' | 'replies' | 'controls' | 'files' | 'queue') {
    this.validate(accountId, deviceId);
    return this.changes.run(async () => {
      const devices = await this.credentials();
      const device = devices.find(item => item.accountId === accountId && item.deviceId === deviceId);
      if (!device) throw Object.assign(new Error('Device pairing not found.'), { status: 404 });
      const threads = device.sharedThreads ?? [];
      const grant = threads.find(item => item.taskId === taskId);
      if (access !== 'view') {
        if (shared && !grant) throw Object.assign(new Error('Share this thread for viewing before granting interaction access.'), { status: 409 });
        if (!grant || Boolean(grant[access]) === shared) return { shared };
        if (shared) grant[access] = true;
        else delete grant[access];
      } else {
        if (Boolean(grant) === shared) return { shared };
        device.sharedThreads = shared ? [...threads, { taskId }] : threads.filter(item => item !== grant);
      }
      if(!shared&&(access==='view'||access==='replies')&&device.assistantChatTaskId===taskId)delete device.assistantChatTaskId;
      await atomicJson(this.path, devices);
      return { shared };
    });
  }

  async bindAssistantChat(accountId:string,deviceId:string,taskId:string|null){
    this.validate(accountId,deviceId);
    if(taskId!==null&&!/^[a-f0-9-]{36}$/.test(taskId))throw Object.assign(new Error('Provide an original named assistant chat ID.'),{status:400});
    return this.changes.run(async()=>{
      const devices=await this.credentials(),device=devices.find(item=>item.accountId===accountId&&item.deviceId===deviceId);
      if(!device)throw Object.assign(new Error('Device pairing not found.'),{status:404});
      const save = async () => {
        if(taskId===null)delete device.assistantChatTaskId;else device.assistantChatTaskId=taskId;
        await atomicJson(this.path,devices);return {taskId};
      };
      const requireDirect = () => {
        if(taskId&&!device.sharedThreads?.some(grant=>grant.taskId===taskId&&grant.replies))throw Object.assign(new Error('Share the original chat for viewing and replies before binding this channel.'),{status:409});
      };
      if(taskId&&this.organizations)return this.organizations.withBindings(accountId,async bindings=>{
        const resource=bindings.find(row=>row.scope==='shared-threads'&&row.id===taskId);
        if(resource){if(resource.access?.role!=='participant'||!resource.access.assistantInput)throw Object.assign(new Error('Grant current organization assistant input access before binding this channel.'),{status:409});}
        else requireDirect();
        return save();
      });
      requireDirect();return save();
    });
  }

  async setSharedAssistantProject(accountId:string,deviceId:string,project:string,shared:boolean){
    this.validate(accountId,deviceId);
    if(typeof project!=='string'||!isAbsolute(project)||project.includes('\0'))throw Object.assign(new Error('Provide the original absolute assistant project.'),{status:400});
    return this.changes.run(async()=>{
      const devices=await this.credentials(),device=devices.find(item=>item.accountId===accountId&&item.deviceId===deviceId);
      if(!device)throw Object.assign(new Error('Device pairing not found.'),{status:404});
      const projects=device.sharedAssistantProjects??[];
      const matches=projects.includes(project)?[project]:projects.filter(item=>!shared&&process.platform==='win32'&&item.toLowerCase()===project.toLowerCase());
      if(matches.length>1)throw Object.assign(new Error('Choose the exact saved project path to withdraw this grant.'),{status:409});
      const target=matches[0]??project;
      if(projects.includes(target)!==shared){device.sharedAssistantProjects=shared?[...projects,target]:projects.filter(item=>item!==target);await atomicJson(this.path,devices);}
      return {shared,project:target};
    });
  }

  async setSharedTeamProject(accountId:string,deviceId:string,project:string,shared:boolean){
    this.validate(accountId,deviceId);
    if(typeof project!=='string'||!isAbsolute(project)||project.includes('\0')||typeof shared!=='boolean')throw Object.assign(new Error('Provide the original absolute team project and explicit share decision.'),{status:400});
    if(shared&&(await Workspace.open(project,{create:false})).root!==project)throw Object.assign(new Error('Choose the original canonical team project.'),{status:409});
    return this.changes.run(async()=>{
      const devices=await this.credentials(),device=devices.find(item=>item.accountId===accountId&&item.deviceId===deviceId);
      if(!device)throw Object.assign(new Error('Device pairing not found.'),{status:404});
      const projects=device.sharedTeamProjects??[],matches=projects.includes(project)?[project]:projects.filter(item=>!shared&&process.platform==='win32'&&item.toLowerCase()===project.toLowerCase());
      if(matches.length>1)throw Object.assign(new Error('Choose the exact saved project path to withdraw team management.'),{status:409});
      const target=matches[0]??project;
      if(projects.includes(target)!==shared){device.sharedTeamProjects=shared?[...projects,target]:projects.filter(item=>item!==target);await atomicJson(this.path,devices);}
      return {shared,project:target};
    });
  }

  async setSharedWorkProject(accountId:string,deviceId:string,project:string,shared:boolean){
    this.validate(accountId,deviceId);
    if(typeof project!=='string'||!isAbsolute(project)||project.includes('\0')||typeof shared!=='boolean')throw Object.assign(new Error('Provide the original work project and explicit planning share decision.'),{status:400});
    if(shared&&(await Workspace.open(project,{create:false})).root!==project)throw Object.assign(new Error('Choose the original canonical work project.'),{status:409});
    return this.changes.run(async()=>{
      const devices=await this.credentials(),device=devices.find(row=>row.accountId===accountId&&row.deviceId===deviceId);
      if(!device)throw Object.assign(new Error('Original paired device not found.'),{status:404});
      const projects=device.sharedWorkProjects??[],matches=projects.includes(project)?[project]:projects.filter(row=>!shared&&process.platform==='win32'&&row.toLowerCase()===project.toLowerCase());
      if(matches.length>1)throw Object.assign(new Error('Choose the exact original work project to withdraw planning access.'),{status:409});
      const target=matches[0]??project;
      if(projects.includes(target)!==shared){device.sharedWorkProjects=shared?[...projects,target]:projects.filter(row=>row!==target);await atomicJson(this.path,devices);}
      return {shared,project:target};
    });
  }

  async workflowEditorGrants(accountId:string,deviceId:string,purpose:'editor'|'runner'|'schedule'='editor'){this.validate(accountId,deviceId);return this.changes.run(async()=>{const device=(await this.credentials()).find(row=>row.accountId===accountId&&row.deviceId===deviceId);if(!device)throw Object.assign(new Error('Original paired device not found.'),{status:404});return ((purpose==='editor'?device.sharedWorkflowEditors:purpose==='runner'?device.sharedWorkflowRunners:device.sharedWorkflowSchedules)??[]).map(row=>workflowEditorGrantSchema.parse(row));});}
  async setSharedWorkflowEditor(accountId:string,deviceId:string,raw:unknown,shared:boolean,purpose:'editor'|'runner'|'schedule'='editor'){
    this.validate(accountId,deviceId);
    const input=workflowEditorGrantSchema.omit({grantId:true}).extend({grantId:workflowEditorGrantSchema.shape.grantId.optional()}).strict().parse(raw);
    if(shared&&(await Workspace.open(input.workspace,{create:false})).root!==input.workspace)throw Object.assign(new Error('Choose the original canonical workflow project.'),{status:409});
    return this.changes.run(async()=>{
      const devices=await this.credentials(),device=devices.find(row=>row.accountId===accountId&&row.deviceId===deviceId);if(!device)throw Object.assign(new Error('Original paired device not found.'),{status:404});
      const field=purpose==='editor'?'sharedWorkflowEditors':purpose==='runner'?'sharedWorkflowRunners':'sharedWorkflowSchedules',rows=device[field]??[],prior=rows.find(row=>row.roomId===input.roomId);
      if(shared&&prior?.workspace===input.workspace&&prior.revision===input.revision)return {shared:true,grant:prior};
      if(prior&&input.grantId!==prior.grantId)throw Object.assign(new Error('Read the original editor grant before replacing or withdrawing it.'),{status:409});
      if(!shared){if(prior){device[field]=rows.filter(row=>row!==prior);await atomicJson(this.path,devices);}return {shared:false};}
      const grant={roomId:input.roomId,workspace:input.workspace,revision:input.revision,grantId:randomUUID()};device[field]=[...rows.filter(row=>row.roomId!==input.roomId),grant];await atomicJson(this.path,devices);return {shared:true,grant};
    });
  }
  async workflowScheduleAdmission(origin:NativeRoutineOrigin,workspace:string,revision:number,messageId?:string){
    const saved=(await this.credentials()).find(row=>createHash('sha256').update('kada:browser-pairing:'+row.tokenHash).digest('hex')===origin.pairingId);
    if(!saved)throw Object.assign(new Error('The original native scheduling pairing was withdrawn.'),{status:403});
    const device=this.organizations?organizationDevice(saved,await this.organizations.bindingsSnapshot(saved.accountId)):saved;
    if(!device.sharedWorkflowSchedules?.some(row=>row.roomId===origin.roomId&&row.grantId===origin.grantId&&row.workspace===workspace&&row.revision===revision)||device.organizationThreadIds?.includes(origin.roomId)&&!device.sharedThreads?.some(row=>row.taskId===origin.roomId&&row.replies)||messageId&&!device.sharedThreads?.some(row=>row.taskId===messageId&&row.replies))throw Object.assign(new Error('The original scheduling grant or message-source permission was withdrawn.'),{status:403});
  }

  async setSharedProjectSettings(accountId:string,deviceId:string,project:string,shared:boolean){
    this.validate(accountId,deviceId);
    if(typeof project!=='string'||!isAbsolute(project)||project.includes('\0')||typeof shared!=='boolean')throw Object.assign(new Error('Provide the original project and explicit configuration share decision.'),{status:400});
    if(shared&&(await Workspace.open(project,{create:false})).root!==project)throw Object.assign(new Error('Choose the original canonical project.'),{status:409});
    return this.changes.run(async()=>{
      const devices=await this.credentials(),device=devices.find(row=>row.accountId===accountId&&row.deviceId===deviceId);
      if(!device)throw Object.assign(new Error('Original device pairing not found.'),{status:404});
      const projects=device.sharedProjectSettings??[],matches=projects.includes(project)?[project]:projects.filter(row=>!shared&&process.platform==='win32'&&row.toLowerCase()===project.toLowerCase());
      if(matches.length>1)throw Object.assign(new Error('Choose the exact original project to withdraw configuration access.'),{status:409});
      const target=matches[0]??project;
      if(projects.includes(target)!==shared){device.sharedProjectSettings=shared?[...projects,target]:projects.filter(row=>row!==target);await atomicJson(this.path,devices);}
      return {shared,project:target};
    });
  }

  async cloudDesktopGrants(accountId:string,deviceId:string){this.validate(accountId,deviceId);return this.changes.run(async()=>{const device=(await this.credentials()).find(row=>row.accountId===accountId&&row.deviceId===deviceId);if(!device)throw Object.assign(new Error('Original paired device not found.'),{status:404});return (device.sharedCloudDesktops??[]).map(row=>cloudDesktopGrantSchema.parse(row));});}
  async setSharedCloudDesktop(accountId:string,deviceId:string,raw:Omit<SharedCloudDesktop,'grantId'>&{grantId?:string},shared:boolean){
    this.validate(accountId,deviceId);const input=cloudDesktopGrantSchema.parse({...raw,grantId:raw.grantId??randomUUID()});
    if(!isAbsolute(input.workspace)||input.workspace.includes('\0')||typeof shared!=='boolean')throw Object.assign(new Error('Choose an exact original cloud resource and share decision.'),{status:400});
    if(shared&&(await Workspace.open(input.workspace,{create:false})).root!==input.workspace)throw Object.assign(new Error('Choose the canonical original desktop project.'),{status:409});
    return this.changes.run(async()=>{
      const devices=await this.credentials(),device=devices.find(row=>row.accountId===accountId&&row.deviceId===deviceId);if(!device)throw Object.assign(new Error('Original device pairing not found.'),{status:404});
      const grants=(device.sharedCloudDesktops??[]).map(row=>cloudDesktopGrantSchema.parse(row)),prior=grants.find(row=>row.workspace===input.workspace&&row.provider===input.provider);
      if(!shared){if(!prior)return {shared:false};if(!raw.grantId||prior.grantId!==raw.grantId||prior.machineId!==input.machineId||prior.revision!==input.revision)throw Object.assign(new Error('Select the displayed original cloud grant generation before withdrawing it.'),{status:409});device.sharedCloudDesktops=grants.filter(row=>row!==prior);await atomicJson(this.path,devices);return {shared:false,grant:prior};}
      if(prior&&prior.machineId===input.machineId&&prior.revision===input.revision)return {shared:true,grant:prior};
      if(!prior&&grants.length>=64)throw Object.assign(new Error('This device already has 64 exact cloud desktop grants.'),{status:409});
      const grant={...input,grantId:randomUUID()};device.sharedCloudDesktops=[...grants.filter(row=>row!==prior),grant];await atomicJson(this.path,devices);return {shared:true,grant};
    });
  }

  async cloudManagementGrants(accountId:string,deviceId:string){
    this.validate(accountId,deviceId);return this.changes.run(async()=>{const device=(await this.credentials()).find(row=>row.accountId===accountId&&row.deviceId===deviceId);if(!device)throw Object.assign(new Error('Original paired device not found.'),{status:404});return (device.sharedCloudManagement??[]).map(row=>cloudManagementGrantSchema.parse(row));});
  }
  async setSharedCloudManagement(accountId:string,deviceId:string,raw:Omit<SharedCloudManagementGrant,'grantId'>&{grantId?:string},shared:boolean){
    this.validate(accountId,deviceId);const input=cloudManagementGrantSchema.parse({...raw,grantId:raw.grantId??randomUUID(),capabilities:[...raw.capabilities].sort()});
    if(!isAbsolute(input.workspace)||input.workspace.includes('\0')||typeof shared!=='boolean')throw Object.assign(new Error('Choose the original cloud management project and decision.'),{status:400});
    if(shared&&(await Workspace.open(input.workspace,{create:false})).root!==input.workspace)throw Object.assign(new Error('Choose the canonical original cloud management project.'),{status:409});
    return this.changes.run(async()=>{
      const devices=await this.credentials(),device=devices.find(row=>row.accountId===accountId&&row.deviceId===deviceId);if(!device)throw Object.assign(new Error('Original paired device not found.'),{status:404});
      const grants=(device.sharedCloudManagement??[]).map(row=>cloudManagementGrantSchema.parse(row)),prior=grants.find(row=>row.workspace===input.workspace&&row.provider===input.provider);
      if(!shared){if(!prior)return {shared:false};if(!raw.grantId||prior.grantId!==raw.grantId)throw Object.assign(new Error('Choose the displayed original cloud management grant before withdrawing it.'),{status:409});device.sharedCloudManagement=grants.filter(row=>row!==prior);await atomicJson(this.path,devices);return {shared:false,grant:prior};}
      if(prior&&prior.bindingKey===input.bindingKey&&JSON.stringify(prior.capabilities)===JSON.stringify(input.capabilities))return {shared:true,grant:prior};
      if(!prior&&grants.length>=64)throw Object.assign(new Error('This device already has 64 cloud management grants.'),{status:409});
      const grant={...input,grantId:randomUUID()};device.sharedCloudManagement=[...grants.filter(row=>row!==prior),grant];await atomicJson(this.path,devices);return {shared:true,grant};
    });
  }

  async systemDesktopGrants(accountId:string,deviceId:string){this.validate(accountId,deviceId);return this.changes.run(async()=>{const device=(await this.credentials()).find(row=>row.accountId===accountId&&row.deviceId===deviceId);if(!device)throw Object.assign(new Error('Original paired device not found.'),{status:404});return (device.sharedSystemDesktops??[]).map(row=>systemDesktopGrantSchema.parse(row));});}
  async setSharedSystemDesktop(accountId:string,deviceId:string,raw:Omit<SystemDesktopGrant,'grantId'>&{grantId?:string},shared:boolean){this.validate(accountId,deviceId);const input=systemDesktopGrantSchema.parse({...raw,grantId:raw.grantId??randomUUID()});return this.changes.run(async()=>{
    const devices=await this.credentials(),device=devices.find(row=>row.accountId===accountId&&row.deviceId===deviceId);if(!device)throw Object.assign(new Error('Original paired device not found.'),{status:404});
    const grants=(device.sharedSystemDesktops??[]).map(row=>systemDesktopGrantSchema.parse(row)),prior=grants.find(row=>row.profile===input.profile);
    if(!shared){if(!prior)return {shared:false};if(!raw.grantId||prior.grantId!==raw.grantId)throw Object.assign(new Error('Select the displayed original system desktop grant before withdrawing it.'),{status:409});device.sharedSystemDesktops=grants.filter(row=>row!==prior);await atomicJson(this.path,devices);return {shared:false,grant:prior};}
    if(prior&&prior.driverKey===input.driverKey&&prior.deviceId===input.deviceId&&prior.sessionId===input.sessionId)return {shared:true,grant:prior};if(!prior&&grants.length>=32)throw Object.assign(new Error('This paired device already has32 system desktop grants.'),{status:409});const grant={...input,grantId:randomUUID()};device.sharedSystemDesktops=[...grants.filter(row=>row!==prior),grant];await atomicJson(this.path,devices);return {shared:true,grant};
  });}

  private async readAccountGrants(scope: AccountScope): Promise<AccountGrant[]> {
    const grants = await readJson<AccountGrant[]>(this.accountPaths[scope]).catch(error => {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    });
    const { target, permissions } = accountScopes[scope];
    const allowed = [target, 'accountId', 'role', ...permissions] as readonly string[];
    if (!Array.isArray(grants) || grants.some(grant => {
      if (!grant || typeof grant !== 'object' || typeof grant.accountId !== 'string' || !pairingId.test(grant.accountId) ||
          !isAccountRole(grant.role)) return true;
      const id = grant[target];
      return typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id) ||
        permissions.some(permission => typeof grant[permission] !== 'boolean') ||
        Object.keys(grant).some(key => !allowed.includes(key));
    })) {
      throw new Error('Invalid saved account access.');
    }
    return grants;
  }

  accountGrants(scope: AccountScope, id: string) {
    return this.changes.run(async () => (await this.readAccountGrants(scope)).filter(grant => accountTarget(grant, scope) === id));
  }

  setAccountGrant(scope: AccountScope, id: string, accountId: string, input: Record<string, unknown> | null) {
    if (!pairingId.test(accountId)) throw Object.assign(new Error('Provide a valid paired account ID.'), { status: 400 });
    const { target, permissions } = accountScopes[scope];
    const allowed = ['role', ...permissions];
    if (input && (!isAccountRole(input.role) || Object.keys(input).some(key => !allowed.includes(key) ||
        key !== 'role' && typeof input[key] !== 'boolean'))) {
      throw Object.assign(new Error('Choose a viewer or participant role and boolean values for supported permissions.'), { status: 400 });
    }
    return this.changes.run(async () => {
      const path = this.accountPaths[scope];
      const grants = (await this.readAccountGrants(scope)).filter(grant => accountTarget(grant, scope) !== id || grant.accountId !== accountId);
      if (!input) {
        await atomicJson(path, grants);
        return { revoked: true };
      }
      const grant: AccountGrant = { [target]: id, accountId, role: input.role as AccountRole,
        ...Object.fromEntries(permissions.map(permission => [permission, input[permission] === true])) };
      await atomicJson(path, [...grants, grant]);
      return grant;
    });
  }

  async setSharedWorkItem(accountId: string, deviceId: string, id: string, shared: boolean, access: 'view' | 'replies' | 'controls' | 'edits' | 'starts' = 'view') {
    this.validate(accountId, deviceId);
    return this.changes.run(async () => {
      const devices = await this.credentials();
      const device = devices.find(item => item.accountId === accountId && item.deviceId === deviceId);
      if (!device) throw Object.assign(new Error('Device pairing not found.'), { status: 404 });
      if (access !== 'view' && shared && !device.sharedWorkItems?.includes(id)) {
        throw Object.assign(new Error('Share this work item for viewing before granting interaction access.'), { status: 409 });
      }
      const field = ({ view: 'sharedWorkItems', replies: 'sharedWorkItemReplies', controls: 'sharedWorkItemControls',
        edits: 'sharedWorkItemEdits',starts:'sharedWorkItemStarts' } as const)[access];
      const items = device[field] ?? [];
      if (items.includes(id) === shared) return { shared };
      device[field] = shared ? [...items, id] : items.filter(item => item !== id);
      if (access === 'view' && !shared) {
        device.sharedWorkItemReplies = device.sharedWorkItemReplies?.filter(item => item !== id);
        device.sharedWorkItemControls = device.sharedWorkItemControls?.filter(item => item !== id);
        device.sharedWorkItemEdits = device.sharedWorkItemEdits?.filter(item => item !== id);
        device.sharedWorkItemStarts = device.sharedWorkItemStarts?.filter(item => item !== id);
      }
      await atomicJson(this.path, devices);
      return { shared };
    });
  }

  async withPairedDevice<T>(tokenHash: string, action: (device: RemoteDevice) => Promise<T>, scope?: AccountScope | 'identity') {
    return this.changes.run(async () => {
      const device = (await this.credentials()).find(item => item.tokenHash === tokenHash);
      if (!device) return;
      // Identity-only management enters the organization mutex itself; data requests hold both gates through admission.
      if (scope === 'identity') return action(device);
      const apply = (current: RemoteDevice) => this.organizations
        ? this.organizations.withBindings(device.accountId, bindings => action(organizationDevice(current, bindings, scope))) : action(current);
      if (!scope) return apply(device);
      const accounts = (await this.readAccountGrants(scope)).filter(grant => grant.accountId === device.accountId);
      if (scope === 'shared-work-items') {
        const add = (direct: string[] | undefined, grants: AccountGrant[]) =>
          [...new Set([...(direct ?? []), ...grants.map(grant => accountTarget(grant, scope))])];
        return apply({ ...device, sharedWorkItems: add(device.sharedWorkItems, accounts),
          sharedWorkItemReplies: add(device.sharedWorkItemReplies, accounts.filter(grant => grant.role === 'participant')),
          sharedWorkItemControls: add(device.sharedWorkItemControls, accounts.filter(grant => grant.controls)),
          sharedWorkItemEdits: add(device.sharedWorkItemEdits, accounts.filter(grant => grant.edits)) });
      }
      // Original device shares have always included verified thread downloads.
      const grants = new Map(device.sharedThreads?.map(grant => [grant.taskId, scope === 'shared-threads' ? { ...grant, files: true as const } : grant]));
      for (const account of accounts) {
        const taskId = accountTarget(account, scope), grant = { ...grants.get(taskId), taskId };
        if (account.role === 'participant') grant.replies = true;
        if (account.files) grant.files = true;
        if (account.controls) grant.controls = true;
        grants.set(taskId, grant);
      }
      return apply({ ...device, sharedThreads: [...grants.values()] });
    });
  }

  private validate(accountId:unknown,deviceId:unknown):asserts accountId is string {
    if (![accountId,deviceId].every(id => typeof id === 'string' && pairingId.test(id))) throw new Error('Use 1–80 letters, numbers, underscores or hyphens for account and device IDs.');
  }
  async pair(accountId:string,deviceId:string,nativeToken?:string) {
    this.validate(accountId,deviceId);
    return this.changes.run(async () => {
      const devices = await this.credentials();
      if(nativeToken!==undefined&&!/^[A-Za-z0-9_-]{43}$/.test(nativeToken))throw new Error('Invalid native pairing token.');
      const generated=createRemoteCredential(),token=nativeToken??generated.token,tokenHash=nativeToken?createHash('sha256').update(nativeToken).digest('hex'):generated.tokenHash;
      const existing=devices.find(device=>device.accountId===accountId&&device.deviceId===deviceId);
      if(existing){if(nativeToken&&existing.tokenHash===tokenHash)return {accountId,deviceId,token};throw new Error('Device already paired. Revoke it before pairing again.');}
      await atomicJson(this.path,[...devices,{accountId,deviceId,tokenHash}]);
      return {accountId,deviceId,token};
    });
  }
  async revoke(accountId:string,deviceId:string,expectedPairingId?:string) {
    this.validate(accountId,deviceId);
    return this.changes.run(async () => {
      const current=await this.credentials(),device=current.find(row=>row.accountId===accountId&&row.deviceId===deviceId);
      if(expectedPairingId&&device&&createHash('sha256').update('kada:browser-pairing:'+device.tokenHash).digest('hex')!==expectedPairingId)throw Object.assign(new Error('The original device was paired again. This stale action cannot revoke its new pairing.'),{status:409});
      await atomicJson(this.path,current.filter(device => device.accountId !== accountId || device.deviceId !== deviceId));
      return {ok:true};
    });
  }
}
