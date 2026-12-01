import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { z } from 'zod';
import type { LocalRuntime } from './runtime.js';
import type { Assistant } from './assistants.js';
import { AssistantError } from './assistants.js';
import type { TemplateLibrary } from './template-library.js';
import { readTemplateInstall, stagePlaybook,templateConnectionDefinitionSchema,templateInstallPlanSchema,templateReferencesSchema,type TemplateReferences } from './template-install.js';
import { resolveTemplateSelection,templateSelectionSchema } from './ports/openmaus-share/install-selection.js';
import { presetPersona, playbookSkillFiles, nativeRoutineSchedule,nativeTemplateConnection } from './ports/openmaus-share/native-components.js';
import { templateConnectionDefinition } from './mcp-tools.js';
import { routineInputValue, type Routine, type RoutineInput } from './routines.js';
import { threadTitle } from './task-threads.js';
import { pair, partHash,connectionReleaseValue } from './ports/openmaus-share/package-parts.js';
import { takesRelease } from './ports/openmaus-share/release-merge.js';
import type { PackageDefinition } from './ports/openmaus-share/package-format.js';
import { ShareError } from './ports/openmaus-share/folder-disk.js';
import { TEAM_TEMPLATE_SLUG } from './ports/openmaus-share/team-templates.js';
import { Workspace } from './workspace.js';
import { atomicJson, errorText, readJson, redactCredentials, SerialQueue } from './util.js';
import { workflowContentHash,isWorkflowMember,type TeamWorkflow } from './team-workflows.js';
import { assistantAppearanceSchema,assistantAppearanceValue } from './assistant-appearance.js';

const digest = z.string().regex(/^[a-f0-9]{64}$/), requestId = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
const key = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/), skillName = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(64);
const pin = z.object({ name: skillName, version: digest }).strict();
const fields = ['name', 'description', 'instructions', 'skills','appearance'] as const;
type Field = typeof fields[number];
const textRules = { name: z.string().min(1).max(80), description: z.string().max(1000), instructions: z.string().min(1).max(16000) };
const valuesSchema = z.object({ name: z.string(), description: z.string(), instructions: z.string(), skills: z.array(pin).max(16).optional(),appearance:assistantAppearanceSchema.nullable().optional() }).strict();
const patchSchema = z.object({ ...textRules, skills: z.array(pin).max(16),appearance:assistantAppearanceSchema.nullable() }).partial().strict(), pairSchema = z.object({ r: digest, w: digest }).strict();
const roleSchema = z.object({ kind: z.enum(['agent', 'preset']), key, id: z.string().uuid(), revision: z.number().int().positive(), values: valuesSchema,
  parts: z.object({ name: pairSchema, description: pairSchema, instructions: pairSchema, skills: pairSchema,appearance:pairSchema.optional() }).strict(),
  custom: z.array(z.enum(fields)), bindings: z.record(skillName, digest), references: z.object({ skills: z.array(skillName), playbooks: z.array(key) }).strict(),
}).strict();
const skillSchema = z.object({ kind: z.enum(['skill', 'playbook']), key, name: skillName, version: digest, part: pairSchema }).strict();
const connectionKey=z.string().regex(/^[a-z][a-z0-9_-]{0,27}$/);
const connectionStateSchema=z.object({definition:templateConnectionDefinitionSchema,revision:z.string().uuid(),creationRequest:requestId,enabled:z.boolean()}).strict();
const connectionSchema=z.object({key:connectionKey,id:templateConnectionDefinitionSchema.shape.id,revision:z.string().uuid(),creationRequest:requestId,definition:templateConnectionDefinitionSchema.optional(),part:pairSchema,custom:z.boolean()}).strict();
const sourceSchema = z.object({ slug: z.string().regex(TEAM_TEMPLATE_SLUG), digest, path: z.string(), packageId: z.string(), release: z.string() }).strict();
const memberSchema = z.object({ id: z.string().uuid(), revision: z.number().int().positive(), workspace: z.string().optional() }).strict();
const memberStepSchema = memberSchema.extend({ roleItem: z.string().optional() }).strict();
const roomValuesSchema = z.object({ title: z.string(), members: z.array(memberSchema).max(8) }).strict();
const roomSchema = z.object({ id: z.string().uuid(), key: key.optional(), revision: z.number().int().positive(), values: roomValuesSchema,
  titlePart: pairSchema, customTitle: z.boolean() }).strict();
const routineTargetSchema = z.object({ assistant: z.object({ id: z.string().uuid(), revision: z.number().int().positive() }).strict().optional(),
  room: z.object({ id: z.string().uuid(), revision: z.number().int().positive(), memberId: z.string() }).strict().optional() }).strict();
const routineValuesSchema = z.object({ objective: z.string(), schedule: z.record(z.string(), z.unknown()), target: routineTargetSchema }).strict();
const routineSchema = z.object({ id: z.string(), key, revision: z.number().int().positive(), values: routineValuesSchema,
  parts: z.object({ objective: pairSchema, schedule: pairSchema, target: pairSchema }).strict(), custom: z.array(z.enum(['objective', 'schedule'])),
  reference: z.object({ agent: key, room: key.optional() }).strict() }).strict();
const snapshotSchema = z.object({ source: sourceSchema, roles: z.record(z.string(), roleSchema), skills: z.record(z.string(), skillSchema),
  rooms: z.record(z.string(), roomSchema).optional(), routines: z.record(z.string(), routineSchema).optional(),connections:z.record(z.string(),connectionSchema).optional(), head: digest.nullable() }).strict();
const keptSchema = z.object({ item: z.string(), reason: z.string() }).strict();
const connectionStepSchema=z.object({kind:z.literal('connection'),item:z.string(),id:templateConnectionDefinitionSchema.shape.id,before:connectionStateSchema,definition:templateConnectionDefinitionSchema,started:z.boolean().optional(),done:z.object({revision:z.string().uuid()}).strict().optional()}).strict();
const additionsSchema=templateInstallPlanSchema.omit({workspace:true,requestId:true,digest:true});
const componentKeysSchema=z.object({roles:z.array(z.string()),rooms:z.array(z.string()),routines:z.array(z.string()),connections:z.array(z.string())}).strict();
const componentStepSchema=z.object({kind:z.literal('components'),item:z.literal('components'),plan:additionsSchema,references:templateReferencesSchema,preview:z.record(z.string(),z.unknown()),started:z.boolean().optional(),
  native:z.object({plan:templateInstallPlanSchema,references:templateReferencesSchema}).strict().optional(),done:z.object({requestId,created:componentKeysSchema}).strict().optional()}).strict();
const roleStepSchema = z.object({ kind: z.literal('role'), item: z.string(), id: z.string().uuid(), revision: z.number().int().positive(),
  before: valuesSchema, patch: patchSchema, released: valuesSchema, started: z.boolean().optional(),
  done: z.object({ revision: z.number().int().positive(), values: valuesSchema }).strict().optional(),
}).strict();
const skillStepSchema = z.object({ kind: z.literal('skill'), item: z.string(), name: skillName, beforeVersion: digest.nullable(), version: digest,
  added:z.literal(true).optional(),sourcePath: z.string().optional(), disabled: z.boolean(), started: z.boolean().optional(), done: pin.optional(),
}).strict();
const roomStepSchema = z.object({ kind: z.literal('room'), item: z.string(), id: z.string().uuid(), revision: z.number().int().positive(),
  before: roomValuesSchema, title: z.string().optional(), members: z.array(memberStepSchema).min(2).max(8).optional(),
  started: z.boolean().optional(), done: z.object({ revision: z.number().int().positive(), values: roomValuesSchema }).strict().optional() }).strict();
const workflowRefSchema=z.object({id:z.string().regex(/^[a-z][a-z0-9-]{0,47}$/),revision:z.number().int().positive(),scope:z.array(memberSchema.extend({workspace:z.string()}).strict()).min(2).max(8).optional(),input:z.record(z.string(),z.unknown()).optional()}).strict();
const workflowStampSchema=z.object({id:workflowRefSchema.shape.id,revision:z.number().int().positive(),roomRevision:z.number().int().positive(),title:z.string(),stepCount:z.number().int().min(1).max(8),contentHash:digest}).strict();
const workflowStepSchema=z.object({kind:z.literal('workflow'),item:z.string(),teamId:z.string().uuid(),roomItem:z.string(),before:workflowStampSchema,started:z.boolean().optional(),done:workflowStampSchema.optional()}).strict();
const routinePatchSchema = z.object({ objective: z.string().optional(), schedule: z.record(z.string(), z.unknown()).optional(), ...routineTargetSchema.shape,workflow:workflowRefSchema.optional() }).strict();
const routineStepSchema = z.object({ kind: z.literal('routine'), item: z.string(), id: z.string(), revision: z.number().int().positive(),
  beforeStatus: z.enum(['scheduled', 'paused']), before: z.record(z.string(), z.unknown()), patch: routinePatchSchema,
  sourceFingerprint: digest.optional(),
  targetAccess: z.object({ name: z.string(), model: z.object({ provider: z.string(), modelId: z.string() }).strict().nullable(), tools: z.array(z.string()), browserProfile: z.string().optional() }).strict().optional(),
  roleItem: z.string().optional(), roomItem: z.string().optional(),workflowItem:z.string().optional(),linkOnly:z.literal(true).optional(), releasedSchedule: z.record(z.string(), z.unknown()).optional(), started: z.boolean().optional(),
  done: z.object({ revision: z.number().int().positive(), values: routineValuesSchema }).strict().optional() }).strict();
const stepSchema = z.discriminatedUnion('kind', [componentStepSchema,connectionStepSchema,roleStepSchema, skillStepSchema, roomStepSchema,workflowStepSchema, routineStepSchema]);
const draftSchema = z.object({ direction: z.enum(['upgrade', 'rollback']), before: snapshotSchema, next: snapshotSchema,
  steps: z.array(stepSchema), kept: z.array(keptSchema), revision: z.number().int().positive() }).strict();
const targetSchema = z.object({ direction: z.enum(['upgrade', 'rollback']), slug: z.string().regex(TEAM_TEMPLATE_SLUG).optional(), digest: digest.optional(),
  force: z.array(z.string().regex(/^(?:(?:agent|preset):[a-z0-9][a-z0-9_-]{0,63}:(?:name|description|instructions|skills|appearance)|room:[a-z0-9][a-z0-9_-]{0,63}:title|team:title|routine:[a-z0-9][a-z0-9_-]{0,63}:(?:objective|schedule)|connection:[a-z][a-z0-9_-]{0,27}:definition)$/)).max(256).default([]),
  dependencies:z.array(z.discriminatedUnion('kind',[z.object({kind:z.literal('skill'),key:skillName}).strict(),z.object({kind:z.literal('playbook'),key,name:skillName}).strict()])).max(32).optional(),
  connections:z.array(z.object({key:connectionKey,headers:templateConnectionDefinitionSchema.shape.headers}).strict()).max(50).optional(),
  additions:additionsSchema.optional(),
  refreshTargets: z.boolean().optional(),migrateWorkflows:z.boolean().optional(), timeZones: z.record(key, z.string().min(1).max(128)).optional() }).strict();
