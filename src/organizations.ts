import { createHash, randomUUID } from 'node:crypto';
import { isAbsolute,join } from 'node:path';
import { z } from 'zod';
import { atomicJson, readJson, SerialQueue } from './util.js';
import { checkPermission, isOwnerRole, OrganizationRoleSchema, ORGANIZATION_INVITATION_TTL_MS, MAX_PENDING_INVITATIONS } from './ports/organization-policy.js';
import { Workspace } from './workspace.js';
import { memoryProject } from './memory-sources.js';

const uuid = z.string().uuid().regex(/^[a-f0-9-]+$/), account = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/);
const label = z.string().trim().min(1).max(80).refine(value => !/[\p{Cc}\u2028\u2029]/u.test(value)).transform(value => value.normalize('NFC'));
const scopeSchema = z.enum(['shared-threads', 'shared-rooms', 'shared-work-items', 'shared-templates','shared-pages']);
export type OrganizationScope = z.output<typeof scopeSchema>;
export const resourcePermissions = {
  'shared-threads': ['files', 'controls', 'queue', 'assistantInput', 'approvals'],
  'shared-rooms': ['files', 'approvals'], 'shared-work-items': ['controls', 'edits'], 'shared-templates': ['files'],'shared-pages':['files','edits'],
} as const;
const accessSchema = z.object({ role: z.enum(['viewer', 'participant']), files: z.boolean().default(false), controls: z.boolean().default(false),
  edits: z.boolean().default(false), queue: z.boolean().default(false), assistantInput: z.boolean().default(false), approvals: z.boolean().default(false),
}).strict();
export type OrganizationAccess = z.output<typeof accessSchema>;
const accessFlags = ['files', 'controls', 'edits', 'queue', 'assistantInput', 'approvals'] as const;
const audienceSchema = z.discriminatedUnion('kind', [z.object({ kind: z.literal('organization') }).strict(),
  z.object({ kind: z.literal('account'), accountId: account }).strict(),
  z.object({ kind: z.literal('department'), departmentId: uuid, descendants: z.boolean().default(false) }).strict()]);
const resourceSchema = z.object({ scope: scopeSchema, id: z.string(), label, departmentId: uuid.nullable().default(null),projectId:uuid.optional(),
  maximum: accessSchema, archived: z.boolean().default(false) }).strict();
const grantSchema = z.object({ id: z.string().regex(/^[a-f0-9]{64}$/), scope: scopeSchema, resourceId: z.string(), audience: audienceSchema,
  decision: z.enum(['allow', 'deny']), access: accessSchema.optional(),firstVersion:z.number().int().positive().optional() }).strict();
const guestResourceSchema=z.object({scope:scopeSchema,resourceId:z.string(),projectId:uuid.optional(),access:accessSchema,firstVersion:z.number().int().positive().optional()}).strict();
const guestScopeSchema=z.object({expiresAt:z.number().int().positive(),resources:z.array(guestResourceSchema).min(1).max(64)}).strict();
const memberSchema = z.object({ accountId: account, role: OrganizationRoleSchema.or(z.literal('guest')), active: z.boolean(), joinId: uuid,guest:guestScopeSchema.extend({invitationId:uuid}).strict().optional() }).strict();
const projectMemberSchema=z.object({accountId:account,organizationJoinId:uuid,joinId:uuid,createdAt:z.number().int().nonnegative()}).strict();
const projectSchema=z.object({id:uuid,revision:z.number().int().positive(),name:label,workspace:z.string().refine(value=>isAbsolute(value)&&!value.includes('\0')),projectRoot:z.string().refine(value=>isAbsolute(value)&&!value.includes('\0')),ownerAccountId:account,ownerJoinId:uuid,archived:z.boolean(),members:z.array(projectMemberSchema).min(1).max(500),createdAt:z.number().int().nonnegative()}).strict();
const departmentSchema = z.object({ id: uuid, name: label, parentId: uuid.nullable(), members: z.array(account).max(500) }).strict();
const invitationSchema = z.object({ id: uuid, accountId: account, departmentIds: z.array(uuid).max(128), createdBy: account.nullable(),
  expiresAt: z.number().int().nonnegative(), status: z.enum(['pending', 'accepted', 'cancelled']), joinId: uuid.optional(),kind:z.literal('guest').optional(),guest:guestScopeSchema.optional() }).strict();
const organizationSchema = z.object({ id: uuid, name: label, revision: z.number().int().positive(), archived: z.boolean(),
  members: z.array(memberSchema).min(1).max(500), departments: z.array(departmentSchema).max(128), resources: z.array(resourceSchema).max(1000),
  grants: z.array(grantSchema).max(5000), invitations: z.array(invitationSchema),projects:z.array(projectSchema).max(128).default([]), createdAt: z.number().int().nonnegative() }).strict();