const applySchema = targetSchema.extend({ requestId, revision: z.number().int().positive(), previewDigest: digest }).strict();
const operationSchema = draftSchema.extend({ id: digest, requestId, fingerprint: digest, input: applySchema, status: z.enum(['pending', 'complete', 'cancelled']),
  createdAt: z.number().int(), completedAt: z.number().int().optional(), error: z.string().optional(), after: snapshotSchema.optional(),
}).strict();
const storeSchema = z.object({ version: z.literal(1), workspace: z.string(), installationRequestId: requestId, installationFingerprint: digest,
  revision: z.number().int().positive(), snapshot: snapshotSchema, pending: digest.optional(), operations: z.array(operationSchema).max(32) }).strict();
type Role = z.output<typeof roleSchema>;
type Values = z.output<typeof valuesSchema>;
type Snapshot = z.output<typeof snapshotSchema>;
type Store = z.output<typeof storeSchema>;
type Draft = z.output<typeof draftSchema>;
type Operation = z.output<typeof operationSchema>;
type Target = z.output<typeof targetSchema>;
type VersionRoom = z.output<typeof roomSchema>;
type VersionRoutine = z.output<typeof routineSchema>;
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const clone = <T>(value: T): T => structuredClone(value);
const roleValues = (role: Pick<Assistant, 'name' | 'description' | 'instructions' | 'skills'|'appearance'>): Values => ({ name: role.name, description: role.description, instructions: role.instructions,
  ...(role.skills === undefined ? {} : { skills: clone(role.skills) }),...(role.appearance===undefined?{}:{appearance:clone(role.appearance)}) });
const memberRefs = (members: { id: string; revision: number; workspace?: string }[]) => members.map(({ id, revision, workspace }) => ({ id, revision, ...(workspace ? { workspace } : {}) }));
const workflowStamp=(workflow:TeamWorkflow)=>({id:workflow.id,revision:workflow.revision,roomRevision:workflow.roomRevision,title:workflow.title,stepCount:workflow.steps.length,contentHash:workflowContentHash(workflow)});
const routineValues = (rule: RoutineInput): z.output<typeof routineValuesSchema> => ({ objective: rule.objective, schedule: clone(rule.schedule) as unknown as Record<string, unknown>,
  target: { ...(rule.assistant ? { assistant: clone(rule.assistant) } : {}), ...(rule.room ? { room: clone(rule.room) } : {}) } });
function installedSelection(snapshot:Snapshot){return {agents:Object.values(snapshot.roles).filter(role=>role.kind==='agent').map(role=>role.key),presets:Object.values(snapshot.roles).filter(role=>role.kind==='preset').map(role=>role.key),skills:Object.values(snapshot.skills).filter(skill=>skill.kind==='skill').map(skill=>skill.key),playbooks:Object.values(snapshot.skills).filter(skill=>skill.kind==='playbook').map(skill=>skill.key),rooms:Object.values(snapshot.rooms??{}).flatMap(room=>room.key?[room.key]:[]),routines:Object.values(snapshot.routines??{}).map(rule=>rule.key),connections:Object.values(snapshot.connections??{}).map(connection=>connection.key)};}
function persona(pkg: PackageDefinition, role: Pick<Role, 'kind' | 'key'>) {
  if (role.kind === 'agent') {
    const source = pkg.agents.find(row => row.key === role.key);
    return source && { name: source.name.trim().normalize('NFC'), description: (source.description ?? '').trim(), instructions: source.soul ?? '',appearance:source.appearance,
      references: { skills: source.skills ?? [], playbooks: source.playbooks ?? [] } };
  }
  const preset = pkg.presets?.find(row => row.key === role.key); if (!preset) return;
  const source = presetPersona(preset);
  return { name: source.name.trim().normalize('NFC'), description: source.description.trim(), instructions: source.soul ?? '',appearance:source.appearance, references: { skills: source.skills, playbooks: source.playbooks } };
}
function assigned(references: Role['references'], skills: Snapshot['skills']) {
  return new Set(Object.values(skills).filter(row => row.kind === 'skill' ? references.skills.includes(row.key) : references.playbooks.includes(row.key)).map(row => row.name));
}
function publicOperation(operation: Operation) {
  return { id: operation.id, requestId: operation.requestId, direction: operation.direction, status: operation.status, createdAt: operation.createdAt, completedAt: operation.completedAt,
    source: (operation.after ?? operation.next).source, changed: operation.steps.filter(step => step.done).map(step => ({ item: step.item, kind: step.kind })),
    unknown: operation.steps.filter(step => step.started && !step.done).map(step => step.item), kept: operation.kept, ...(operation.error ? { error: operation.error } : {}) };
}