type Organization = z.output<typeof organizationSchema>;
type Resource = z.output<typeof resourceSchema>;
type Grant = z.output<typeof grantSchema>;
type Project=z.output<typeof projectSchema>;
const operationSchema = z.object({ organizationId: uuid.nullable(), actor: z.string(), requestId: z.string(), fingerprint: z.string(), result: z.record(z.string(), z.unknown()) }).strict();
const storeSchema = z.object({ version: z.literal(1), organizations: z.array(organizationSchema).max(128), operations: z.array(operationSchema) }).strict();
type Store = z.output<typeof storeSchema>;
const change = z.object({ revision: z.number().int().positive(), requestId: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/) });
const projectChange=change.extend({projectId:uuid,projectRevision:z.number().int().positive()});
const changeSchema = z.discriminatedUnion('action', [
  change.extend({action:z.literal('register-project'),name:label,workspace:z.string(),ownerAccountId:account}).strict(),
  projectChange.extend({action:z.literal('rename-project'),name:label}).strict(),
  projectChange.extend({action:z.literal('archive-project'),archived:z.boolean()}).strict(),
  projectChange.extend({action:z.literal('add-project-member'),accountId:account,organizationJoinId:uuid}).strict(),
  projectChange.extend({action:z.literal('remove-project-member'),accountId:account,joinId:uuid}).strict(),
  projectChange.extend({action:z.literal('leave-project'),joinId:uuid}).strict(),
  projectChange.extend({action:z.literal('transfer-project'),accountId:account,joinId:uuid}).strict(),
  change.extend({ action: z.literal('rename'), name: label }).strict(),
  change.extend({ action: z.literal('archive'), archived: z.boolean() }).strict(),
  change.extend({ action: z.literal('invite'), accountId: account, departmentIds: z.array(uuid).max(128).default([]) }).strict(),
  change.extend({action:z.literal('invite-guest'),accountId:account,expiresAt:z.number().int().positive(),accessExpiresAt:z.number().int().positive(),resources:z.array(guestResourceSchema.omit({firstVersion:true})).min(1).max(64)}).strict(),
  change.extend({action:z.literal('revoke-guest'),accountId:account,joinId:uuid}).strict(),
  change.extend({ action: z.literal('cancel-invitation'), invitationId: uuid }).strict(),
  change.extend({ action: z.literal('set-member-role'), accountId: account, role: z.enum(['admin', 'member']) }).strict(),
  change.extend({ action: z.literal('remove-member'), accountId: account }).strict(),
  change.extend({ action: z.literal('save-department'), id: uuid.optional(), name: label, parentId: uuid.nullable().optional(), members: z.array(account).max(500).optional() }).strict(),
  change.extend({ action: z.literal('remove-department'), id: uuid }).strict(),
  change.extend({ action: z.literal('register-resource'), resource: resourceSchema.omit({ archived: true }).extend({ departmentId: uuid.nullable().optional() }) }).strict(),
  change.extend({ action: z.literal('archive-resource'), scope: scopeSchema, resourceId: z.string(), archived: z.boolean() }).strict(),
  change.extend({ action: z.literal('save-grant'), scope: scopeSchema, resourceId: z.string(), audience: audienceSchema,
    decision: z.enum(['allow', 'deny']), access: accessSchema.optional() }).strict(),
  change.extend({ action: z.literal('remove-grant'), id: z.string().regex(/^[a-f0-9]{64}$/) }).strict(),
]);
export class OrganizationError extends Error { constructor(readonly status: number, message: string) { super(message); } }
export type OrganizationBinding = { organizationId: string; scope: OrganizationScope; id: string; access: (OrganizationAccess&{firstVersion?:number}) | null };
const fingerprint = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const resourceKey = (scope: OrganizationScope, id: string) => scope + ':' + id;
function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new OrganizationError(400, 'Provide valid organization fields, the displayed revision and a stable request ID.');
  return parsed.data;
}
function validAccess(scope: OrganizationScope, access: OrganizationAccess) {
  const allowed: readonly string[] = resourcePermissions[scope];
  if (accessFlags.some(flag => access[flag] && (!allowed.includes(flag) || flag !== 'files' && access.role !== 'participant')) ||
    scope === 'shared-templates' && access.role !== 'viewer') throw new OrganizationError(400, 'These permissions do not apply to this resource and role.');
}
function validResource(resource: Resource) {
  const validId = resource.scope === 'shared-templates' ? /^[a-z0-9][a-z0-9-]{0,47}$/.test(resource.id) : uuid.safeParse(resource.id).success;
  if (!validId) throw new OrganizationError(400, 'Provide the original resource ID.');
  validAccess(resource.scope, resource.maximum);
}
function activeMember(org: Organization, accountId: string) { return org.members.find(row => row.accountId === accountId && row.active&&(row.role!=='guest'||!!row.guest&&row.guest.expiresAt>Date.now())); }
const fullMember=(org:Organization,accountId:string)=>{const member=activeMember(org,accountId);return member?.role==='guest'?undefined:member;};
function requireMember(org: Organization, actor: string) {
  const member = !org.archived && activeMember(org, actor);
  if (!member) throw new OrganizationError(404, 'Organization not found for this account.');
  return member;
}
function requireManager(org: Organization, actor?: string) {
  if (actor === undefined) return;
  if (!['owner','admin'].includes(requireMember(org, actor).role)) throw new OrganizationError(403, 'Only the organization owner and admins can manage membership and grants.');
}
function requireOwner(org: Organization, actor?: string) {
  if (actor !== undefined && !isOwnerRole(requireMember(org, actor).role)) throw new OrganizationError(403, 'Only the organization owner can change this setting.');
}
function requireHost(actor?: string) { if (actor !== undefined) throw new OrganizationError(403, 'Only the local host can register resources and set delegation limits.'); }
function project(org:Organization,id:string){const row=org.projects.find(row=>row.id===id);if(!row)throw new OrganizationError(404,'Original organization project not found.');return row;}
function projectMember(org:Organization,row:Project,accountId:string){const member=fullMember(org,accountId);return member&&row.members.find(item=>item.accountId===accountId&&item.organizationJoinId===member.joinId);}
function projectOwner(org:Organization,row:Project,actor:string){const member=projectMember(org,row,actor);return !!member&&row.ownerAccountId===actor&&row.ownerJoinId===member.joinId;}
function requireProjectOwner(org:Organization,row:Project,actor?:string){if(actor!==undefined){requireMember(org,actor);if(!projectOwner(org,row,actor))throw new OrganizationError(403,'Only the original project owner can change its membership or ownership.');}}
function managesResource(org:Organization,resource:Resource,actor?:string){return actor===undefined||['owner','admin'].includes(requireMember(org,actor).role)||!!resource.projectId&&projectOwner(org,project(org,resource.projectId),actor);}
function department(org: Organization, id: string) {
  const found = org.departments.find(row => row.id === id);
  if (!found) throw new OrganizationError(404, 'Department not found.');
  return found;
}
function departmentAudience(org: Organization, audience: Extract<Grant['audience'], { kind: 'department' }>, accountId: string) {
  return org.departments.some(row => {
    if (!row.members.includes(accountId)) return false;
    let current: typeof row | undefined = row;
    do { if (current.id === audience.departmentId) return true; current = current.parentId ? org.departments.find(item => item.id === current!.parentId) : undefined; }
    while (audience.descendants && current);
    return false;
  });
}
function effectiveAccess(org: Organization, resource: Resource, accountId: string): (OrganizationAccess&{firstVersion?:number}) | null {
  const member=activeMember(org,accountId);
  if (org.archived || resource.archived || !member) return null;
  if(member.role==='guest'){
    const selected=member.guest!.resources.find(row=>row.scope===resource.scope&&row.resourceId===resource.id&&row.projectId===resource.projectId);
    if(!selected||resource.projectId&&project(org,resource.projectId).archived)return null;
    const denied=org.grants.some(grant=>grant.scope===resource.scope&&grant.resourceId===resource.id&&grant.decision==='deny'&&(grant.audience.kind==='organization'||grant.audience.kind==='account'&&grant.audience.accountId===accountId));
    if(denied)return null;
    const role=selected.access.role==='participant'&&resource.maximum.role==='participant'?'participant':'viewer',result=accessSchema.parse({role});
    for(const flag of accessFlags)result[flag]=resource.maximum[flag]&&selected.access[flag]&&(flag==='files'||role==='participant');
    return {...result,...(resource.scope==='shared-pages'&&selected.firstVersion!==undefined?{firstVersion:selected.firstVersion}:{})};
  }
  if(resource.projectId){const row=project(org,resource.projectId);if(row.archived||!projectMember(org,row,accountId))return null;}
  const candidates = org.grants.filter(grant => grant.scope === resource.scope && grant.resourceId === resource.id);
  let selected: Grant[] = [];
  const decision = checkPermission((connector, tool) => {
    const rows = candidates.filter(grant => tool !== null ? grant.audience.kind === 'account' && grant.audience.accountId === accountId
      : connector !== null ? grant.audience.kind === 'department' && departmentAudience(org, grant.audience, accountId) : grant.audience.kind === 'organization');
    if (!rows.length) return;
    selected = rows;
    return rows.some(row => row.decision === 'deny') ? 'deny' : 'allow';
  }, 'department', accountId);
  if (decision !== 'allow') return null;
  const role = resource.maximum.role === 'participant' && selected.some(grant => grant.access?.role === 'participant') ? 'participant' : 'viewer';
  const result = accessSchema.parse({ role });
  for (const flag of accessFlags) result[flag] = resource.maximum[flag] && (flag === 'files' || role === 'participant') && selected.some(grant => grant.access?.[flag]);
  return {...result,...(resource.scope==='shared-pages'&&selected.length&&selected.every(grant=>grant.firstVersion!==undefined)?{firstVersion:Math.min(...selected.map(grant=>grant.firstVersion!))}:{})};
}
function validateStore(store: Store) {
  const organizations = new Set<string>(), resources = new Set<string>(),workspaces=new Set<string>(),projects=new Set<string>();
  for (const org of store.organizations) {
    if (organizations.has(org.id)) throw new OrganizationError(409, 'Duplicate organization identity in saved state.'); organizations.add(org.id);
    if (new Set(org.members.map(row => row.accountId)).size !== org.members.length || org.members.filter(row => row.role === 'owner').length !== 1 || org.members.filter(row => row.active && row.role === 'owner').length !== 1 ||
      new Set(org.departments.map(row => row.id)).size !== org.departments.length || new Set(org.grants.map(row => row.id)).size !== org.grants.length) throw new OrganizationError(409, 'Invalid saved organization membership or ownership.');
    for(const member of org.members){
      if((member.role==='guest')!==!!member.guest)throw new OrganizationError(409,'The saved guest role and explicit access scope disagree.');
      if(member.guest){if(new Set(member.guest.resources.map(row=>resourceKey(row.scope,row.resourceId))).size!==member.guest.resources.length)throw new OrganizationError(409,'Saved guest resources must be distinct.');for(const resource of member.guest.resources){validAccess(resource.scope,resource.access);const validId=resource.scope==='shared-templates'?/^[a-z0-9][a-z0-9-]{0,47}$/.test(resource.resourceId):uuid.safeParse(resource.resourceId).success;if(!validId)throw new OrganizationError(409,'Saved guest resource identity is invalid.');}}
    }
    for(const invitation of org.invitations){if((invitation.kind==='guest')!==!!invitation.guest||invitation.kind==='guest'&&(invitation.departmentIds.length||invitation.guest!.expiresAt<=invitation.expiresAt))throw new OrganizationError(409,'Saved guest invitations require their original explicit scope and lifetime, without department membership.');if(invitation.guest){if(new Set(invitation.guest.resources.map(row=>resourceKey(row.scope,row.resourceId))).size!==invitation.guest.resources.length)throw new OrganizationError(409,'Saved guest invitation resources must be distinct.');for(const resource of invitation.guest.resources)validAccess(resource.scope,resource.access);}}
    for(const row of org.projects){if(projects.has(row.id)||workspaces.has(row.workspace)||new Set(row.members.map(member=>member.accountId)).size!==row.members.length||new Set(row.members.map(member=>member.joinId)).size!==row.members.length||row.members.some(member=>activeMember(org,member.accountId)?.joinId!==member.organizationJoinId)||!projectOwner(org,row,row.ownerAccountId))throw new OrganizationError(409,'The original project membership, workspace or owner generation is invalid.');projects.add(row.id);workspaces.add(row.workspace);}
    const siblings = new Set<string>();
    for (const row of org.departments) {
      const name = JSON.stringify([row.parentId, row.name.toLowerCase()]);
      if (siblings.has(name) || new Set(row.members).size !== row.members.length || row.members.some(id => !fullMember(org, id))) throw new OrganizationError(409, 'Department members or sibling names conflict.'); siblings.add(name);
      let current: typeof row | undefined = row; const seen = new Set<string>();
      while (current) { if (seen.has(current.id)) throw new OrganizationError(409, 'Department hierarchy cannot contain a cycle.'); seen.add(current.id); current = current.parentId ? department(org, current.parentId) : undefined; }
    }
    for (const resource of org.resources) {
      validResource(resource); if (resource.departmentId) department(org, resource.departmentId);
      if(resource.projectId)project(org,resource.projectId);
      const key = resourceKey(resource.scope, resource.id); if (resources.has(key)) throw new OrganizationError(409, 'This resource already belongs to an organization.'); resources.add(key);
    }
    for (const grant of org.grants) {
      if (!org.resources.some(row => row.scope === grant.scope && row.id === grant.resourceId) || (grant.decision === 'allow') !== !!grant.access) throw new OrganizationError(409, 'Invalid saved organization resource grant.');
      if (grant.access) validAccess(grant.scope, grant.access);
      if (grant.audience.kind === 'department') department(org, grant.audience.departmentId);
      if (grant.audience.kind === 'account' && !org.members.some(row=>row.accountId===grant.audience.accountId&&row.active)) throw new OrganizationError(409, 'A resource grant references an inactive member.');
    }
  }
}