/** Original r/w merge rule, native mutations and a bounded business journal; no parallel package runtime or automatic upgrade. */
export class TemplateVersions {
  private readonly changes = new SerialQueue();
  constructor(private readonly dataDir: string, private readonly templates: TemplateLibrary, private readonly runtime: LocalRuntime) {}
  private file(workspace: string, installation: string) { return join(this.dataDir, 'template-library', 'versions', hash([workspace, installation]) + '.json'); }
  private async source(workspace: Workspace, source: Snapshot['source']) {
    const value = this.templates.snapshotFolder(await workspace.path(source.path));
    if (value.digest !== source.digest || value.document.package.id !== source.packageId) throw new ShareError('The original saved template release changed.', 409);
    return value.document.package;
  }
  private async currentRole(role: Role, project: string) {
    try {
      const current = await this.runtime.assistants.get(role.id);
      if (current.project !== project) throw new ShareError('The original template assistant project changed.', 409);
      return current;
    } catch (error) { if (!(error instanceof AssistantError) || error.status !== 404) throw error; }
  }
  private async currentRoom(room: VersionRoom, workspace: string) {
    try {
      const meta = await this.runtime.metadata(room.id);
      if (!meta.room || meta.remotePolicy || meta.workspace !== workspace || meta.room.length < 2 || meta.room.length > 8) throw new ShareError('The original installed team or its project changed.', 409);
      return { revision: meta.roomRevision ?? 1, control: meta.control, pins: meta.room, values: { title: meta.objective, members: memberRefs(meta.room) } };
    } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  }
  private async entityBaselines(root: Workspace, receipt: Awaited<ReturnType<typeof readTemplateInstall>>, state: Store) {
    if (state.snapshot.rooms && state.snapshot.routines&&state.snapshot.connections) return;
    const original = this.templates.snapshotFolder(await root.path('.kada/template-imports/' + receipt.fingerprint));
    if (original.digest !== receipt.digest) throw new ShareError('The original installed entity source changed.', 409);
    const pkg = original.document.package;
    if(!state.snapshot.connections){
      state.snapshot.connections={};
      for(const [key,ref] of Object.entries(receipt.connections??{})){
        const released=pkg.connections?.find(row=>row.key===key);if(!released)throw new ShareError('An original installed connection is missing from its source.',409);
        const creationRequest='template-connection-'+hash([root.root,receipt.requestId,key]),live=await this.runtime.mcp.templateState(ref.id),saved=receipt.baseline?.connections?.[key];
        const baseline=saved??(live?.revision===ref.revision&&live.creationRequest===creationRequest?live:undefined);
        state.snapshot.connections['connection:'+key]={key,id:ref.id,revision:baseline?.revision??ref.revision,creationRequest,definition:baseline?.definition,part:pair(connectionReleaseValue(released),baseline?.definition??null),custom:!baseline};
      }
    }
    if (!state.snapshot.rooms) {
      state.snapshot.rooms = {};
      const entries = [...Object.entries(receipt.rooms ?? {}).map(([key, ref]) => ({ item: 'room:' + key, key, ref, baseline: receipt.baseline?.rooms?.[key] })),
        ...(receipt.team ? [{ item: 'team', key: undefined, ref: { id: receipt.team.id, revision: receipt.baseline?.team?.revision ?? 1 }, baseline: receipt.baseline?.team }] : [])];
      for (const entry of entries) {
        const released = entry.key ? pkg.rooms?.find(row => row.key === entry.key)?.name : pkg.team?.name;
        const current = await this.currentRoom({ ...entry.ref, key: entry.key, values: { title: '', members: [] }, titlePart: pair('', ''), customTitle: true }, root.root);
        const known = !!entry.baseline || current?.revision === entry.ref.revision;
        const values = entry.baseline ? { title: entry.baseline.title, members: memberRefs(entry.baseline.members) } : current?.values ?? { title: released ?? '', members: [] };
        state.snapshot.rooms[entry.item] = { ...entry.ref, ...(entry.key ? { key: entry.key } : {}), values, titlePart: pair(released ?? values.title, values.title),
          customTitle: !known || released === undefined || partHash(released.trim()) !== partHash(values.title) };
      }
    }
    if (!state.snapshot.routines) {
      state.snapshot.routines = {}; const current = await this.runtime.routines.list();
      for (const [key, ref] of Object.entries(receipt.routines ?? {})) {
        const released = pkg.routines?.find(row => row.key === key); if (!released) throw new ShareError('An original installed routine is missing from its package.', 409);
        const baseline = receipt.baseline?.routines?.[key], rule = current.find(row => row.id === ref.id);
        if (rule && (!rule.workspace || (await Workspace.open(rule.workspace, { create: false })).root !== root.root)) throw new ShareError('The original routine project changed.', 409);
        const known = !!baseline || rule?.revision === ref.revision;
        const definition = baseline ? routineInputValue(baseline.definition as unknown as RoutineInput) : rule ? routineInputValue(rule) : undefined;
        const values = definition ? routineValues(definition) : { objective: released.prompt.trim(), schedule: clone(released.schedule) as unknown as Record<string, unknown>, target: {} };
        const custom: VersionRoutine['custom'] = []; if (!known || values.objective !== released.prompt.trim()) custom.push('objective'); if (!known) custom.push('schedule');
        state.snapshot.routines['routine:' + key] = { id: ref.id, key, revision: baseline?.revision ?? ref.revision, values, custom,
          parts: { objective: pair(released.prompt.trim(), values.objective), schedule: pair(released.schedule, values.schedule), target: pair({ agent: released.agent, room: released.room ?? null }, values.target) },
          reference: { agent: released.agent, ...(released.room ? { room: released.room } : {}) } };
      }
    }
  }
  private async context(workspace: string, installation: string,parentInstallation?:string) {
    const root = await Workspace.open(workspace, { create: false }), receipt = await readTemplateInstall(this.dataDir, root.root, installation);
    if(receipt.parentInstallation&&receipt.parentInstallation.requestId!==parentInstallation)throw new ShareError('Manage these attached components from their original parent installation: '+receipt.parentInstallation.requestId,409);
    if (receipt.status !== 'complete') throw new ShareError('Finish the original component installation before changing its source version.', 409);
    const file = this.file(root.root, installation), raw = await readJson<unknown>(file).catch(error => { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; });
    let state: Store;
    if (raw !== undefined) {
      const parsed = storeSchema.safeParse(raw);
      if (!parsed.success || parsed.data.workspace !== root.root || parsed.data.installationRequestId !== installation || parsed.data.installationFingerprint !== receipt.fingerprint) throw new ShareError('The original template version journal is invalid or belongs to another installation.', 409);
      state = parsed.data;
    } else {
      const path = '.kada/template-imports/' + receipt.fingerprint, old = this.templates.snapshotFolder(await root.path(path));
      if (old.digest !== receipt.digest) throw new ShareError('The original reviewed installation source changed.', 409);
      const pkg = old.document.package, snapshot: Snapshot = { source: { slug: receipt.slug, digest: receipt.digest, path, packageId: pkg.id, release: pkg.release }, roles: {}, skills: {}, head: null };
      for (const [name, ref] of Object.entries(receipt.skills)) snapshot.skills['skill:' + name] = { kind: 'skill', key: name, ...ref, part: pair(ref.version, ref.version) };
      for (const [key, ref] of Object.entries(receipt.playbooks ?? {})) snapshot.skills['playbook:' + key] = { kind: 'playbook', key, ...ref, part: pair(ref.version, ref.version) };
      for (const kind of ['agent', 'preset'] as const) {
        const refs = kind === 'agent' ? receipt.agents : receipt.presets ?? {};
        for (const [key, ref] of Object.entries(refs)) {
          const released = persona(pkg, { kind, key }); if (!released) throw new ShareError('An original installed persona is missing from its reviewed package.', 409);
          const baseline = receipt.baseline?.[kind === 'agent' ? 'agents' : 'presets'][key];
          const current = baseline ? undefined : await this.runtime.assistants.get(ref.id).catch(error => { if (!(error instanceof AssistantError) || error.status !== 404) throw error; });
          if (current && current.project !== receipt.project) throw new ShareError('The original assistant project changed.', 409);
          const known = !!baseline || current?.revision === ref.revision;
          const values: Values = baseline ? clone(baseline) : current ? roleValues(current) : { name: ref.name, description: released.description, instructions: released.instructions, skills: [] };
          const custom: Field[] = (['name', 'description', 'instructions'] as const).filter(field => !known || partHash(values[field]) !== partHash(released[field]));
          if (!known) custom.push('skills');
          if(baseline?.appearance===undefined||partHash(assistantAppearanceValue(values.appearance))!==partHash(assistantAppearanceValue(released.appearance)))custom.push('appearance');
          const roots = new Map(Object.values(snapshot.skills).map(row => [row.name, row.version]));
          snapshot.roles[kind + ':' + key] = { kind, key, id: ref.id, revision: ref.revision, values,
            parts: { name: pair(released.name, values.name), description: pair(released.description, values.description), instructions: pair(released.instructions, values.instructions), skills: pair(values.skills, values.skills),appearance:pair(assistantAppearanceValue(released.appearance),assistantAppearanceValue(values.appearance)) },
            custom, bindings: known ? Object.fromEntries((values.skills ?? []).filter(pin => roots.get(pin.name) === pin.version).map(pin => [pin.name, pin.version])) : {}, references: released.references };
        }
      }
      state = { version: 1, workspace: root.root, installationRequestId: installation, installationFingerprint: receipt.fingerprint, revision: 1, snapshot, operations: [] };
    }
    await this.entityBaselines(root, receipt, state);
    return { root, receipt, state, file };
  }
  private target(input: unknown) {
    const parsed = targetSchema.safeParse(input);
    if (!parsed.success || parsed.data.direction === 'upgrade' && (!parsed.data.slug || !parsed.data.digest) || parsed.data.direction === 'rollback' && (parsed.data.slug !== undefined || parsed.data.digest !== undefined)) throw new ShareError('Choose upgrade with its exact source digest, or rollback of the current version operation.');
    if (new Set(parsed.data.force).size !== parsed.data.force.length) throw new ShareError('Choose each field conflict once.');
    if(parsed.data.direction==='rollback'&&parsed.data.connections?.length)throw new ShareError('Connection selection belongs to upgrade; rollback previews the original operation changes.');
    if(new Set((parsed.data.connections??[]).map(row=>row.key)).size!==(parsed.data.connections?.length??0))throw new ShareError('Choose each installed connection once.');
    const dependencies=parsed.data.dependencies??[];
    if(parsed.data.direction==='rollback'&&parsed.data.additions)throw new ShareError('New components belong to an explicitly reviewed upgrade, not rollback.');
    if(parsed.data.direction==='rollback'&&dependencies.length)throw new ShareError('New dependencies belong to an explicitly reviewed upgrade, not rollback.');
    if(new Set(dependencies.map(row=>row.kind+':'+row.key)).size!==dependencies.length||new Set(dependencies.map(row=>row.kind==='skill'?row.key:row.name)).size!==dependencies.length)throw new ShareError('Choose each new dependency and native Skill name once.');
    return parsed.data;
  }
  private force(snapshot: Snapshot, target: Target) {
    for (const value of target.force) { const item = value.slice(0, value.lastIndexOf(':'));
      if (!snapshot.roles[item] && !snapshot.rooms?.[item] && !snapshot.routines?.[item]&&!snapshot.connections?.[item]) throw new ShareError('Choose conflict fields from this original installation.'); }
    return new Set(target.force);
  }
  private roleRevision(step: z.output<typeof roleStepSchema>) {
    const after = { ...step.before, ...step.patch };
    after.name = after.name.trim().normalize('NFC'); after.description = after.description.trim();
    if (after.skills) after.skills = [...after.skills].sort((a, b) => a.name.localeCompare(b.name));
    return step.revision + Number(partHash(after) !== partHash(step.before));
  }
  private async refreshedMembers(context: Awaited<ReturnType<TemplateVersions['context']>>, room: NonNullable<Awaited<ReturnType<TemplateVersions['currentRoom']>>>, draft: Draft, target: Target) {
    const roleSteps = draft.steps.filter((step): step is z.output<typeof roleStepSchema> => step.kind === 'role'), catalog = await this.runtime.skillCatalog(context.root.root);
    const members: z.output<typeof memberStepSchema>[] = [];
    for (const member of room.values.members) {
      const entry = Object.entries(draft.next.roles).find(([, role]) => role.id === member.id);
      if (!entry) { members.push(member); continue; }
      const [item, role] = entry, step = roleSteps.find(step => step.id === member.id), live = await this.currentRole(role, context.receipt.project);
      if (!live || live.archived) { members.push(member); draft.kept.push({ item: 'member:' + member.id, reason: 'The current installed assistant is missing or archived.' }); continue; }
      const revision = step ? this.roleRevision(step) : live.revision;
      if (revision === member.revision) { members.push(member); continue; }
      if (!target.refreshTargets && (!step || member.revision !== step.revision)) { members.push(member); draft.kept.push({ item: 'member:' + member.id, reason: 'This member was already pinned to another revision; explicit target refresh is required.' }); continue; }
      const selectedSkills = step ? ({ ...step.before, ...step.patch }).skills : live.skills, oldSkills = room.pins.find(pin => pin.id === member.id)?.skills;
      if (selectedSkills !== undefined && partHash(selectedSkills) !== partHash(oldSkills) && selectedSkills.some(pin => !catalog.some(row => row.name === pin.name && row.enabled)&&!draft.steps.some(step=>step.kind==='skill'&&step.name===pin.name&&step.version===pin.version&&!step.disabled))) {
        members.push(member); draft.kept.push({ item: 'member:' + member.id, reason: 'Changed Skill bindings are disabled or unavailable; existing member access is retained.' }); continue;
      }
      members.push({ ...member, revision, ...(step ? { roleItem: item } : {}) });
    }
    return members;
  }
  private async refreshRoutineTarget(context: Awaited<ReturnType<TemplateVersions['context']>>, rule: Routine, draft: Draft, target: Target) {
    const patch: z.output<typeof routinePatchSchema> = {}; let roleItem: string | undefined, roomItem: string | undefined, valid = true;
    let targetAccess: z.output<typeof routineStepSchema>['targetAccess'];
    if (rule.assistant) {
      const entry = Object.entries(draft.next.roles).find(([, role]) => role.id === rule.assistant!.id);
      if (entry) {
        const [item, role] = entry, live = await this.currentRole(role, context.receipt.project);
        const step = draft.steps.find((step): step is z.output<typeof roleStepSchema> => step.kind === 'role' && step.id === role.id);
        if (!live || live.archived) valid = false;
        else {
          const revision = step ? this.roleRevision(step) : live.revision;
          if (revision !== rule.assistant.revision) {
            if (target.refreshTargets || step && step.revision === rule.assistant.revision) { patch.assistant = { id: rule.assistant.id, revision }; if (step) roleItem = item;
              targetAccess = { name: live.name, model: live.model, tools: [...live.tools], ...(live.browserProfile ? { browserProfile: live.browserProfile } : {}) }; }
            else valid = false;
          }
        }
      } else {
        const live = await this.runtime.assistants.get(rule.assistant.id).catch(error => { if (!(error instanceof AssistantError) || error.status !== 404) throw error; });
        valid = !!live && !live.archived && live.project === context.receipt.project && live.revision === rule.assistant.revision;
      }
    }
    if (rule.room) {
      const entry = Object.entries(draft.next.rooms ?? {}).find(([, room]) => room.id === rule.room!.id);
      const placeholder: VersionRoom = { id: rule.room.id, revision: rule.room.revision, values: { title: '', members: [] }, titlePart: pair('', ''), customTitle: true };
      const live = await this.currentRoom(entry?.[1] ?? placeholder, context.root.root);
      const step = draft.steps.find((step): step is z.output<typeof roomStepSchema> => step.kind === 'room' && step.id === rule.room!.id);
      if (!live || live.control !== 'active' || !live.values.members.some(member => member.id === rule.room!.memberId)) valid = false;
      else {
        const revision = step ? step.revision + 1 : live.revision;
        if (revision !== rule.room.revision) {
          if (entry && (target.refreshTargets || step && step.revision === rule.room.revision)) { patch.room = { ...rule.room, revision }; if (step) roomItem = entry[0]; }
          else valid = false;
        }
      }
    }
    return { patch, roleItem, roomItem, valid, targetAccess };
  }
  private async upgradeEntities(context: Awaited<ReturnType<TemplateVersions['context']>>, pkg: PackageDefinition, draft: Draft, target: Target) {
    const forced = this.force(draft.before, target), currentRules = await this.runtime.routines.list();
    for (const [item, room] of Object.entries(draft.before.rooms ?? {})) {
      const current = await this.currentRoom(room, context.root.root);
      if (!current || current.control !== 'active') { draft.kept.push({ item, reason: 'The installed team is missing or inactive.' }); continue; }
      const released = room.key ? pkg.rooms?.find(row => row.key === room.key)?.name : pkg.team?.name;
      let title: string | undefined;
      if (released !== undefined && (forced.has(item + ':title') || !room.customTitle && takesRelease(room.titlePart, released, current.values.title))) {
        try { title = threadTitle(released); } catch (error) { draft.kept.push({ item: item + ':title', reason: 'The source title exceeds the native team contract: ' + errorText(error) }); }
      } else if (released !== undefined && partHash(released) !== room.titlePart.r) draft.kept.push({ item: item + ':title', reason: 'The original team title override or later edit is retained.' });
      if (released === undefined) draft.kept.push({ item, reason: 'The source team was removed or has no managed title; native members are retained.' });
      const members = await this.refreshedMembers(context, current, draft, target), changeMembers = partHash(memberRefs(members)) !== partHash(current.values.members);
      if (title === current.values.title) title = undefined;
      if (title !== undefined || changeMembers) {
        if (!target.migrateWorkflows&&(currentRules.some(rule => rule.room?.id === room.id && rule.workflow) || (await this.runtime.roomWorkflows(room.id)).length)) { draft.kept.push({ item, reason: 'A saved workflow pins this team revision; explicitly include workflow-reference migration.' }); continue; }
        draft.steps.push({ kind: 'room', item, id: room.id, revision: current.revision, before: current.values, ...(title === undefined ? {} : { title }), ...(changeMembers ? { members } : {}) });
        if (title !== undefined) { draft.next.rooms![item]!.titlePart = pair(released, title); draft.next.rooms![item]!.customTitle = false; }
      }
    }
    for (const [item, routine] of Object.entries(draft.before.routines ?? {})) {
      const rule = currentRules.find(rule => rule.id === routine.id), released = pkg.routines?.find(row => row.key === routine.key);
      if (!rule || !['paused', 'scheduled'].includes(rule.status)) { draft.kept.push({ item, reason: 'The original routine is missing, completed or cancelled.' }); continue; }
      if (!rule.workspace || (await Workspace.open(rule.workspace, { create: false })).root !== context.root.root) throw new ShareError('The original routine project changed.', 409);
      const patch: z.output<typeof routinePatchSchema> = {}, values = routineValues(rule), next = draft.next.routines![item]!;
      if (released) {
        if (forced.has(item + ':objective') || !routine.custom.includes('objective') && takesRelease(routine.parts.objective, released.prompt.trim(), values.objective)) {
          if (rule.action !== 'room' || released.prompt.trim().length <= 8000) { patch.objective = released.prompt.trim(); next.parts.objective = pair(released.prompt.trim(), patch.objective); next.custom = next.custom.filter(field => field !== 'objective'); }
          else draft.kept.push({ item: item + ':objective', reason: 'The source prompt exceeds the native team routine message limit.' });
        } else if (partHash(released.prompt.trim()) !== routine.parts.objective.r) draft.kept.push({ item: item + ':objective', reason: 'The local routine objective is retained.' });
        if (forced.has(item + ':schedule') || !routine.custom.includes('schedule') && takesRelease(routine.parts.schedule, released.schedule, values.schedule)) {
          try {
            const zone = target.timeZones?.[routine.key] ?? ('timeZone' in rule.schedule ? rule.schedule.timeZone : undefined);
            const schedule = this.runtime.routines.previewSchedule(nativeRoutineSchedule(released.schedule, zone), rule.status as 'scheduled' | 'paused');
            patch.schedule = clone(schedule) as unknown as Record<string, unknown>; next.parts.schedule = pair(released.schedule, schedule); next.custom = next.custom.filter(field => field !== 'schedule');
          } catch (error) { draft.kept.push({ item: item + ':schedule', reason: 'The source schedule needs native timing or an explicit time zone: ' + errorText(error) }); }
        } else if (partHash(released.schedule) !== routine.parts.schedule.r) draft.kept.push({ item: item + ':schedule', reason: 'The local routine schedule is retained.' });
        if (released.agent !== routine.reference.agent || released.room !== routine.reference.room) draft.kept.push({ item: item + ':target', reason: 'Source assignee or team changes do not replace the current native target.' });
      } else draft.kept.push({ item, reason: 'The source routine was removed; the native rule is retained.' });
      const refreshed = await this.refreshRoutineTarget(context, rule, draft, target);
      if (!target.migrateWorkflows&&rule.workflow && (refreshed.patch.room || refreshed.patch.assistant)) { draft.kept.push({ item: item + ':target', reason: 'The saved workflow needs its original revision migration before target refresh.' }); draft.next.routines![item] = clone(routine); continue; }
      if (!refreshed.valid) { draft.kept.push({ item: item + ':target', reason: 'The target revision was already stale or unavailable; explicitly review target refresh.' }); draft.next.routines![item] = clone(routine); continue; }
      Object.assign(patch, refreshed.patch);
      const watch = Object.keys(patch).length ? await this.runtime.routines.watchSource(rule.id) : null;
      if (Object.keys(patch).length) draft.steps.push({ kind: 'routine', item, id: rule.id, revision: rule.revision, beforeStatus: rule.status as 'scheduled' | 'paused', ...(watch ? { sourceFingerprint: watch.fingerprint } : {}),
        before: { ...routineInputValue(rule) }, patch, ...(refreshed.roleItem ? { roleItem: refreshed.roleItem } : {}), ...(refreshed.roomItem ? { roomItem: refreshed.roomItem } : {}),
        ...(refreshed.targetAccess ? { targetAccess: refreshed.targetAccess } : {}),
        ...(released && patch.schedule ? { releasedSchedule: clone(released.schedule) as unknown as Record<string, unknown> } : {}) });
    }
  }
  private async upgradeConnections(context:Awaited<ReturnType<TemplateVersions['context']>>,pkg:PackageDefinition,draft:Draft,target:Target){
    const forced=this.force(draft.before,target);
    for(const selected of target.connections??[]){
      const item='connection:'+selected.key,stamp=draft.before.connections?.[item],released=pkg.connections?.find(row=>row.key===selected.key);
      if(!stamp)throw new ShareError('Choose connections actually installed by this original template request.');
      if(!released){draft.kept.push({item,reason:'The connection was removed from the source; its local configuration is retained.'});continue;}
      const current=await this.runtime.mcp.templateState(stamp.id);
      if(!current||current.creationRequest!==stamp.creationRequest){draft.kept.push({item,reason:'The original connection was removed, replaced or moved to another native configuration; its current owner is retained.'});continue;}
      if(current.enabled){draft.kept.push({item,reason:'The original connection is enabled. Disable it in the original MCP manager and preview this operation again.'});continue;}
      if(!forced.has(item+':definition')&&(stamp.custom||partHash(current.definition)!==stamp.part.w)){draft.kept.push({item:item+':definition',reason:'The original local connection definition changed or has no trusted baseline; explicitly review adoption of the source configuration.'});continue;}
      let definition:z.output<typeof templateConnectionDefinitionSchema>;
      try{definition=templateConnectionDefinition(nativeTemplateConnection(released,stamp.id,selected.headers??current.definition.headers??{}));}
      catch(error){throw new ShareError('Map the reviewed connection headers to environment variable names for '+selected.key+': '+errorText(error));}
      if(partHash(definition)!==partHash(current.definition))draft.steps.unshift({kind:'connection',item,id:stamp.id,before:current,definition});
      draft.next.connections![item]={...stamp,revision:current.revision,definition,part:pair(connectionReleaseValue(released),definition),custom:false};
    }
  }
  private componentSelection(pkg:PackageDefinition,plan:z.output<typeof additionsSchema>){
    return resolveTemplateSelection(pkg,{agents:[...new Set([...plan.agents.map(row=>row.key),...(plan.team?.members??[])])],skills:[...new Set([...plan.skills.map(row=>row.name),...plan.agents.flatMap(row=>row.skills),...(plan.presets??[]).flatMap(row=>row.skills??[])])],
      playbooks:[...new Set([...(plan.playbooks??[]).map(row=>row.key),...plan.agents.flatMap(row=>row.playbooks??[]),...(plan.presets??[]).flatMap(row=>row.playbooks??[])])],rooms:(plan.rooms??[]).map(row=>row.key),routines:(plan.routines??[]).map(row=>row.key),connections:(plan.connections??[]).map(row=>row.key),presets:(plan.presets??[]).map(row=>row.key)});
  }
  additionOptions(workspace:string,installation:string,input:unknown){
    const parsed=z.object({slug:z.string().regex(TEAM_TEMPLATE_SLUG),digest,selection:templateSelectionSchema,team:z.object({members:z.array(key).min(2).max(8)}).strict().optional()}).strict().safeParse(input);
    if(!parsed.success)throw new ShareError('Choose the exact source and component selection for this original installation.');
    return this.changes.run(async()=>{
      const context=await this.context(workspace,installation),source=await this.templates.read(parsed.data.slug),snapshot=context.state.snapshot;
      if(context.state.pending)throw new ShareError('Finish or stop the original pending version operation first.',409);
      if(source.digest!==parsed.data.digest||source.id!==snapshot.source.packageId)throw new ShareError('The original component source changed or belongs to another package.',409);
      const team=parsed.data.team;
      if(team&&(!source.document.package.team||snapshot.rooms?.team||new Set(team.members).size!==team.members.length))throw new ShareError('Choose distinct source members for a not-yet-installed template team.');
      const resolved=resolveTemplateSelection(source.document.package,{...parsed.data.selection,agents:[...new Set([...parsed.data.selection.agents,...(team?.members??[])])]}),existing=installedSelection(snapshot);
      const create=Object.fromEntries((Object.keys(resolved) as (keyof typeof resolved)[]).map(kind=>[kind,resolved[kind].filter(key=>!existing[kind].includes(key))]));
      const reused=Object.fromEntries((Object.keys(resolved) as (keyof typeof resolved)[]).map(kind=>[kind,resolved[kind].filter(key=>existing[kind].includes(key))]));
      return {source:{slug:source.slug,digest:source.digest,document:source.document},selection:create,reused,...(team?{team:{title:source.document.package.team!.name,members:team.members}}:{})};
    });
  }
  private async planComponents(context:Awaited<ReturnType<TemplateVersions['context']>>,pkg:PackageDefinition,draft:Draft,target:Target){
    if(!target.additions)return;
    const plan=clone(target.additions),selected=this.componentSelection(pkg,plan),references:TemplateReferences={agents:{},skills:{},playbooks:{},rooms:{},connections:{}},access:Record<string,unknown>[]=[];
    for(const row of plan.agents)if(draft.before.roles['agent:'+row.key])throw new ShareError('This source assistant is already installed; keep its original identity.',409);
    for(const row of plan.presets??[])if(draft.before.roles['preset:'+row.key])throw new ShareError('This source Preset is already installed; keep its original identity.',409);
    for(const row of plan.rooms??[])if(draft.before.rooms?.['room:'+row.key])throw new ShareError('This source team is already installed; keep its original members and history.',409);
    for(const row of plan.routines??[])if(draft.before.routines?.['routine:'+row.key])throw new ShareError('This source task is already installed; keep its original rule and history.',409);
    for(const row of plan.connections??[])if(draft.before.connections?.['connection:'+row.key])throw new ShareError('This source connection is already installed; use its explicit version mapping.',409);
    if(plan.team&&draft.before.rooms?.team)throw new ShareError('The original template team already exists.',409);
    if(!plan.agents.length&&!(plan.presets??[]).length&&!(plan.rooms??[]).length&&!(plan.routines??[]).length&&!(plan.connections??[]).length&&!plan.team)throw new ShareError('Select at least one new assistant, team, task or connection.');
    for(const key of selected.agents){
      if(plan.agents.some(row=>row.key===key))continue;const item='agent:'+key,stamp=draft.next.roles[item];
      if(!stamp)throw new ShareError('Configure the required new source assistant before continuing: '+key);
      const live=await this.currentRole(stamp,context.receipt.project),step=draft.steps.find((row):row is z.output<typeof roleStepSchema>=>row.kind==='role'&&row.item===item);
      if(!live||live.archived||!step&&live.revision!==stamp.revision&&!target.refreshTargets)throw new ShareError('Review refresh of the original referenced assistant: '+key,409);
      references.agents[key]={id:stamp.id,revision:step?this.roleRevision(step):live.revision,priorRevision:live.revision,...(step?{item}:{})};
      access.push({key,id:live.id,revision:references.agents[key]!.revision,name:live.name,tools:live.tools,model:live.model,browserProfile:live.browserProfile});
    }
    for(const key of selected.skills){const skill=draft.next.skills['skill:'+key];if(!skill)throw new ShareError('Select the new source Skill dependency: '+key);const step=draft.steps.find((row):row is z.output<typeof skillStepSchema>=>row.kind==='skill'&&row.item==='skill:'+key);references.skills[key]={name:skill.name,version:skill.version,...(step?.sourcePath?{sourcePath:step.sourcePath,...(step.beforeVersion?{expectedVersion:step.beforeVersion}:{})}:{})};}
    for(const key of selected.playbooks){const skill=draft.next.skills['playbook:'+key];if(!skill)throw new ShareError('Select the new source playbook dependency: '+key);const step=draft.steps.find((row):row is z.output<typeof skillStepSchema>=>row.kind==='skill'&&row.item==='playbook:'+key);references.playbooks[key]={name:skill.name,version:skill.version,...(step?.sourcePath?{sourcePath:step.sourcePath,...(step.beforeVersion?{expectedVersion:step.beforeVersion}:{})}:{})};}
    for(const key of selected.rooms){
      if((plan.rooms??[]).some(row=>row.key===key))continue;const item='room:'+key,stamp=draft.next.rooms?.[item];if(!stamp)throw new ShareError('Configure the required new source team: '+key);
      const live=await this.currentRoom(stamp,context.root.root),step=draft.steps.find((row):row is z.output<typeof roomStepSchema>=>row.kind==='room'&&row.item===item);
      if(!live||live.control!=='active'||live.pins.some(member=>member.workspace!==undefined&&member.workspace!==context.root.root)||!step&&live.revision!==stamp.revision&&!target.refreshTargets)throw new ShareError('Review refresh of the original referenced local team: '+key,409);
      references.rooms[key]={id:stamp.id,revision:step?step.revision+1:live.revision,priorRevision:live.revision,...(step?{item}:{})};
    }
    for(const key of selected.connections){
      if((plan.connections??[]).some(row=>row.key===key))continue;const item='connection:'+key,stamp=draft.next.connections?.[item];if(!stamp)throw new ShareError('Configure the required new connection slot: '+key);
      const live=await this.runtime.mcp.templateState(stamp.id);if(!live||live.creationRequest!==stamp.creationRequest)throw new ShareError('The original referenced connection changed ownership: '+key,409);
      references.connections[key]={id:stamp.id,revision:live.revision,priorRevision:live.revision,creationRequest:stamp.creationRequest,...(draft.steps.some(row=>row.kind==='connection'&&row.item===item)?{item}:{})};
    }
    plan.skills=[];plan.playbooks=[];
    const preview=await this.templates.previewInstall(draft.next.source.slug,{...plan,workspace:context.root.root,digest:draft.next.source.digest,requestId:'template-component-preview-'+hash([context.receipt.fingerprint,draft.next.source.digest,plan,references])},this.runtime,{references});
    for(const profile of preview.profiles){const name=String(profile.name).trim().normalize('NFC').toLowerCase();if(draft.steps.some(step=>step.kind==='role'&&step.patch.name!==undefined&&step.patch.name.trim().normalize('NFC').toLowerCase()===name))throw new ShareError('A new assistant conflicts with another name adopted by this same version operation.',409);}
    draft.steps.push({kind:'components',item:'components',plan,references,preview:{...preview,reusedAgents:access}});
  }
  private async workflowReferences(context:Awaited<ReturnType<TemplateVersions['context']>>,draft:Draft,target:Target){
    if(!target.migrateWorkflows)return;
    const rules=await this.runtime.routines.list(),rooms=draft.steps.filter((step):step is z.output<typeof roomStepSchema>=>step.kind==='room');
    for(const room of rooms){
      const members=memberRefs(room.members??room.before.members),flows=new Map<string,z.output<typeof workflowStepSchema>>();
      for(const listed of await this.runtime.roomWorkflows(room.id)){
        const workflow=await this.runtime.browserRoomWorkflow(context.root.root,room.id,listed.id);
        if(workflow.roomRevision!==room.revision&&!target.refreshTargets){draft.kept.push({item:'workflow:'+room.id+':'+workflow.id,reason:'This local workflow was already pinned to another team revision; explicit target refresh is required.'});continue;}
        if(workflow.steps.some(step=>isWorkflowMember(step)&&!members.some(member=>member.id===step.memberId))){draft.kept.push({item:'workflow:'+room.id+':'+workflow.id,reason:'The local workflow references an unavailable member; its definition is retained.'});continue;}
        const step:z.output<typeof workflowStepSchema>={kind:'workflow',item:'workflow:'+room.id+':'+workflow.id,teamId:room.id,roomItem:room.item,before:workflowStamp(workflow)};
        draft.steps.push(step);flows.set(workflow.id,step);
      }
      for(const rule of rules.filter(rule=>rule.room?.id===room.id&&rule.workflow&&['paused','scheduled'].includes(rule.status))){
        const existing=draft.steps.find((step):step is z.output<typeof routineStepSchema>=>step.kind==='routine'&&step.id===rule.id),flow=flows.get(rule.workflow!.id);
        const current=!!flow&&(target.refreshTargets||rule.room!.revision===room.revision&&rule.workflow!.revision===flow.before.revision);
        if(!current){
          if(existing?.roomItem===room.item){delete existing.patch.room;delete existing.roomItem;delete existing.patch.workflow;delete existing.workflowItem;if(!Object.keys(existing.patch).length)draft.steps.splice(draft.steps.indexOf(existing),1);}
          draft.kept.push({item:'workflow-routine:'+rule.id,reason:'The workflow target was already stale or unavailable; its native rule is retained until explicit refresh.'});continue;
        }
        if(!rule.workspace||(await Workspace.open(rule.workspace,{create:false})).root!==context.root.root)throw new ShareError('The original workflow rule project changed.',409);
        const workflow=clone(rule.workflow!),foreign=members.some(member=>(member.workspace??context.root.root)!==context.root.root);
        workflow.revision=flow!.before.revision+1;
        if(workflow.scope||foreign)workflow.scope=members.map(member=>({...member,workspace:member.workspace??context.root.root}));
        const patch={room:{...rule.room!,revision:room.revision+1},workflow};
        if(existing){Object.assign(existing.patch,patch);existing.roomItem=room.item;existing.workflowItem=flow!.item;}
        else{const source=await this.runtime.routines.watchSource(rule.id);draft.steps.push({kind:'routine',item:'workflow-routine:'+rule.id,id:rule.id,revision:rule.revision,beforeStatus:rule.status as 'paused'|'scheduled',before:{...routineInputValue(rule)},patch,roomItem:room.item,workflowItem:flow!.item,linkOnly:true,...(source?{sourceFingerprint:source.fingerprint}:{})});}
        if(rule.event?.source==='webhook')draft.kept.push({item:'source:'+rule.id,reason:'Signed callbacks and broker subscriptions keep their original rule-revision fence; review the new revision in the original source manager.'});
      }
    }
    const order={connection:-1,skill:0,role:1,room:2,workflow:3,routine:4,components:5};draft.steps.sort((left,right)=>order[left.kind]-order[right.kind]);
  }
  private async upgrade(context: Awaited<ReturnType<TemplateVersions['context']>>, target: Target): Promise<Draft> {
    const { root, state } = context, before = clone(state.snapshot), next = clone(before), kept: Draft['kept'] = [], steps: Draft['steps'] = [], forced = this.force(before, target);
    const source = await this.templates.read(target.slug!);
    if (source.digest !== target.digest || source.id !== before.source.packageId) throw new ShareError('Choose the exact reviewed release of the same original package.', 409);
    const path = '.kada/template-releases/' + context.receipt.fingerprint + '/' + source.digest + '/source';
    await this.templates.export(target.slug!, { workspace: root.root, path, digest: source.digest });
    next.source = { slug: target.slug!, digest: source.digest, path, packageId: source.id, release: source.release };
    const pkg = await this.source(root, next.source);
    const catalog = await this.runtime.skillCatalog(root.root);
    for (const [item, skill] of Object.entries(before.skills)) {
      const head = await this.runtime.managedSkillHead(skill.name);
      if (catalog.some(row => row.name === skill.name && row.source !== 'managed')) { kept.push({ item, reason: 'A local authored or discovered Skill owns this name.' }); continue; }
      if (!head || partHash(head.version) !== skill.part.w) { kept.push({ item, reason: 'The managed Skill was removed or its current version was changed locally.' }); continue; }
      const entry = skill.kind === 'skill' ? pkg.skills?.entries.find(row => row.name === skill.key) : pkg.playbooks?.find(row => row.key === skill.key);
      if (!entry) { kept.push({ item, reason: 'The source component was removed; the native Skill is retained.' }); continue; }
      const sourcePath = skill.kind === 'skill' ? join(path, 'skills', skill.key) : await stagePlaybook(root,
        '.kada/template-releases/' + context.receipt.fingerprint + '/' + source.digest + '/playbooks/' + skill.name,
        playbookSkillFiles(entry as NonNullable<PackageDefinition['playbooks']>[number], skill.name));
      const pin = await this.runtime.previewSkillImport(root.root, sourcePath, head.version);
      if (pin.name !== skill.name) throw new ShareError('The original native Skill name changed.', 409);
      if (!takesRelease(skill.part, pin.version, head.version)) continue;
      steps.push({ kind: 'skill', item, name: skill.name, beforeVersion: head.version, version: pin.version, sourcePath, disabled: head.disabled });
      next.skills[item] = { ...skill, version: pin.version, part: pair(pin.version, pin.version) };
    }
    // OpenMaus InstallUpdate.skills adds newly released dependencies without restoring a Skill the person removed.
    const dependencies=[...(target.dependencies??[])];
    for(const selected of [...(target.additions?.skills??[]).map(row=>({kind:'skill' as const,key:row.name})),...(target.additions?.playbooks??[]).map(row=>({kind:'playbook' as const,key:row.key,name:row.name}))]){
      const existing=dependencies.find(row=>row.kind===selected.kind&&row.key===selected.key);
      if(existing&&selected.kind==='playbook'&&existing.kind==='playbook'&&existing.name!==selected.name)throw new ShareError('Choose one native name for the same new playbook dependency.');
      if(!existing)dependencies.push(selected);
    }
    if(target.additions?.skills.some(row=>row.expectedVersion)||(target.additions?.playbooks??[]).some(row=>row.expectedVersion))throw new ShareError('New component dependencies cannot replace another local Skill owner.');
    if(dependencies.length>32)throw new ShareError('The new dependencies exceed one original native import plan.');
    for(const selected of dependencies){
      const item=selected.kind+':'+selected.key,name=selected.kind==='skill'?selected.key:selected.name;
      if(before.skills[item]||Object.values(next.skills).some(skill=>skill.name===name))throw new ShareError('This dependency or native Skill name is already managed by this installation.',409);
      if(catalog.some(row=>row.name===name)||await this.runtime.managedSkillHead(name))throw new ShareError('The new dependency name already belongs to a local Skill; its content and enabled state were preserved.',409);
      const entry=selected.kind==='skill'?pkg.skills?.entries.find(row=>row.name===selected.key):pkg.playbooks?.find(row=>row.key===selected.key);
      if(!entry)throw new ShareError('Choose new dependencies actually present in the reviewed release.');
      const sourcePath=selected.kind==='skill'?join(path,'skills',selected.key):await stagePlaybook(root,'.kada/template-releases/'+context.receipt.fingerprint+'/'+next.source.digest+'/playbooks/'+name,playbookSkillFiles(entry as NonNullable<PackageDefinition['playbooks']>[number],name));
      const imported=await this.runtime.previewSkillImport(root.root,sourcePath);
      if(imported.name!==name)throw new ShareError('The new dependency does not match its reviewed native Skill name.',409);
      steps.push({kind:'skill',item,name,beforeVersion:null,version:imported.version,added:true,sourcePath,disabled:false});
      next.skills[item]={kind:selected.kind,key:selected.key,name,version:imported.version,part:pair(imported.version,imported.version)};
    }
    const roots = new Map(Object.values(next.skills).map(row => [row.name, row]));
    for (const [item, role] of Object.entries(before.roles)) {
      const current = await this.currentRole(role, context.receipt.project), released = persona(pkg, role);
      if (!current || current.archived || !released) { kept.push({ item, reason: !released ? 'The source persona was removed; its native assistant is retained.' : 'The native assistant is missing or archived.' }); continue; }
      const values = roleValues(current), patch: z.output<typeof patchSchema> = {}, nextRole = next.roles[item]!;
      for (const field of ['name', 'description', 'instructions'] as const) {
        if (!forced.has(item + ':' + field) && partHash(released[field]) === role.parts[field].r) continue;
        if (!forced.has(item + ':' + field) && (role.custom.includes(field) || !takesRelease(role.parts[field], released[field], values[field]))) { kept.push({ item: item + ':' + field, reason: 'The original override or later local edit is retained.' }); continue; }
        if (!textRules[field].safeParse(released[field]).success || released[field].includes('\0') || field === 'instructions' && !released[field].trim()) { kept.push({ item: item + ':' + field, reason: 'The source value exceeds the native field contract; it was not truncated.' }); continue; }
        patch[field] = released[field]; nextRole.parts[field] = pair(released[field], released[field]); nextRole.custom = nextRole.custom.filter(value => value !== field);
      }
      const appearanceForced=forced.has(item+':appearance'),lookStamp=role.parts.appearance,releaseAppearance=assistantAppearanceValue(released.appearance),currentAppearance=assistantAppearanceValue(values.appearance);
      if(appearanceForced||!lookStamp&&partHash(releaseAppearance)!==partHash(currentAppearance)||lookStamp&&partHash(releaseAppearance)!==lookStamp.r){
        if(appearanceForced||!role.custom.includes('appearance')&&takesRelease(lookStamp,releaseAppearance,currentAppearance)){
          patch.appearance=clone(released.appearance);nextRole.parts.appearance=pair(releaseAppearance,releaseAppearance);nextRole.custom=nextRole.custom.filter(field=>field!=='appearance');
        }else kept.push({item:item+':appearance',reason:'The source appearance was not explicitly installed, or the current appearance was customized locally; keep it unless explicitly adopting this field.'});
      }
      const oldAssigned = assigned(role.references, before.skills), desired = assigned(released.references, next.skills), pinForce = forced.has(item + ':skills');
      const bindings = clone(role.bindings);
      const nextPins = (values.skills ?? []).flatMap(pin => {
        const owned = role.bindings[pin.name], managed = roots.get(pin.name);
        if (!owned || role.custom.includes('skills') && !pinForce || pin.version !== owned && !pinForce) return [pin];
        if (oldAssigned.has(pin.name) && !desired.has(pin.name)) { delete bindings[pin.name]; return []; }
        if (!managed) return [pin];
        bindings[pin.name] = managed.version; return [{ name: pin.name, version: managed.version }];
      });
      for (const name of desired) if (!oldAssigned.has(name) && !(values.skills ?? []).some(pin => pin.name === name)) {
        if(role.custom.includes('skills')&&!pinForce){kept.push({item:item+':skills',reason:'The original explicit Skill selection is retained; review this field to adopt new bindings.'});continue;}
        const managed = roots.get(name)!; nextPins.push({ name, version: managed.version }); bindings[name] = managed.version;
      }
      if (partHash(nextPins) !== partHash(values.skills ?? [])) {
        if (nextPins.length > 16) kept.push({ item: item + ':skills', reason: 'The new bindings exceed the native Skill limit; current bindings are retained.' });
        else { patch.skills = nextPins; nextRole.bindings = bindings; nextRole.parts.skills = pair(nextPins, nextPins); if (pinForce) nextRole.custom = nextRole.custom.filter(field => field !== 'skills'); }
      }
      const referenced = [...released.references.skills.map(key => 'skill:' + key), ...released.references.playbooks.map(key => 'playbook:' + key)];
      for (const dependency of referenced) if (!next.skills[dependency]) kept.push({ item: item + ':' + dependency, reason: 'This new source dependency was not part of the original selected installation.' });
      nextRole.references = released.references;
      if((role.kind==='agent'?pkg.agents.find(row=>row.key===role.key)?.seed:pkg.presets?.find(row=>row.key===role.key)?.seed))kept.push({item:item+':seed',reason:'Starter notes are imported only by an explicit new-assistant selection; source upgrades do not write or replace private memory.'});
      if (Object.keys(patch).length) steps.push({ kind: 'role', item, id: role.id, revision: current.revision, before: values, patch, released: { ...values, ...patch } });
    }
    const draft: Draft = { direction: 'upgrade', before, next, steps, kept, revision: state.revision };
    await this.upgradeConnections(context,pkg,draft,target);
    await this.upgradeEntities(context, pkg, draft, target);
    await this.workflowReferences(context,draft,target);
    await this.planComponents(context,pkg,draft,target);
    return draftSchema.parse(draft);
  }
  private async rollbackEntities(context: Awaited<ReturnType<TemplateVersions['context']>>, previous: Operation, draft: Draft, target: Target) {
    const forced = this.force(draft.before, target), rules = await this.runtime.routines.list();
    for (const [item, room] of Object.entries(draft.before.rooms ?? {})) {
      const current = await this.currentRoom(room, context.root.root);
      if (!current || current.control !== 'active') { draft.kept.push({ item, reason: 'The current team is missing or inactive.' }); continue; }
      const old = previous.steps.find((step): step is z.output<typeof roomStepSchema> => step.kind === 'room' && step.item === item && !!step.done);
      let title: string | undefined;
      if (old?.title !== undefined && old.done) {
        if (forced.has(item + ':title') || partHash(current.values.title) === partHash(old.done.values.title)) {
          title = threadTitle(old.before.title); const baseline = previous.before.rooms?.[item];
          if (!baseline) throw new ShareError('The original team rollback snapshot is missing.', 409);
          draft.next.rooms![item]!.titlePart = clone(baseline.titlePart); draft.next.rooms![item]!.customTitle = baseline.customTitle;
        } else draft.kept.push({ item: item + ':title', reason: 'The team title changed after this version operation and is retained.' });
      }
      const members = await this.refreshedMembers(context, current, draft, target), changeMembers = partHash(memberRefs(members)) !== partHash(current.values.members);
      if (title === current.values.title) title = undefined;
      if (title !== undefined || changeMembers) {
        if (!target.migrateWorkflows&&(rules.some(rule => rule.room?.id === room.id && rule.workflow) || (await this.runtime.roomWorkflows(room.id)).length)) { draft.kept.push({ item, reason: 'The saved workflow needs an explicitly included team revision migration.' });
          draft.next.rooms![item] = clone(room); continue; }
        draft.steps.push({ kind: 'room', item, id: room.id, revision: current.revision, before: current.values, ...(title === undefined ? {} : { title }), ...(changeMembers ? { members } : {}) });
      }
    }
    for (const [item, routine] of Object.entries(draft.before.routines ?? {})) {
      const current = rules.find(rule => rule.id === routine.id);
      if (!current || !['paused', 'scheduled'].includes(current.status)) { draft.kept.push({ item, reason: 'The current rule is missing, completed or cancelled.' }); continue; }
      if (!current.workspace || (await Workspace.open(current.workspace, { create: false })).root !== context.root.root) throw new ShareError('The original routine project changed.', 409);
      const values = routineValues(current), patch: z.output<typeof routinePatchSchema> = {}, next = draft.next.routines![item]!;
      const old = previous.steps.find((step): step is z.output<typeof routineStepSchema> => step.kind === 'routine' && step.item === item && !!step.done);
      if (old?.done) {
        const original = routineInputValue(old.before as unknown as RoutineInput), baseline = previous.before.routines?.[item];
        if (!baseline) throw new ShareError('The original routine rollback snapshot is missing.', 409);
        for (const field of ['objective', 'schedule'] as const) if (Object.hasOwn(old.patch, field)) {
          if (!forced.has(item + ':' + field) && partHash(values[field]) !== partHash(old.done.values[field])) { draft.kept.push({ item: item + ':' + field, reason: 'The routine field changed after this version operation and is retained.' }); continue; }
          if (field === 'objective') patch.objective = original.objective;
          else { try { patch.schedule = clone(this.runtime.routines.previewSchedule(original.schedule, current.status as 'paused' | 'scheduled')) as unknown as Record<string, unknown>; }
            catch (error) { draft.kept.push({ item: item + ':schedule', reason: 'The original schedule is no longer admissible: ' + errorText(error) }); continue; } }
          next.parts[field] = clone(baseline.parts[field]); next.custom = next.custom.filter(value => value !== field); if (baseline.custom.includes(field)) next.custom.push(field);
        }
      }
      const refreshed = await this.refreshRoutineTarget(context, current, draft, target);
      if (!refreshed.valid || !target.migrateWorkflows&&current.workflow && (refreshed.patch.room || refreshed.patch.assistant)) { draft.kept.push({ item: item + ':target', reason: 'The original target or saved workflow needs explicit revision review.' }); draft.next.routines![item] = clone(routine); continue; }
      Object.assign(patch, refreshed.patch);
      const watch = Object.keys(patch).length ? await this.runtime.routines.watchSource(current.id) : null;
      if (Object.keys(patch).length) draft.steps.push({ kind: 'routine', item, id: current.id, revision: current.revision, beforeStatus: current.status as 'paused' | 'scheduled', ...(watch ? { sourceFingerprint: watch.fingerprint } : {}),
        before: { ...routineInputValue(current) }, patch, ...(refreshed.roleItem ? { roleItem: refreshed.roleItem } : {}), ...(refreshed.roomItem ? { roomItem: refreshed.roomItem } : {}), ...(refreshed.targetAccess ? { targetAccess: refreshed.targetAccess } : {}) });
    }
  }
  private async rollback(context: Awaited<ReturnType<TemplateVersions['context']>>, target: Target): Promise<Draft> {
    const { state } = context, before = clone(state.snapshot), next = clone(before), steps: Draft['steps'] = [], kept: Draft['kept'] = [], forced = this.force(before, target);
    const previous = state.operations.find(row => row.id === before.head);
    if (!previous || previous.status === 'pending') throw new ShareError('There is no completed or cancelled current version operation to roll back.', 409);
    next.source = clone(previous.before.source);
    for (const [item, role] of Object.entries(next.roles)) if (previous.before.roles[item]) role.references = clone(previous.before.roles[item]!.references);
    for (const step of previous.steps) {
      if (!step.done) { if (step.started) kept.push({ item: step.item, reason: 'The previous action has an unknown outcome; its current native state is retained.' }); continue; }
      if(step.kind==='components'){kept.push({item:step.item,reason:'Newly created components and their native histories are retained; rollback only restores managed fields and references.'});continue;}
      if(step.kind==='connection'){
        const stamp=before.connections?.[step.item],original=previous.before.connections?.[step.item];
        if(!stamp||!original)throw new ShareError('The original connection rollback snapshot is missing.',409);
        const current=await this.runtime.mcp.templateState(stamp.id);
        if(!current||current.creationRequest!==stamp.creationRequest){kept.push({item:step.item,reason:'The original connection identity changed; its current configuration is retained.'});continue;}
        if(current.enabled){kept.push({item:step.item,reason:'The original connection is enabled. Disable it in the original MCP manager before reviewing rollback.'});continue;}
        if(!forced.has(step.item+':definition')&&partHash(current.definition)!==partHash(step.definition)){kept.push({item:step.item+':definition',reason:'The local connection changed after this version operation; its current definition is retained.'});continue;}
        const definition=clone(step.before.definition);
        if(partHash(definition)!==partHash(current.definition))steps.push({kind:'connection',item:step.item,id:stamp.id,before:current,definition});
        next.connections![step.item]={...clone(original),revision:current.revision,definition,part:{...original.part,w:partHash(definition)}};continue;
      }
      if (step.kind === 'skill') {
        const head = await this.runtime.managedSkillHead(step.name), original = previous.before.skills[step.item];
        if(!original&&step.added){kept.push({item:step.item,reason:'The dependency was first added by this version operation; its native files and current enabled state are retained. Managed assistant bindings can still roll back.'});continue;}
        if (!original) throw new ShareError('The original Skill rollback snapshot is missing.', 409);
        if (!head || head.version !== step.version) { kept.push({ item: step.item, reason: 'The managed Skill head changed after this version operation.' }); continue; }
        if (head.version !== original.version) steps.push({ kind: 'skill', item: step.item, name: step.name, beforeVersion: head.version, version: original.version, disabled: head.disabled });
        next.skills[step.item] = clone(original); continue;
      }
      if (step.kind !== 'role') continue;
      const role = before.roles[step.item]!, original = previous.before.roles[step.item]!;
      const current = await this.currentRole(role, context.receipt.project);
      if (!current || current.archived) { kept.push({ item: step.item, reason: 'The current native assistant is missing or archived.' }); continue; }
      const values = roleValues(current), patch: z.output<typeof patchSchema> = {};
      for (const field of fields) if (Object.hasOwn(step.patch, field)) {
        if (!forced.has(step.item + ':' + field) && partHash(field==='appearance'?assistantAppearanceValue(values.appearance):values[field]) !== partHash(field==='appearance'?assistantAppearanceValue(step.done.values.appearance):step.done.values[field])) { kept.push({ item: step.item + ':' + field, reason: 'The field changed after this version operation; the local value is retained.' }); continue; }
        if (field === 'skills') patch.skills = step.before.skills ?? [];
        else if(field==='appearance')patch.appearance=clone(step.before.appearance??null);
        else patch[field] = step.before[field];
        if(field==='appearance'){if(original.parts.appearance)next.roles[step.item]!.parts.appearance=clone(original.parts.appearance);else delete next.roles[step.item]!.parts.appearance;}
        else next.roles[step.item]!.parts[field] = clone(original.parts[field]);
        next.roles[step.item]!.custom = next.roles[step.item]!.custom.filter(value => value !== field);
        if (original.custom.includes(field) && !next.roles[step.item]!.custom.includes(field)) next.roles[step.item]!.custom.push(field);
        if (field === 'skills') next.roles[step.item]!.bindings = clone(original.bindings);
      }
      if (Object.keys(patch).length) steps.push({ kind: 'role', item: step.item, id: role.id, revision: current.revision, before: values, patch, released: { ...values, ...patch } });
    }
    const draft: Draft = { direction: 'rollback', before, next, steps, kept, revision: state.revision };
    await this.rollbackEntities(context, previous, draft, target);
    await this.workflowReferences(context,draft,target);
    return draftSchema.parse(draft);
  }
  private build(context: Awaited<ReturnType<TemplateVersions['context']>>, target: Target) { return target.direction === 'upgrade' ? this.upgrade(context, target) : this.rollback(context, target); }
  preview(workspace: string, installation: string, input: unknown) {
    const target = this.target(input);
    return this.changes.run(async () => {
      const context = await this.context(workspace, installation);
      if (context.state.pending) throw new ShareError('Resume or explicitly cancel the original pending version operation first: ' + context.state.pending, 409);
      const draft = await this.build(context, target);
      return { workspace: context.root.root, installationRequestId: installation, scope: 'components', componentTypes: ['assistants', 'skills', 'teams', 'routines','connections'], revision: draft.revision, previewDigest: hash(draft),
        source: draft.next.source, changes: draft.steps, kept: draft.kept, target };
    });
  }
  apply(workspace: string, installation: string, input: unknown) {
    const parsed = applySchema.safeParse(input); if (!parsed.success) throw new ShareError('Provide the original reviewed version plan, state revision and stable request ID.');
    const value = parsed.data, target = this.target({ direction: value.direction, slug: value.slug, digest: value.digest, force: value.force,dependencies:value.dependencies,connections:value.connections,additions:value.additions, refreshTargets: value.refreshTargets,migrateWorkflows:value.migrateWorkflows, timeZones: value.timeZones });
    return this.changes.run(async () => {
      const context = await this.context(workspace, installation), { state, file, root } = context;
      const id = hash([root.root, installation, value.requestId]), fingerprint = hash(value);
      let operation = state.operations.find(row => row.id === id);
      if (operation) {
        if (operation.fingerprint !== fingerprint) throw new ShareError('This version request already has different content.', 409);
        if (operation.status === 'complete') return publicOperation(operation);
        if (operation.status === 'cancelled') throw new ShareError('This original version operation was cancelled; preserve it and start a newly reviewed request.', 409);
      } else {
        if (state.pending || state.revision !== value.revision) throw new ShareError('The original version state changed or has a pending operation.', 409);
        if (state.operations.length >= 32) throw new ShareError('The template version history is full; original operations were preserved.', 409);
        const draft = await this.build(context, target);
        if (hash(draft) !== value.previewDigest) throw new ShareError('The reviewed source or native fields changed. Preview the version operation again.', 409);
        operation = { ...draft, id, requestId: value.requestId, fingerprint, input: clone(value), status: 'pending', createdAt: Date.now() };
        operation.next.head = id; state.operations.push(operation); state.pending = id; await atomicJson(file, state);
      }
      if (state.pending !== id) throw new ShareError('Another version operation owns the original pending state.', 409);
      try {
        for (const step of operation.steps) {
          if (step.done) continue;
          step.started = true; await atomicJson(file, state);
          if(step.kind==='components'){
            if(!step.native){const references=clone(step.references);
              for(const ref of Object.values(references.agents)){if(ref.item){const role=operation.next.roles[ref.item];if(!role||role.id!==ref.id)throw new ShareError('The original referenced component assistant changed.',409);ref.revision=role.revision;}delete ref.priorRevision;delete ref.item;}
              for(const ref of Object.values(references.rooms)){if(ref.item){const room=operation.next.rooms?.[ref.item];if(!room||room.id!==ref.id)throw new ShareError('The original referenced component team changed.',409);ref.revision=room.revision;}delete ref.priorRevision;delete ref.item;}
              for(const ref of Object.values(references.connections)){if(ref.item){const connection=operation.next.connections?.[ref.item];if(!connection||connection.id!==ref.id)throw new ShareError('The original referenced component connection changed.',409);ref.revision=connection.revision;}delete ref.priorRevision;delete ref.item;}
              for(const ref of [...Object.values(references.skills),...Object.values(references.playbooks)]){delete ref.sourcePath;delete ref.expectedVersion;}
              step.native={plan:{...clone(step.plan),workspace:root.root,digest:operation.next.source.digest,requestId:'template-components-'+hash([id,step.item])},references};await atomicJson(file,state);
            }
            const installed=await this.templates.install(operation.next.source.slug,step.native.plan,this.runtime,undefined,{references:step.native.references,parentInstallation:{requestId:installation,operationId:id}});
            const child=await this.context(root.root,installed.requestId,installation),merged=clone(operation.next),created={roles:[] as string[],rooms:[] as string[],routines:[] as string[],connections:[] as string[]};
            for(const [item,role] of Object.entries(child.state.snapshot.roles)){if(merged.roles[item])throw new ShareError('A newly created component conflicts with an original managed assistant.',409);
              const value=clone(role),roots=new Map(Object.values(merged.skills).map(skill=>[skill.name,skill.version]));value.bindings=Object.fromEntries((value.values.skills??[]).filter(pin=>roots.get(pin.name)===pin.version).map(pin=>[pin.name,pin.version]));merged.roles[item]=value;created.roles.push(item);}
            for(const [item,room] of Object.entries(child.state.snapshot.rooms??{})){merged.rooms??={};if(merged.rooms[item])throw new ShareError('A newly created component conflicts with an original managed team.',409);merged.rooms[item]=clone(room);created.rooms.push(item);}
            for(const [item,rule] of Object.entries(child.state.snapshot.routines??{})){merged.routines??={};if(merged.routines[item])throw new ShareError('A newly created component conflicts with an original managed rule.',409);merged.routines[item]=clone(rule);created.routines.push(item);}
            for(const [item,connection] of Object.entries(child.state.snapshot.connections??{})){merged.connections??={};if(merged.connections[item])throw new ShareError('A newly created component conflicts with an original managed connection.',409);merged.connections[item]=clone(connection);created.connections.push(item);}
            operation.next=merged;step.done={requestId:installed.requestId,created};
          }else if(step.kind==='connection'){
            const stamp=operation.next.connections?.[step.item];if(!stamp||stamp.id!==step.id)throw new ShareError('The original deferred connection identity changed.',409);
            const result=await this.runtime.mcp.replaceTemplateConnection({before:step.before,definition:step.definition,requestId:'template-version-'+hash([id,step.item])});
            if(result.id!==step.id||result.enabled)throw new ShareError('The original connection migration did not retain its disabled identity.',409);
            step.done={revision:result.revision};stamp.revision=result.revision;stamp.definition=clone(step.definition);stamp.part.w=partHash(step.definition);
          }else if (step.kind === 'skill') {
            if(step.added){if(!step.sourcePath||step.beforeVersion!==null)throw new ShareError('The new dependency needs its original reviewed source and empty prior head.',409);
              step.done=await this.runtime.importSkill(root.root,step.sourcePath,undefined,step.version);
            }else{if(!step.beforeVersion)throw new ShareError('The original managed Skill version is missing.',409);
              if (step.sourcePath) await this.runtime.importSkill(root.root, step.sourcePath, step.beforeVersion, step.version);
              step.done = await this.runtime.selectManagedSkillVersion({ name: step.name, version: step.version }, step.beforeVersion);
            }
          } else if (step.kind === 'role') {
            const result = await this.runtime.assistants.update(step.id, { revision: step.revision, ...step.patch }, {
              workspace: root.root, project: context.receipt.project, requestId: 'template-version-' + hash([id, step.item]),
            });
            step.done = { revision: result.revision, values: roleValues(result) };
            const role = operation.next.roles[step.item]!;
            role.revision = result.revision; role.values = step.done.values;
            if (operation.direction === 'upgrade') for (const field of fields) if (Object.hasOwn(step.patch, field)) role.parts[field] = field==='appearance'?pair(assistantAppearanceValue(step.released.appearance),assistantAppearanceValue(step.done.values.appearance)):pair(step.released[field], step.done.values[field]);
          } else if (step.kind === 'room') {
            const members = step.members?.map(({ roleItem, ...member }) => {
              if (!roleItem) return member;
              const role = operation!.next.roles[roleItem]; if (!role || role.id !== member.id) throw new ShareError('The original deferred team member changed.', 409);
              return { ...member, revision: role.revision };
            });
            const result = await this.runtime.updateRoom(step.id, { revision: step.revision, ...(step.title === undefined ? {} : { title: step.title }), ...(members ? { members } : {}) },
              { workspace: root.root, requestId: 'template-version-' + hash([id, step.item]) }, true);
            step.done = { revision: result.revision, values: { title: result.title, members: memberRefs(result.members) } };
            const room = operation.next.rooms![step.item]!; room.revision = result.revision; room.values = step.done.values;
            if (step.title !== undefined) room.titlePart = operation.direction === 'upgrade' ? pair(step.title, result.title) : { ...room.titlePart, w: partHash(result.title) };
          } else if(step.kind==='workflow'){
            const room=operation.next.rooms?.[step.roomItem];if(!room||room.id!==step.teamId)throw new ShareError('The original workflow team migration changed.',409);
            const result=await this.runtime.rebaseBrowserRoomWorkflow(root.root,step.teamId,{id:step.before.id,revision:step.before.revision,roomRevision:step.before.roomRevision,contentHash:step.before.contentHash,targetRoomRevision:room.revision},'template-version-'+hash([id,step.item]));
            step.done=workflowStamp(result);
          } else {
            const patch = clone(step.patch);
            if (step.roleItem && patch.assistant) { const role = operation.next.roles[step.roleItem]; if (!role || role.id !== patch.assistant.id) throw new ShareError('The original deferred routine assistant changed.', 409); patch.assistant.revision = role.revision; }
            if (step.roomItem && patch.room) { const room = operation.next.rooms?.[step.roomItem]; if (!room || room.id !== patch.room.id) throw new ShareError('The original deferred routine team changed.', 409); patch.room.revision = room.revision; }
            if(step.workflowItem&&patch.workflow){const migrated=operation.steps.find((candidate):candidate is z.output<typeof workflowStepSchema>=>candidate.kind==='workflow'&&candidate.item===step.workflowItem),room=step.roomItem?operation.next.rooms?.[step.roomItem]:undefined;
              if(!migrated?.done||migrated.before.id!==patch.workflow.id||!room||room.id!==migrated.teamId)throw new ShareError('The original deferred workflow revision is unavailable.',409);
              patch.workflow.revision=migrated.done.revision;
              if(patch.workflow.scope)patch.workflow.scope=room.values.members.map(member=>({...member,workspace:member.workspace??root.root}));
            }
            const definition = routineInputValue({ ...step.before, ...patch } as unknown as RoutineInput);
            const result = await this.runtime.routines.update(step.id, definition, { expectedRevision: step.revision, expectedStatus: step.beforeStatus, requestId: 'template-version-' + hash([id, step.item]) }, step.sourceFingerprint);
            step.done = { revision: result.revision, values: routineValues(result) };
            if(!step.linkOnly){const rule = operation.next.routines![step.item]!; rule.revision = result.revision; rule.values = step.done.values;
              if (step.patch.objective !== undefined) rule.parts.objective = { ...rule.parts.objective, w: partHash(result.objective) };
              if (step.patch.schedule !== undefined) rule.parts.schedule = { r: operation.direction === 'upgrade' ? partHash(step.releasedSchedule) : rule.parts.schedule.r, w: partHash(result.schedule) };
              if (patch.assistant || patch.room) rule.parts.target = { ...rule.parts.target, w: partHash(step.done.values.target) };
            }
          }
          await atomicJson(file, state);
        }
        state.snapshot = clone(operation.next); state.revision++; delete state.pending;
        operation.status = 'complete'; operation.completedAt = Date.now(); operation.after = clone(state.snapshot); delete operation.error;
        await atomicJson(file, state); return publicOperation(operation);
      } catch (error) {
        operation.error = redactCredentials(errorText(error)); await atomicJson(file, state);
        throw new ShareError('The original version operation is incomplete; resume the same request or explicitly cancel it: ' + operation.error, 409);
      }
    });
  }
  history(workspace: string, installation: string) {
    return this.changes.run(async () => { const { state } = await this.context(workspace, installation);
      const connections=await Promise.all(Object.values(state.snapshot.connections??{}).map(async stamp=>{const current=await this.runtime.mcp.templateState(stamp.id);return {key:stamp.key,id:stamp.id,current:current?.creationRequest===stamp.creationRequest?current.definition:null,enabled:current?.creationRequest===stamp.creationRequest?current.enabled:null};}));
      return { workspace: state.workspace, installationRequestId: installation, scope: 'components', componentTypes: ['assistants', 'skills', 'teams', 'routines','connections'], revision: state.revision, source: state.snapshot.source, head: state.snapshot.head,connections,components:installedSelection(state.snapshot),hasTemplateTeam:!!state.snapshot.rooms?.team,
        managedDependencies:Object.values(state.snapshot.skills).map(({kind,key,name})=>({kind,key,name})),
        pending: state.pending ?? null, operations: state.operations.map(publicOperation) }; });
  }
  operation(workspace: string, installation: string, id: string) {
    return this.changes.run(async () => { const { state } = await this.context(workspace, installation), operation = state.operations.find(row => row.id === id);
      if (!operation) throw new ShareError('Version operation not found.', 404); return operation; });
  }
  cancel(workspace: string, installation: string, input: unknown) {
    const parsed = z.object({ operationId: digest, revision: z.number().int().positive() }).strict().safeParse(input);
    if (!parsed.success) throw new ShareError('Choose the original pending version operation and state revision.');
    return this.changes.run(async () => {
      const { state, file } = await this.context(workspace, installation), operation = state.operations.find(row => row.id === parsed.data.operationId);
      if (!operation) throw new ShareError('Version operation not found.', 404);
      if (operation.status === 'cancelled') return publicOperation(operation);
      if (state.revision !== parsed.data.revision || state.pending !== operation.id || operation.status !== 'pending') throw new ShareError('The original pending version operation changed.', 409);
      const partial = clone(operation.before), done = operation.steps.filter(step => step.done);
      if (done.length) partial.source = clone(operation.next.source);
      for (const step of done) {
        if(step.kind==='components'){for(const item of step.done!.created.roles)partial.roles[item]=clone(operation.next.roles[item]!);for(const item of step.done!.created.rooms){partial.rooms??={};partial.rooms[item]=clone(operation.next.rooms![item]!);}for(const item of step.done!.created.routines){partial.routines??={};partial.routines[item]=clone(operation.next.routines![item]!);}for(const item of step.done!.created.connections){partial.connections??={};partial.connections[item]=clone(operation.next.connections![item]!);}}
        else if(step.kind==='connection'){partial.connections??={};partial.connections[step.item]=clone(operation.next.connections![step.item]!);}
        else if (step.kind === 'skill') partial.skills[step.item] = clone(operation.next.skills[step.item]!);
        else if (step.kind === 'role') partial.roles[step.item] = clone(operation.next.roles[step.item]!);
        else if (step.kind === 'room') { partial.rooms ??= {}; partial.rooms[step.item] = clone(operation.next.rooms![step.item]!); }
        else if(step.kind==='routine'&&!step.linkOnly) { partial.routines ??= {}; partial.routines[step.item] = clone(operation.next.routines![step.item]!); }
      }
      partial.head = operation.id; state.snapshot = partial; state.revision++; delete state.pending;
      operation.status = 'cancelled'; operation.completedAt = Date.now(); operation.after = clone(partial); await atomicJson(file, state);
      return publicOperation(operation);
    });
  }
}