/** Membership and resource policy only; Pi remains the sole task/execution store. */
export class Organizations {
  private changes = new SerialQueue();
  private path: string;
  private devicesPath:string;
  constructor(dataDir: string, private validateResource: (scope: OrganizationScope, id: string) => Promise<void|{version?:number;workspace?:string}>) { this.path = join(dataDir, 'organizations.json');this.devicesPath=join(dataDir,'remote','devices.json'); }
  private async pairedAccounts():Promise<string[]>{
    let devices:unknown;try{devices=await readJson<unknown>(this.devicesPath);}catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return [];throw new OrganizationError(409,'The original paired-account directory could not be read.');}
    const rows=z.array(z.object({accountId:account,deviceId:account,tokenHash:z.string().regex(/^[a-f0-9]{64}$/)})).safeParse(devices);
    if(!rows.success)throw new OrganizationError(409,'The original paired-account directory is invalid.');
    return [...new Set(rows.data.map(row=>row.accountId))].sort();
  }
  private async pairedAccount(accountId:string){
    if(!(await this.pairedAccounts()).includes(accountId))throw new OrganizationError(404,'Select an existing paired account before creating or accepting a guest invitation.');
  }
  private async guestResources(org:Organization,selected:z.output<typeof guestResourceSchema>[]){
    if(new Set(selected.map(row=>resourceKey(row.scope,row.resourceId))).size!==selected.length)throw new OrganizationError(400,'Choose each original guest resource once.');
    const result:z.output<typeof guestResourceSchema>[]=[];
    for(const item of selected){
      const resource=org.resources.find(row=>row.scope===item.scope&&row.id===item.resourceId);
      if(!resource||resource.archived||resource.projectId!==item.projectId||resource.projectId&&project(org,resource.projectId).archived)throw new OrganizationError(409,'Choose current registered resources under their exact original project boundary.');
      validAccess(item.scope,item.access);
      if(item.access.role==='participant'&&resource.maximum.role!=='participant'||accessFlags.some(flag=>item.access[flag]&&!resource.maximum[flag]))throw new OrganizationError(403,'Guest access exceeds the original host delegation limit.');
      const current=await this.validateResource(resource.scope,resource.id);if(resource.scope==='shared-pages'&&(!current?.version||!Number.isSafeInteger(current.version)))throw new OrganizationError(409,'The original shared-page source version is unavailable for this guest scope.');const firstVersion=resource.scope==='shared-pages'?Math.max(item.firstVersion??0,current?.version??0):0;
      result.push({...item,...(firstVersion?{firstVersion}:{})});
    }
    return result;
  }
  private async load(): Promise<Store> {
    const saved = await readJson<unknown>(this.path).catch(error => { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; });
    if (saved === undefined) return { version: 1, organizations: [], operations: [] };
    const parsed = storeSchema.safeParse(saved);
    if (!parsed.success) throw new OrganizationError(409, 'The saved organization policy is invalid.');
    validateStore(parsed.data); return parsed.data;
  }
  private find(store: Store, id: string) {
    const org = store.organizations.find(row => row.id === id);
    if (!org) throw new OrganizationError(404, 'Organization not found.'); return org;
  }
  private replay(store: Store, organizationId: string | null, actor: string | undefined, requestId: string, hash: string) {
    const receipt = store.operations.find(row => row.organizationId === organizationId && row.actor === (actor === undefined ? 'host' : 'account:' + actor) && row.requestId === requestId);
    if (receipt && receipt.fingerprint !== hash) throw new OrganizationError(409, 'This organization request already has different content.'); return receipt?.result;
  }
  private async save(store: Store, org: Organization, actor: string | undefined, requestId: string, hash: string, result: Record<string, unknown>, create = false) {
    if (!storeSchema.safeParse(store).success) throw new OrganizationError(409, 'This change exceeds the organization limits or contains invalid policy state.');
    validateStore(store);
    store.operations.push({ organizationId: create ? null : org.id, actor: actor === undefined ? 'host' : 'account:' + actor, requestId, fingerprint: hash, result });
    await atomicJson(this.path, store); return result;
  }
  create(input: unknown) {
    const value = parse(z.object({ name: label, ownerAccountId: account, requestId: change.shape.requestId }).strict(), input);
    return this.changes.run(async () => {
      const store = await this.load(), hash = fingerprint(['create', value]), receipt = this.replay(store, null, undefined, value.requestId, hash);
      if (receipt) return receipt;
      const org: Organization = { id: randomUUID(), name: value.name, revision: 1, archived: false, createdAt: Date.now(),
        members: [{ accountId: value.ownerAccountId, role: 'owner', active: true, joinId: randomUUID() }], departments: [], resources: [], grants: [], invitations: [],projects:[] };
      if (store.organizations.length >= 128) throw new OrganizationError(409, 'The organization directory is full.'); store.organizations.push(org);
      return this.save(store, org, undefined, value.requestId, hash, { id: org.id, revision: org.revision }, true);
    });
  }
  list(actor?: string) {
    return this.changes.run(async () => (await this.load()).organizations.filter(org => actor === undefined || !org.archived && activeMember(org, actor)).map(org => ({
      id: org.id, name: org.name, revision: org.revision, archived: org.archived, role: actor === undefined ? null : activeMember(org, actor)!.role,
      memberCount: org.members.filter(member => member.active&&member.role!=='guest').length,guestCount:org.members.filter(member=>member.role==='guest'&&activeMember(org,member.accountId)).length, departmentCount:actor!==undefined&&activeMember(org,actor)?.role==='guest'?0:org.departments.length,projectCount:org.projects.filter(row=>!row.archived&&(actor===undefined||projectMember(org,row,actor))).length,
    })));
  }
  invitations(actor: string) {
    parse(account, actor);
    return this.changes.run(async () => (await this.load()).organizations.filter(org => !org.archived && !activeMember(org, actor)).flatMap(org =>
      org.invitations.filter(row => row.accountId === actor && row.status === 'pending' && row.expiresAt > Date.now() &&
        (row.createdBy === null || activeMember(org, row.createdBy)?.role === 'owner' || activeMember(org, row.createdBy)?.role === 'admin')).map(row => ({
        organizationId: org.id, organizationName: org.name, invitationId: row.id, expiresAt: row.expiresAt,
        departments: org.departments.filter(dept => row.departmentIds.includes(dept.id)).map(dept => ({ id: dept.id, name: dept.name })),
        ...(row.kind==='guest'?{kind:'guest' as const,accessExpiresAt:row.guest!.expiresAt,resources:row.guest!.resources.map(item=>({scope:item.scope,id:item.resourceId,label:org.resources.find(resource=>resource.scope===item.scope&&resource.id===item.resourceId)?.label??item.resourceId,projectId:item.projectId,access:item.access}))}:{}),
      }))));
  }
  operation(id: string | null, requestId: unknown, actor?: string) {
    const key = parse(change.shape.requestId, requestId);
    if (id === null) requireHost(actor);
    return this.changes.run(async () => ({ result: (await this.load()).operations.find(row => row.organizationId === id &&
      row.actor === (actor === undefined ? 'host' : 'account:' + actor) && row.requestId === key)?.result ?? null }));
  }
  accessFor(id: string, accountId: string, actor?: string) {
    parse(account, accountId);
    return this.changes.run(async () => {
      const org = this.find(await this.load(), id); requireManager(org, actor);
      if (!activeMember(org, accountId)) throw new OrganizationError(404, 'Choose an active organization account.');
      return { id, revision: org.revision, accountId, resources: org.resources.map(row => ({
        scope: row.scope, id: row.id, label: row.label, archived: row.archived, access: effectiveAccess(org, row, accountId),
      })) };
    });
  }
  view(id: string, actor?: string) {
    return this.changes.run(async () => {
      const org = this.find(await this.load(), id), member = actor === undefined ? undefined : requireMember(org, actor), canManage = actor === undefined || ['owner','admin'].includes(member!.role);
      if(member?.role==='guest')return {id:org.id,name:org.name,revision:org.revision,archived:org.archived,createdAt:org.createdAt,members:[{accountId:member.accountId,role:member.role,active:true,joinId:member.joinId,manageable:false}],departments:[],projects:[],grants:[],invitations:[],canManage:false,guestAccess:{expiresAt:member.guest!.expiresAt},resources:org.resources.filter(row=>effectiveAccess(org,row,actor!)).map(row=>({scope:row.scope,id:row.id,label:row.label,archived:row.archived,departmentId:null,projectId:row.projectId,allowedFlags:resourcePermissions[row.scope],canManage:false,access:effectiveAccess(org,row,actor!)}))};
      return { ...org,...(canManage?{pairedAccounts:await this.pairedAccounts()}:{}), members: org.members.filter(row => row.active&&(row.role!=='guest'||canManage)).map(row => ({ ...row, manageable: canManage && row.role !== 'owner' && row.role!=='guest' && row.accountId !== actor })),
        projects:org.projects.filter(row=>canManage||projectMember(org,row,actor!)).map(row=>({...row,...(actor===undefined?{}:{workspace:undefined,projectRoot:undefined}),canManage:actor===undefined||projectOwner(org,row,actor)})),
        resources: (canManage ? org.resources : org.resources.filter(row => effectiveAccess(org, row, actor!)||managesResource(org,row,actor))).map(row => ({ ...row,allowedFlags:resourcePermissions[row.scope],canManage:managesResource(org,row,actor), ...(actor === undefined ? {} : { access: effectiveAccess(org, row, actor) }) })), grants: org.grants.filter(grant=>canManage||org.resources.some(row=>row.scope===grant.scope&&row.id===grant.resourceId&&managesResource(org,row,actor))),
        invitations: canManage ? org.invitations.filter(row => row.status === 'pending' && row.expiresAt > Date.now()) : [], canManage };
    });
  }
  change(id: string, input: unknown, actor?: string) {
    const value = parse(changeSchema, input);
    return this.changes.run(async () => {
      const store = await this.load(), org = this.find(store, id);
      if(value.action==='register-project')requireHost(actor);
      else if('projectId'in value){const selected=project(org,value.projectId);if(value.action==='leave-project'){if(actor===undefined||!projectMember(org,selected,actor))throw new OrganizationError(404,'Original project membership not found.');}else requireProjectOwner(org,selected,actor);}
      else if(value.action==='save-grant'||value.action==='remove-grant'){const resource=value.action==='save-grant'?org.resources.find(row=>row.scope===value.scope&&row.id===value.resourceId):org.resources.find(row=>org.grants.some(grant=>grant.id===value.id&&grant.scope===row.scope&&grant.resourceId===row.id));if(!resource||!managesResource(org,resource,actor))requireManager(org,actor);}
      else requireManager(org, actor);
      if (value.action === 'rename' || value.action === 'archive') requireOwner(org, actor);
      if (value.action === 'register-resource' || value.action === 'archive-resource') requireHost(actor);
      const hash = fingerprint(value), receipt = this.replay(store, id, actor, value.requestId, hash); if (receipt) return receipt;
      if (value.revision !== org.revision) throw new OrganizationError(409, 'The organization changed. Read its current revision.');
      if('projectId'in value&&project(org,value.projectId).revision!==value.projectRevision)throw new OrganizationError(409,'The original project changed. Read its current ownership and member revision.');
      let extra: Record<string, unknown> = {};
      switch (value.action) {
        case 'register-project':{
          const owner=fullMember(org,value.ownerAccountId);if(!owner)throw new OrganizationError(400,'Choose the current full organization member that owns this project.');
          if(!isAbsolute(value.workspace))throw new OrganizationError(400,'Choose the original absolute project workspace.');const workspace=(await Workspace.open(value.workspace,{create:false})).root,root=await memoryProject(workspace);
          if(!root||store.organizations.some(item=>item.projects.some(row=>row.workspace===workspace)))throw new OrganizationError(409,'This workspace is unavailable or already has a retained organization project.');
          const now=Date.now(),member={accountId:owner.accountId,organizationJoinId:owner.joinId,joinId:randomUUID(),createdAt:now},row:Project={id:randomUUID(),revision:1,name:value.name,workspace,projectRoot:root,ownerAccountId:owner.accountId,ownerJoinId:member.joinId,archived:false,members:[member],createdAt:now};org.projects.push(row);extra={projectId:row.id,projectRevision:row.revision};break;
        }
        case 'rename-project':case 'archive-project':case 'add-project-member':case 'remove-project-member':case 'leave-project':case 'transfer-project':{
          const selected=project(org,value.projectId);
          if(value.action==='rename-project')selected.name=value.name;
          else if(value.action==='archive-project')selected.archived=value.archived;
          else if(value.action==='add-project-member'){
            if(selected.archived)throw new OrganizationError(409,'Restore this original project before adding members.');const member=fullMember(org,value.accountId);
            if(!member||member.joinId!==value.organizationJoinId)throw new OrganizationError(409,'The original organization membership generation changed.');
            if(projectMember(org,selected,value.accountId))throw new OrganizationError(409,'This account already belongs to the project.');selected.members.push({accountId:value.accountId,organizationJoinId:member.joinId,joinId:randomUUID(),createdAt:Date.now()});
          }else{
            const accountId=value.action==='leave-project'?actor!:value.accountId,member=projectMember(org,selected,accountId);
            if(!member||member.joinId!==value.joinId)throw new OrganizationError(409,'The original project membership changed or was recreated.');
            if(value.action==='transfer-project'){if(selected.archived||selected.ownerAccountId===accountId)throw new OrganizationError(409,'Choose another current project member on this active project.');const previousOwner=selected.ownerAccountId;selected.ownerAccountId=accountId;selected.ownerJoinId=member.joinId;extra={previousOwner};}
            else{if(selected.ownerAccountId===accountId)throw new OrganizationError(400,'The project owner must explicitly hand over ownership before leaving or removal.');selected.members=selected.members.filter(row=>row.joinId!==member.joinId);org.grants=org.grants.filter(grant=>grant.audience.kind!=='account'||grant.audience.accountId!==accountId||!org.resources.some(row=>row.projectId===selected.id&&row.scope===grant.scope&&row.id===grant.resourceId));}
          }
          selected.revision++;extra={...extra,projectId:selected.id,projectRevision:selected.revision,ownerAccountId:selected.ownerAccountId};break;
        }
        case 'rename': org.name = value.name; break;
        case 'archive': org.archived = value.archived; break;
        case 'invite': {
          if(org.members.some(row=>row.accountId===value.accountId&&row.role==='guest'&&row.active))throw new OrganizationError(409,'Revoke the original guest membership before explicitly inviting this account as a full member.');
          if (activeMember(org, value.accountId)) throw new OrganizationError(409, 'This account is already an organization member.');
          for (const dept of value.departmentIds) department(org, dept);
          for (const invitation of org.invitations) if (invitation.accountId === value.accountId && invitation.status === 'pending') invitation.status = 'cancelled';
          if (org.invitations.filter(row => row.status === 'pending' && row.expiresAt > Date.now()).length >= MAX_PENDING_INVITATIONS) throw new OrganizationError(409, 'This organization has too many pending invitations.');
          const invitation = { id: randomUUID(), accountId: value.accountId, departmentIds: [...new Set(value.departmentIds)], createdBy: actor ?? null,
            expiresAt: Date.now() + ORGANIZATION_INVITATION_TTL_MS, status: 'pending' as const }; org.invitations.push(invitation); extra = { invitation }; break;
        }
        case 'invite-guest':{
          const now=Date.now();
          if(activeMember(org,value.accountId))throw new OrganizationError(409,'This account already has current organization membership. Revoke the original guest before replacing its scope.');
          if(value.expiresAt<=now||value.expiresAt>now+ORGANIZATION_INVITATION_TTL_MS||value.accessExpiresAt<=value.expiresAt||value.accessExpiresAt>now+90*24*60*60_000)throw new OrganizationError(400,'Choose an invitation expiry within seven days and a later guest access expiry within ninety days.');
          await this.pairedAccount(value.accountId);const resources=await this.guestResources(org,value.resources);
          for(const invitation of org.invitations)if(invitation.accountId===value.accountId&&invitation.status==='pending')invitation.status='cancelled';
          if(org.invitations.filter(row=>row.status==='pending'&&row.expiresAt>now).length>=MAX_PENDING_INVITATIONS)throw new OrganizationError(409,'This organization has too many pending invitations.');
          const invitation={id:randomUUID(),accountId:value.accountId,departmentIds:[],createdBy:actor??null,expiresAt:value.expiresAt,status:'pending' as const,kind:'guest' as const,guest:{expiresAt:value.accessExpiresAt,resources}};
          org.invitations.push(invitation);extra={invitation};break;
        }
        case 'revoke-guest':{
          const target=org.members.find(row=>row.accountId===value.accountId&&row.role==='guest'&&row.active&&row.joinId===value.joinId);
          if(!target)throw new OrganizationError(409,'The original guest membership generation changed or was already revoked.');
          target.active=false;org.grants=org.grants.filter(row=>row.audience.kind!=='account'||row.audience.accountId!==value.accountId);
          for(const invitation of org.invitations)if(invitation.accountId===value.accountId&&invitation.status==='pending')invitation.status='cancelled';
          extra={accountId:target.accountId,joinId:target.joinId,revoked:true};break;
        }
        case 'cancel-invitation': {
          const invitation = org.invitations.find(row => row.id === value.invitationId); if (!invitation) throw new OrganizationError(404, 'Invitation not found.');
          if (invitation.status === 'pending') invitation.status = 'cancelled'; break;
        }
        case 'set-member-role': case 'remove-member': {
          const target = org.members.find(row => row.accountId === value.accountId);
          if (!target?.active) throw new OrganizationError(404, 'Active organization member not found.');
          if(target.role==='guest')throw new OrganizationError(400,'Guest membership cannot acquire an organization role. Revoke its exact original guest generation instead.');
          if (target.role === 'owner') throw new OrganizationError(400, 'The organization owner cannot be removed or assigned another role.');
          if (value.action === 'remove-member' && value.accountId === actor) throw new OrganizationError(403, 'Use another organization manager to remove this membership.');
          if (value.action === 'set-member-role') target.role = value.role; else {
            const projectChanges=[];for(const selected of org.projects.filter(row=>row.members.some(member=>member.accountId===value.accountId))){selected.members=selected.members.filter(member=>member.accountId!==value.accountId);if(selected.ownerAccountId===value.accountId){let successor=selected.members.filter(member=>activeMember(org,member.accountId)?.joinId===member.organizationJoinId).sort((left,right)=>left.createdAt-right.createdAt||left.joinId.localeCompare(right.joinId))[0];if(!successor){const fallback=activeMember(org,actor??org.members.find(member=>member.role==='owner')!.accountId)!;successor={accountId:fallback.accountId,organizationJoinId:fallback.joinId,joinId:randomUUID(),createdAt:Date.now()};selected.members.push(successor);}selected.ownerAccountId=successor.accountId;selected.ownerJoinId=successor.joinId;}selected.revision++;projectChanges.push({projectId:selected.id,projectRevision:selected.revision,ownerAccountId:selected.ownerAccountId});}if(projectChanges.length)extra={projectChanges};
            target.active = false;
            for (const dept of org.departments) dept.members = dept.members.filter(accountId => accountId !== value.accountId);
            org.grants = org.grants.filter(grant => grant.audience.kind !== 'account' || grant.audience.accountId !== value.accountId);
          }
          if (value.action === 'remove-member' || value.role === 'member') for (const invitation of org.invitations) {
            if (invitation.status === 'pending' && (invitation.createdBy === value.accountId || value.action === 'remove-member' && invitation.accountId === value.accountId)) invitation.status = 'cancelled';
          }
          break;
        }
        case 'save-department': {
          const previous = value.id ? department(org, value.id) : undefined;
          const parentId = value.parentId === undefined ? previous?.parentId ?? null : value.parentId, members = value.members ?? previous?.members ?? [];
          if (parentId) department(org, parentId);
          if (members.some(accountId => !fullMember(org, accountId))) throw new OrganizationError(400, 'Choose full organization members for this department; guests have only their explicit resource scope.');
          const dept = { id: value.id ?? randomUUID(), name: value.name, parentId, members: [...new Set(members)] };
          if (value.id) org.departments[org.departments.indexOf(department(org, value.id))] = dept; else org.departments.push(dept); extra = { departmentId: dept.id }; break;
        }
        case 'remove-department': {
          department(org, value.id);
          if (org.departments.some(row => row.parentId === value.id) || org.resources.some(row => row.departmentId === value.id)) throw new OrganizationError(409, 'Move this department’s children and resources before removing it.');
          org.departments = org.departments.filter(row => row.id !== value.id); org.grants = org.grants.filter(row => row.audience.kind !== 'department' || row.audience.departmentId !== value.id);
          for (const invitation of org.invitations) if (invitation.status === 'pending' && invitation.departmentIds.includes(value.id)) invitation.status = 'cancelled'; break;
        }
        case 'register-resource': {
          const current = org.resources.findIndex(row => row.scope === value.resource.scope && row.id === value.resource.id);
          const previous = org.resources[current], resource = { ...value.resource,...((value.resource.projectId??previous?.projectId)?{projectId:value.resource.projectId??previous?.projectId}:{}), archived: previous?.archived ?? false,
            departmentId: value.resource.departmentId === undefined ? previous?.departmentId ?? null : value.resource.departmentId };
          validResource(resource);const actual=await this.validateResource(resource.scope, resource.id);
          if(previous?.projectId&&resource.projectId!==previous.projectId)throw new OrganizationError(409,'Resource editing cannot move or remove its original project membership boundary.');
          if(resource.projectId){const selected=project(org,resource.projectId);if(selected.archived||resource.scope!=='shared-templates'&&(!actual||actual.workspace!==selected.workspace||await memoryProject(actual.workspace)!==selected.projectRoot))throw new OrganizationError(409,'The original resource does not belong to this active project workspace.');}
          if (current < 0) org.resources.push(resource); else org.resources[current] = resource; break;
        }
        case 'archive-resource': {
          const resource = org.resources.find(row => row.scope === value.scope && row.id === value.resourceId); if (!resource) throw new OrganizationError(404, 'Registered resource not found.');
          resource.archived = value.archived; break;
        }
        case 'save-grant': {
          const resource = org.resources.find(row => row.scope === value.scope && row.id === value.resourceId); if (!resource) throw new OrganizationError(404, 'Register the original resource on the host first.');
          if ((value.decision === 'allow') !== !!value.access) throw new OrganizationError(400, 'Allow requires explicit access; deny carries no access.');
          if (value.access) {
            validAccess(value.scope, value.access);
            if (value.access.role === 'participant' && resource.maximum.role !== 'participant' || accessFlags.some(flag => value.access![flag] && !resource.maximum[flag])) throw new OrganizationError(403, 'This grant exceeds the host’s resource delegation limit.');
          }
          if (value.audience.kind === 'department') department(org, value.audience.departmentId);
          if (value.audience.kind === 'account' && !activeMember(org, value.audience.accountId)) throw new OrganizationError(400, 'Choose an active organization account.');
          if(value.audience.kind==='account'&&activeMember(org,value.audience.accountId)?.role==='guest'&&value.decision==='allow')throw new OrganizationError(400,'Guest allowances come only from the accepted explicit invitation scope. Revoke and invite again to change that scope.');
          const audienceId = value.audience.kind === 'organization' ? '' : value.audience.kind === 'account' ? value.audience.accountId : value.audience.departmentId;
          const grantId = fingerprint([value.scope, value.resourceId, value.audience.kind, audienceId]);
          const previous=org.grants.find(row=>row.id===grantId),page=value.scope==='shared-pages'&&value.decision==='allow'?await this.validateResource(value.scope,value.resourceId):undefined;
          const firstVersion=value.scope==='shared-pages'&&value.decision==='allow'?(previous?.decision==='allow'?previous.firstVersion:undefined)??(page? page.version:undefined):undefined;
          org.grants = org.grants.filter(row => row.id !== grantId); org.grants.push({ id: grantId, scope: value.scope, resourceId: value.resourceId,
            audience: value.audience, decision: value.decision, ...(value.access ? { access: value.access } : {}),...(firstVersion===undefined?{}:{firstVersion}) }); extra = { grantId }; break;
        }
        case 'remove-grant': org.grants = org.grants.filter(row => row.id !== value.id); break;
      }
      org.revision++; return this.save(store, org, actor, value.requestId, hash, { id: org.id, revision: org.revision, ...extra });
    });
  }
  accept(id: string, input: unknown, actor: string) {
    const value = parse(z.object({ invitationId: uuid, requestId: change.shape.requestId }).strict(), input);
    return this.changes.run(async () => {
      const store = await this.load(), org = this.find(store, id), invitation = org.invitations.find(row => row.id === value.invitationId && row.accountId === actor);
      if (org.archived || !invitation || invitation.status === 'cancelled') throw new OrganizationError(404, 'Invitation not found for this paired account.');
      const hash = fingerprint(['accept', value]), receipt = this.replay(store, id, actor, value.requestId, hash);
      if (invitation.status === 'accepted') {
        if (activeMember(org, actor)?.joinId !== invitation.joinId) throw new OrganizationError(409, 'This original invitation cannot restore a removed membership.');
        return receipt ?? { id, revision: org.revision, accepted: true };
      }
      if (invitation.expiresAt <= Date.now()) throw new OrganizationError(409, 'This invitation expired.');
      if (invitation.createdBy !== null) requireManager(org, invitation.createdBy);
      if (activeMember(org, actor)) throw new OrganizationError(409, 'This account is already an organization member.');
      for (const dept of invitation.departmentIds) department(org, dept);
      if(invitation.kind==='guest')await this.pairedAccount(actor);
      const guest=invitation.kind==='guest'?{expiresAt:invitation.guest!.expiresAt,resources:await this.guestResources(org,invitation.guest!.resources),invitationId:invitation.id}:undefined;
      if(guest&&guest.expiresAt<=Date.now())throw new OrganizationError(409,'The original guest access expired. Ask for a new explicit invitation.');
      const joinId = randomUUID(), member:z.output<typeof memberSchema> = { accountId: actor, role: guest?'guest':'member', active: true, joinId,...(guest?{guest}:{}) };
      if(guest)org.grants=org.grants.filter(row=>row.audience.kind!=='account'||row.audience.accountId!==actor);
      org.members = [...org.members.filter(row => row.accountId !== actor), member];
      for (const dept of org.departments) if (invitation.departmentIds.includes(dept.id)) dept.members.push(actor);
      invitation.status = 'accepted'; invitation.joinId = joinId; org.revision++;
      return this.save(store, org, actor, value.requestId, hash, { id, revision: org.revision, accepted: true,...(guest?{kind:'guest',joinId,accessExpiresAt:guest.expiresAt}:{}) });
    });
  }
  withBindings<T>(accountId: string, action: (bindings: readonly OrganizationBinding[]) => Promise<T>) {
    return this.changes.run(async () => {
      return action(await this.bindingsSnapshot(accountId));
    });
  }
  async bindingsSnapshot(accountId:string){const store=await this.load();return store.organizations.flatMap(org=>org.resources.map(resource=>({organizationId:org.id,scope:resource.scope,id:resource.id,access:effectiveAccess(org,resource,accountId)})));}
}
