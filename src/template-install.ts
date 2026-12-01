import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { z } from 'zod';
import type { LocalRuntime } from './runtime.js';
import type { TemplateLibrary } from './template-library.js';
import { assistantProject } from './assistants.js';
import { Workspace } from './workspace.js';
import { threadTitle } from './task-threads.js';
import { atomicJson, errorText, readJson, redactCredentials } from './util.js';
import { ShareError } from './ports/openmaus-share/folder-disk.js';
import { TEAM_TEMPLATE_SLUG } from './ports/openmaus-share/team-templates.js';
import { memberFromAgent } from './ports/openmaus-share/member-profile.js';
import { nativeRoutineSchedule, nativeTemplateConnection, playbookSkillFiles, presetPersona } from './ports/openmaus-share/native-components.js';
import type { RoutineInput } from './routines.js';
import { assistantAppearanceSchema } from './assistant-appearance.js';

const key = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/), digest = z.string().regex(/^[a-f0-9]{64}$/);
const requestId = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/), uuid = z.string().uuid();
const skillName = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(64);
const roleSelection = z.object({ key, name: z.string().min(1).max(80), tools: z.array(z.string()).max(128),
  skills: z.array(skillName).max(16).default([]), instructions: z.string().max(16000).optional(), description: z.string().max(1000).optional(),
  memoryScope: z.enum(['shared', 'isolated']).optional(), playbooks: z.array(key).max(16).optional(),
  seedMemory:z.literal(true).optional(),
  appearance:z.literal('source').optional(),
}).strict();
const connectionId = z.string().regex(/^[a-z0-9][a-z0-9-]{0,31}$/);
const connectionKey = z.string().regex(/^[a-z][a-z0-9_-]{0,27}$/);
const headerEnv = z.record(z.string().regex(/^[!#$%&'*+.^_`|~0-9A-Za-z-]{1,128}$/), z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/));
export const templateConnectionDefinitionSchema=z.object({id:connectionId,transport:z.enum(['http','sse']),url:z.string().min(1).max(8192),headers:headerEnv.optional()}).strict();
export const templateInstallPlanSchema = z.object({
  workspace: z.string().max(8192), requestId, digest,
  agents: z.array(roleSelection).max(32).default([]),
  skills: z.array(z.object({ name: skillName, expectedVersion: digest.optional() }).strict()).max(32).default([]),
  team: z.object({ title: z.string(), members: z.array(key).min(2).max(8) }).strict().optional(),
  playbooks: z.array(z.object({ key, name: skillName, expectedVersion: digest.optional() }).strict()).max(32).optional(),
  rooms: z.array(z.object({ key, title: z.string().min(1).max(200) }).strict()).max(30).optional(),
  routines: z.array(z.object({ key, runOn: z.literal('local'), timeZone: z.string().min(1).max(128).optional(), overlapPolicy: z.literal('skip'),
    budget: z.object({ maxEstimatedCostUsd: z.number().positive(), maxDurationMs: z.number().int().positive(), maxTotalTokens: z.number().int().positive().optional() }).strict(),
  }).strict()).max(50).optional(),
  connections: z.array(z.object({ key: connectionKey, id: connectionId, headers: headerEnv }).strict()).max(50).optional(),
  presets: z.array(roleSelection.extend({ skills: z.array(skillName).max(16).optional() })).max(32).optional(),
}).strict();
export type TemplateInstallPlan = z.output<typeof templateInstallPlanSchema>;
export type TemplateMutationAccess = <T>(work: () => Promise<T>) => Promise<T>;
const refSchema = z.object({ id: uuid, revision: z.number().int().positive(), name: z.string() }).strict();
const skillSchema = z.object({ name: skillName, version: digest }).strict();
const existingRefSchema=z.object({id:uuid,revision:z.number().int().positive(),priorRevision:z.number().int().positive().optional(),item:z.string().optional()}).strict();
const existingSkillSchema=skillSchema.extend({sourcePath:z.string().optional(),expectedVersion:digest.optional()}).strict();
const existingConnectionSchema=z.object({id:connectionId,revision:uuid,priorRevision:uuid.optional(),item:z.string().optional(),creationRequest:requestId}).strict();
export const templateReferencesSchema=z.object({agents:z.record(key,existingRefSchema),skills:z.record(skillName,existingSkillSchema),playbooks:z.record(key,existingSkillSchema),rooms:z.record(key,existingRefSchema),connections:z.record(connectionKey,existingConnectionSchema)}).strict();
export type TemplateReferences=z.output<typeof templateReferencesSchema>;
const parentInstallationSchema=z.object({requestId,operationId:digest}).strict();
export type TemplateInstallOptions={references?:TemplateReferences;parentInstallation?:z.output<typeof parentInstallationSchema>};
export type TemplateInstallPreview={kind:'preview';plan:TemplateInstallPlan;profiles:Record<string,unknown>[];references:TemplateReferences;rooms:Record<string,unknown>[];routines:Record<string,unknown>[];connections:Record<string,unknown>[]};
const roleBaselineSchema = z.object({ name: z.string(), description: z.string(), instructions: z.string(),
  skills: z.array(skillSchema).optional(),appearance:assistantAppearanceSchema.nullable().optional() }).strict();
const memberRefSchema = z.object({ id: uuid, revision: z.number().int().positive(), workspace: z.string().optional() }).strict();
const roomBaselineSchema = z.object({ title: z.string(), revision: z.number().int().positive(), members: z.array(memberRefSchema) }).strict();
const routineBaselineSchema = z.object({ revision: z.number().int().positive(), definition: z.record(z.string(), z.unknown()) }).strict();
const receiptSchema = z.object({
  version: z.literal(1), workspace: z.string(), project: z.string(), requestId, slug: z.string(), digest, fingerprint: digest,
  status: z.enum(['pending', 'complete']), agents: z.record(key, refSchema), skills: z.record(skillName, skillSchema),
  team: z.object({ id: uuid }).strict().optional(), error: z.string().optional(), completedAt: z.number().int().nonnegative().optional(),
  playbooks: z.record(key, skillSchema).optional(),
  rooms: z.record(key, z.object({ id: uuid, revision: z.number().int().positive() }).strict()).optional(),
  routines: z.record(key, z.object({ id: requestId, revision: z.number().int().positive(), name: z.string(), status: z.enum(['scheduled', 'paused', 'completed', 'cancelled']) }).strict()).optional(),
  connections: z.record(connectionKey, z.object({ id: connectionId, revision: uuid, enabled: z.boolean() }).strict()).optional(),
  presets: z.record(key, refSchema).optional(),
  baseline: z.object({ agents: z.record(key, roleBaselineSchema), presets: z.record(key, roleBaselineSchema), rooms: z.record(key, roomBaselineSchema).optional(),
    team: roomBaselineSchema.optional(), routines: z.record(key, routineBaselineSchema).optional(),connections:z.record(connectionKey,z.object({definition:templateConnectionDefinitionSchema,revision:uuid,creationRequest:requestId}).strict()).optional() }).strict().optional(),
  adaptations: z.array(z.object({ part: z.string(), detail: z.string() }).strict()).optional(),
  seedMemories:z.record(z.string(),z.object({sourceIds:z.array(z.string().regex(/^[a-f0-9]{16}$/)).max(100),factIds:z.array(z.string().regex(/^[a-f0-9]{24}$/)).max(16000)}).strict()).optional(),
  references:templateReferencesSchema.optional(),parentInstallation:parentInstallationSchema.optional(),
  notInstalled: z.record(z.string(), z.number().int().nonnegative()),
}).strict();
type Receipt = z.output<typeof receiptSchema>;
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const receiptFile = (dataDir: string, workspace: string, id: string) => join(dataDir, 'template-library', 'installations', hash([workspace, id]) + '.json');
async function savedReceipt(path: string) {
  const value = await readJson<unknown>(path).catch(error => { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; });
  if (value === undefined) return;
  const saved = receiptSchema.safeParse(value);
  if (!saved.success) throw new ShareError('The existing template installation receipt is invalid.', 409);
  return saved.data;
}
export async function stagePlaybook(workspace: Workspace, path: string, files: Record<string, string>) {
  const directory = await workspace.path(path);
  await mkdir(directory, { recursive: true });
  for (const [name, text] of Object.entries(files)) {
    const target = await workspace.path(join(path, name));
    await writeFile(target, text, { encoding: 'utf8', flag: 'wx' }).catch(async error => {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      if (await readFile(target, 'utf8') !== text) throw new ShareError('The original converted playbook files changed; preserve them and use a new installation request.', 409);
    });
  }
  const entries = await readdir(directory, { withFileTypes: true });
  if (entries.length !== Object.keys(files).length || entries.some(entry => !entry.isFile() || !Object.hasOwn(files, entry.name))) throw new ShareError('The converted playbook folder contains unreviewed files.', 409);
  return directory;
}
export async function readTemplateInstall(dataDir: string, workspace: unknown, id: unknown) {
  if (typeof workspace !== 'string' || !isAbsolute(workspace) || workspace.includes('\0') || !requestId.safeParse(id).success) throw new ShareError('Provide the original installation workspace and request ID.');
  const root = await Workspace.open(workspace, { create: false });
  const receipt = await savedReceipt(receiptFile(dataDir, root.root, id as string));
  if (!receipt) throw new ShareError('Template installation not found.', 404);
  return receipt;
}
export async function listTemplateInstalls(dataDir: string, workspace: string) {
  const root = await Workspace.open(workspace, { create: false }), directory = join(dataDir, 'template-library', 'installations');
  const names = await readdir(directory).catch(error => { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []; throw error; });
  const rows = [];
  for (const name of names) {
    if (!/^[a-f0-9]{64}\.json$/.test(name)) continue;
    const receipt = await savedReceipt(join(directory, name));
    if (receipt?.workspace !== root.root||receipt.parentInstallation) continue;
    rows.push({ requestId: receipt.requestId, slug: receipt.slug, digest: receipt.digest, status: receipt.status, completedAt: receipt.completedAt,
      counts: { assistants: Object.keys(receipt.agents).length + Object.keys(receipt.presets ?? {}).length, skills: Object.keys(receipt.skills).length + Object.keys(receipt.playbooks ?? {}).length,
        teams: Object.keys(receipt.rooms ?? {}).length + Number(!!receipt.team), routines: Object.keys(receipt.routines ?? {}).length } });
  }
  return rows.sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0));
}

/** Persona mapping follows OpenMaus package-import.ts; mutations remain native Kada/Pi operations. */
export function installTemplate(dataDir:string,library:TemplateLibrary,runtime:LocalRuntime,slug:string,input:Record<string,unknown>,access?:TemplateMutationAccess,options?:TemplateInstallOptions):Promise<Receipt>;
export function installTemplate(dataDir:string,library:TemplateLibrary,runtime:LocalRuntime,slug:string,input:Record<string,unknown>,access:TemplateMutationAccess|undefined,options:TemplateInstallOptions|undefined,previewOnly:true):Promise<TemplateInstallPreview>;
export async function installTemplate(dataDir: string, library: TemplateLibrary, runtime: LocalRuntime, slug: string, input: Record<string, unknown>, access?: TemplateMutationAccess,options:TemplateInstallOptions={},previewOnly=false) {
  const parsed = templateInstallPlanSchema.safeParse(input);
  const apply: TemplateMutationAccess = access ?? (work => work());
  if (!parsed.success || !TEAM_TEMPLATE_SLUG.test(slug)) throw new ShareError('Provide the original template digest, workspace, stable request ID and explicit component selections.');
  const plan = parsed.data;
  const references=templateReferencesSchema.parse(options.references??{agents:{},skills:{},playbooks:{},rooms:{},connections:{}});
  const parent=options.parentInstallation?parentInstallationSchema.parse(options.parentInstallation):undefined;
  const selectedPlaybooks = plan.playbooks ?? [], selectedRooms = plan.rooms ?? [], selectedRoutines = plan.routines ?? [];
  const selectedConnections = plan.connections ?? [], selectedPresets = plan.presets ?? [];
  if (!isAbsolute(plan.workspace) || plan.workspace.includes('\0') || !plan.agents.length && !plan.skills.length && !selectedPlaybooks.length && !selectedConnections.length && !selectedPresets.length&&!selectedRooms.length&&!selectedRoutines.length&&!plan.team) throw new ShareError('Choose an existing absolute project and at least one component to install.');
  if (new Set(plan.agents.map(row => row.key)).size !== plan.agents.length || new Set(plan.skills.map(row => row.name)).size !== plan.skills.length ||
    plan.agents.some(row => new Set(row.skills).size !== row.skills.length || new Set(row.playbooks ?? []).size !== (row.playbooks?.length ?? 0)) ||
    [selectedPlaybooks, selectedRooms, selectedRoutines].some(rows => new Set(rows.map(row => row.key)).size !== rows.length) ||
    new Set([...plan.skills.map(row => row.name), ...selectedPlaybooks.map(row => row.name)]).size !== plan.skills.length + selectedPlaybooks.length) throw new ShareError('Choose each source component and native Skill name once.');
  if (new Set(selectedConnections.map(row => row.key)).size !== selectedConnections.length || new Set(selectedConnections.map(row => row.id)).size !== selectedConnections.length ||
    new Set(selectedPresets.map(row => row.key)).size !== selectedPresets.length || selectedPresets.some(row =>
      row.skills && new Set(row.skills).size !== row.skills.length || row.playbooks && new Set(row.playbooks).size !== row.playbooks.length)) throw new ShareError('Select each source preset, connection and native connection ID once.');
  const workspace = await Workspace.open(plan.workspace, { create: false }), project = await assistantProject(workspace.root);
  const intent=[slug,{...plan,workspace:workspace.root},...(options.references||parent?[{references,...(parent?{parentInstallation:parent}:{})}]:[])];
  const fingerprint = hash(intent), file = receiptFile(dataDir, workspace.root, plan.requestId);
  let receipt = await savedReceipt(file);
  if (receipt && receipt.fingerprint !== fingerprint) throw new ShareError('This installation request already has different content.', 409);
  if (receipt && (receipt.workspace !== workspace.root || receipt.project !== project || receipt.requestId !== plan.requestId || receipt.slug !== slug || receipt.digest !== plan.digest)) throw new ShareError('The original installation project or source binding changed.', 409);
  if (receipt?.status === 'complete'&&!previewOnly) return receipt;
  const staging = '.kada/template-imports/' + fingerprint, stage = await workspace.path(staging);
  if (!receipt) await apply(() => library.export(slug, { workspace: workspace.root, path: staging, digest: plan.digest }));
  const snapshot = library.snapshotFolder(stage);
  if (snapshot.digest !== plan.digest) throw new ShareError('The original reviewed template files changed.', 409);
  const pkg = snapshot.document.package, sourceAgents = new Map(pkg.agents.map(agent => [agent.key, agent]));
  const sourcePlaybooks = new Map((pkg.playbooks ?? []).map(row => [row.key, row])), sourceRooms = new Map((pkg.rooms ?? []).map(row => [row.key, row])),
    sourceRoutines = new Map((pkg.routines ?? []).map(row => [row.key, row]));
  const sourceConnections = new Map((pkg.connections ?? []).map(row => [row.key, row])), sourcePresets = new Map((pkg.presets ?? []).map(row => [row.key, row]));
  const sourceSkills = new Set(pkg.skills?.entries.map(skill => skill.name) ?? []), chosenKeys = new Set([...plan.agents.map(agent => agent.key),...Object.keys(references.agents)]);
  if(Object.keys(references.agents).some(key=>!sourceAgents.has(key)||plan.agents.some(row=>row.key===key))||Object.keys(references.rooms).some(key=>!sourceRooms.has(key)||selectedRooms.some(row=>row.key===key))||Object.keys(references.skills).some(name=>!sourceSkills.has(name)||plan.skills.some(row=>row.name===name))||Object.keys(references.playbooks).some(key=>!sourcePlaybooks.has(key)||selectedPlaybooks.some(row=>row.key===key))||Object.keys(references.connections).some(key=>!sourceConnections.has(key)||selectedConnections.some(row=>row.key===key)))throw new ShareError('Choose each source component as either an original reference or a new creation, never both.');
  const available=await runtime.skillCatalog(workspace.root);
  for(const ref of Object.values(references.agents))await runtime.assistants.select(workspace.root,{id:ref.id,revision:previewOnly?ref.priorRevision??ref.revision:ref.revision});
  for(const ref of [...Object.values(references.skills),...Object.values(references.playbooks)]){
    if(previewOnly&&ref.sourcePath){const pin=await runtime.previewSkillImport(workspace.root,ref.sourcePath,ref.expectedVersion);if(pin.name!==ref.name||pin.version!==ref.version)throw new ShareError('The original planned dependency changed before component preview.',409);}
    else if(!available.some(row=>row.name===ref.name&&row.enabled&&row.versions.includes(ref.version)))throw new ShareError('An original referenced Skill is disabled, shadowed or unavailable.',409);
  }
  for(const ref of Object.values(references.rooms)){const room=await runtime.metadata(ref.id);if(!room.room||room.remotePolicy||room.workspace!==workspace.root||room.control!=='active'||(room.roomRevision??1)!==(previewOnly?ref.priorRevision??ref.revision:ref.revision))throw new ShareError('The original referenced team changed or is unavailable.',409);}
  for(const ref of Object.values(references.connections)){const current=await runtime.mcp.templateState(ref.id);if(!current||current.creationRequest!==ref.creationRequest||current.revision!==(previewOnly?ref.priorRevision??ref.revision:ref.revision))throw new ShareError('The original referenced connection identity or revision changed.',409);}
  if (plan.agents.some(agent => !sourceAgents.has(agent.key)) || plan.skills.some(skill => !sourceSkills.has(skill.name))) throw new ShareError('Choose agents and Skills actually present in this reviewed package.');
  if (selectedPlaybooks.some(row => !sourcePlaybooks.has(row.key)) || selectedRooms.some(row => !sourceRooms.has(row.key)) || selectedRoutines.some(row => !sourceRoutines.has(row.key))) throw new ShareError('Choose playbooks, rooms and routines actually present in the original reviewed package.');
  if (selectedConnections.some(row => !sourceConnections.has(row.key)) || selectedPresets.some(row => !sourcePresets.has(row.key))) throw new ShareError('Choose connections and presets present in the original reviewed package.');
  const connections = selectedConnections.map(selected => {
    try { return { key: selected.key, definition: nativeTemplateConnection(sourceConnections.get(selected.key)!, selected.id, selected.headers),
      requestId: 'template-connection-' + hash([workspace.root, plan.requestId, selected.key]) }; }
    catch (error) { throw new ShareError(errorText(error)); }
  });
  for(const connection of connections)await runtime.mcp.previewConfigure(connection.definition,connection.requestId);
  const title = plan.team ? threadTitle(plan.team.title) : undefined;
  if (plan.team && (new Set(plan.team.members).size !== plan.team.members.length || plan.team.members.some(member => !chosenKeys.has(member)))) throw new ShareError('Choose two to eight distinct selected agents for the team.');
  const rooms = selectedRooms.map(selected => {
    const source = sourceRooms.get(selected.key)!;
    if (source.members.length < 2 || source.members.length > 8 || source.members.some(member => !chosenKeys.has(member))) throw new ShareError('Select every original room member, within Kada\'s two-to-eight member limit.');
    return { key: selected.key, source, title: threadTitle(selected.title) };
  });
  const routinePlans = await Promise.all(selectedRoutines.map(async selected => {
    const source = sourceRoutines.get(selected.key)!;
    if (!chosenKeys.has(source.agent) || source.room && !selectedRooms.some(row => row.key === source.room)&&!Object.hasOwn(references.rooms,source.room)) throw new ShareError('Select the original assistant and source room for every imported routine.');
    if(source.room&&Object.hasOwn(references.rooms,source.room)){const room=await runtime.metadata(references.rooms[source.room]!.id);if(!Object.hasOwn(references.agents,source.agent)||!room.room?.some(member=>member.id===references.agents[source.agent]!.id))throw new ShareError('The source assignee is not a member of its original referenced team.',409);}
    if (source.room && source.prompt.length > 8000) throw new ShareError('The original room routine exceeds Kada\'s 8000-character message limit; edit the source package before importing.');
    try { return { selected, source, schedule: nativeRoutineSchedule(source.schedule, selected.timeZone) }; }
    catch (error) { throw new ShareError('Choose a native schedule for routine ' + source.key + ': ' + errorText(error)); }
  }));
  const skills = new Map<string, { name: string; version: string }>(Object.entries(references.skills).map(([name,{version}])=>[name,{name,version}]));
  const imports: { path: string; name: string; expectedVersion?: string; playbookKey?: string }[] = [];
  for (const selected of plan.skills) {
    const pin = await runtime.previewSkillImport(workspace.root, join(staging, 'skills', selected.name), selected.expectedVersion);
    if (pin.name !== selected.name) throw new ShareError('The native Skill name does not match the reviewed package selection.');
    skills.set(selected.name, pin);
    imports.push({ path: join(staging, 'skills', selected.name), name: selected.name, expectedVersion: selected.expectedVersion });
  }
  const playbooks = new Map<string, { name: string; version: string }>(Object.entries(references.playbooks).map(([key,{name,version}])=>[key,{name,version}]));
  for (const selected of selectedPlaybooks) {
    const path = await apply(() => stagePlaybook(workspace, '.kada/template-playbooks/' + fingerprint + '/' + selected.name, playbookSkillFiles(sourcePlaybooks.get(selected.key)!, selected.name)));
    const pin = await runtime.previewSkillImport(workspace.root, path, selected.expectedVersion);
    if (pin.name !== selected.name) throw new ShareError('The native playbook Skill name changed.', 409);
    skills.set(selected.name, pin); playbooks.set(selected.key, pin);
    imports.push({ path, name: selected.name, expectedVersion: selected.expectedVersion, playbookKey: selected.key });
  }
  const roles = [];
  const rolePlans = [
    ...plan.agents.map(selected => ({ selected, source: memberFromAgent(sourceAgents.get(selected.key)!),seed:sourceAgents.get(selected.key)!.seed?.memory, kind: 'agent' as const })),
    ...selectedPresets.map(selected => {
      const source = presetPersona(sourcePresets.get(selected.key)!);
      return { selected: { ...selected, skills: selected.skills ?? source.skills, playbooks: selected.playbooks ?? source.playbooks }, source,seed:sourcePresets.get(selected.key)!.seed?.memory, kind: 'preset' as const };
    }),
  ];
  for (const { selected, source, kind,seed } of rolePlans) {
    if (selected.skills.some(name => !skills.has(name))) throw new ShareError('Explicitly select every Skill attached to an imported agent.');
    if ((selected.playbooks ?? []).some(key => !playbooks.has(key))) throw new ShareError('Explicitly select every playbook assigned to an imported assistant.');
    const definition = { workspace: workspace.root, name: selected.name, description: selected.description ?? source.description,
      instructions: selected.instructions ?? source.soul, model: null, tools: selected.tools,
      skills: [...selected.skills.map(name => skills.get(name)!), ...(selected.playbooks ?? []).map(key => playbooks.get(key)!)], ...(selected.memoryScope ? { memoryScope: selected.memoryScope } : {}),
      ...(selected.appearance==='source'?{appearance:source.appearance}:{}),
    };
    const request = { requestId: (kind === 'agent' ? 'template-role-' : 'template-preset-') + hash([workspace.root, plan.requestId, selected.key]), workspace: workspace.root, project };
    const preview = await runtime.assistants.previewCreate(definition, request);
    if(selected.seedMemory&&(selected.memoryScope!=='isolated'||!selected.tools.includes('user_memory_search')))throw new ShareError('Template notes require explicitly isolated memory and the read-only user_memory_search tool.');
    const seedPreview=selected.seedMemory?await runtime.previewAssistantSeed(workspace.root,seed??{}):undefined;
    roles.push({ key: selected.key, definition, request, preview, kind,seed:seedPreview?seed:undefined,seedPreview });
  }
  if (new Set(roles.map(row => row.preview.name.trim().normalize('NFC').toLowerCase())).size !== roles.length) throw new ShareError('Choose distinct assistant names in this project.');
  if (library.snapshotFolder(stage).digest !== plan.digest) throw new ShareError('The original reviewed template files changed during preflight.', 409);
  if(previewOnly)return {kind:'preview' as const,plan,profiles:roles.map(role=>{const {existing:_existing,...profile}=role.preview;return {key:role.key,kind:role.kind,...profile,...(role.seedPreview?{seed:role.seedPreview}:{})};}),references,
    rooms:[...(plan.team?[{key:'team',title,members:plan.team.members}]:[]),...rooms.map(row=>({key:row.key,title:row.title,members:row.source.members}))],
    routines:routinePlans.map(({selected,source,schedule})=>({key:source.key,name:source.name,agent:source.agent,room:source.room??null,objective:source.prompt,schedule,budget:selected.budget,status:'paused'})),
    connections:connections.map(row=>({key:row.key,definition:row.definition,enabled:false}))};
  receipt ??= { version: 1, workspace: workspace.root, project, requestId: plan.requestId, slug, digest: plan.digest, fingerprint, status: 'pending', agents: {}, skills: {},
    ...(options.references?{references}:{}),...(parent?{parentInstallation:parent}:{}),notInstalled: { agents: pkg.agents.length - plan.agents.length, skills: (pkg.skills?.entries.length ?? 0) - plan.skills.length,
      sourceRooms: (pkg.rooms?.length ?? 0) - selectedRooms.length, routines: (pkg.routines?.length ?? 0) - selectedRoutines.length, playbooks: (pkg.playbooks?.length ?? 0) - selectedPlaybooks.length,
      connections: (pkg.connections?.length ?? 0) - selectedConnections.length, presets: (pkg.presets?.length ?? 0) - selectedPresets.length,
      appearances: pkg.agents.length + (pkg.presets ?? []).filter(preset => !!preset.bot.appearance).length-roles.filter(role=>role.definition.appearance).length,
      seedMemories: pkg.agents.filter(agent => !!agent.seed).length + (pkg.presets ?? []).filter(preset => !!preset.seed).length-roles.filter(role=>role.seedPreview).length },
  };
  receipt.playbooks ??= {}; receipt.rooms ??= {}; receipt.routines ??= {};
  receipt.connections ??= {}; receipt.presets ??= {};
  const baselines = receipt.baseline ??= { agents: {}, presets: {} };
  baselines.rooms ??= {}; baselines.routines ??= {};baselines.connections??={};
  // shortcut: source room bulletin/responders stay in the package until native room settings support them.
  receipt.adaptations ??= [
    ...rooms.map(room => ({ part: 'rooms[' + room.key + ']', detail: 'Native Kada team and explicit member dispatch; source bulletin/defaultResponder remain in the reviewed source, without changing native team behavior.' })),
    ...routinePlans.map(({ source }) => ({ part: 'routines[' + source.key + ']', detail: 'Imported paused on this computer with the owner-selected per-run budget and skip overlap; source cloud routing, startup execution and automatic enabling are not inherited.' })),
    ...selectedPlaybooks.map(row => ({ part: 'playbooks[' + row.key + ']', detail: 'Original summary, triggers and complete instructions become a pinned native Pi Skill; no second playbook runtime.' })),
    ...selectedConnections.map(row => ({ part: 'connections[' + row.key + ']', detail: 'Native MCP registration starts disabled with environment-backed header slots; no credentials read, connection discovery or application permissions granted by installation.' })),
    ...selectedPresets.map(row => ({ part: 'presets[' + row.key + ']', detail: 'Portable persona, explicitly selected appearance and selected native Skills become a new named assistant; unselected source looks and seed notes stay in the reviewed package. Tools come only from the explicit owner selection.' })),
    ...roles.filter(role=>role.definition.appearance).map(role=>({part:role.kind+'['+role.key+'].appearance',detail:'The owner-selected original color, mascot hints and bounded inline PNG/JPEG/WebP avatar/crop are native assistant presentation metadata, without changing tools, model, history or permissions.'})),
    ...roles.filter(role=>role.seedPreview).map(role=>({part:role.kind+'['+role.key+'].seed',detail:'Explicit starter notes enter only this new assistant private native memory as tentative imported source evidence. Original memory capture policy, corrections/forgetting and isolated scope remain; no shared-memory writes or automatic reimport on source upgrades.'})),
  ];
  const save = () => atomicJson(file, receipt);
  const agentRef=(key:string)=>Object.hasOwn(receipt!.agents,key)?receipt!.agents[key]!:references.agents[key]!;
  const roomRef=(key:string)=>Object.hasOwn(receipt!.rooms!,key)?receipt!.rooms![key]!:references.rooms[key]!;
  await save();
  try {
    for (const connection of connections) {
      const installed = await apply(() => runtime.mcp.configure(connection.definition, connection.requestId)), prior = receipt.connections![connection.key];
      if (prior && (prior.id !== installed.id || prior.revision !== installed.revision)) throw new ShareError('An imported connection changed. Its current settings and authorization were preserved.', 409);
      receipt.connections![connection.key] = { id: installed.id, revision: installed.revision, enabled: installed.enabled }; await save();
      const current=await runtime.mcp.templateState(installed.id);
      if(!current||current.revision!==installed.revision||current.creationRequest!==connection.requestId)throw new ShareError('The original installed connection changed before its baseline was saved.',409);
      baselines.connections![connection.key]={definition:current.definition,revision:current.revision,creationRequest:current.creationRequest};await save();
    }
    for (const selected of imports) {
      const expected = skills.get(selected.name)!;
      const installed = await apply(() => runtime.importSkill(workspace.root, selected.path, selected.expectedVersion, expected.version));
      if (installed.name !== expected.name || installed.version !== expected.version) throw new ShareError('The original Skill source changed during installation.', 409);
      const available = (await runtime.skillCatalog(workspace.root)).find(row => row.name === installed.name);
      if (!available?.enabled || !available.versions.includes(installed.version)) throw new ShareError('The installed Skill is disabled, shadowed or unavailable. Review it in the original Skill controls.', 409);
      if (selected.playbookKey) receipt.playbooks![selected.playbookKey] = installed;
      else receipt.skills[selected.name] = installed;
      await save();
    }
    for (const role of roles) {
      const installed = await apply(() => runtime.assistants.create(role.definition, role.request)), current = await runtime.assistants.get(installed.id);
      if (current.revision !== installed.revision || current.archived) throw new ShareError('An imported assistant changed after this installation started. Its current settings were preserved.', 409);
      (role.kind === 'agent' ? receipt.agents : receipt.presets!)[role.key] = { id: installed.id, revision: installed.revision, name: installed.name }; await save();
      baselines[role.kind === 'agent' ? 'agents' : 'presets'][role.key] = { name: current.name, description: current.description, instructions: current.instructions,
        ...(current.skills === undefined ? {} : { skills: current.skills }),appearance:current.appearance??null }; await save();
      if(role.seed){const result=await apply(()=>runtime.importAssistantSeed(workspace.root,{id:installed.id,revision:installed.revision},{requestId:'template-seed-'+hash([workspace.root,plan.requestId,role.kind,role.key]),packageId:pkg.id,digest:plan.digest,files:role.seed!}));
        receipt.seedMemories??={};receipt.seedMemories[role.kind+':'+role.key]=result;await save();}
    }
    if (plan.team) {
      const room = await apply(() => runtime.createBrowserRoom(workspace.root, { requestId: 'template-team-' + hash([workspace.root, plan.requestId]).slice(0, 64), title,
        members: plan.team.members.map(key => { const role = agentRef(key); return { id: role.id, revision: role.revision, workspace: workspace.root }; }),
      }));
      receipt.team = { id: room.id }; await save();
      baselines.team = { title: room.title, revision: room.revision, members: room.members.map(({ id, revision, workspace }) => ({ id, revision, ...(workspace ? { workspace } : {}) })) }; await save();
    }
    for (const selected of rooms) {
      const members = selected.source.members.map(key => { const role = agentRef(key); return { id: role.id, revision: role.revision, workspace: workspace.root }; });
      const room = await apply(() => runtime.createBrowserRoom(workspace.root, { requestId: 'template-room-' + hash([workspace.root, plan.requestId, selected.key]), title: selected.title, members }));
      const current = await runtime.roomDetails(room.id), prior = receipt.rooms![selected.key];
      if (current.workspace !== workspace.root || current.title !== selected.title || prior && (prior.id !== current.id || prior.revision !== current.revision) ||
        current.members.length !== members.length || members.some((member, index) => current.members[index]?.id !== member.id || current.members[index]?.revision !== member.revision)) throw new ShareError('An imported source room changed. Its current members and history were preserved.', 409);
      receipt.rooms![selected.key] = { id: current.id, revision: current.revision }; await save();
      baselines.rooms![selected.key] = { title: current.title, revision: current.revision, members }; await save();
    }
    for (const { selected, source, schedule } of routinePlans) {
      const role = agentRef(source.agent), room = source.room ? roomRef(source.room) : undefined;
      const definition: RoutineInput = { id: 'template-routine-' + hash([workspace.root, plan.requestId, selected.key]), action: room ? 'room' : 'task', objective: source.prompt,
        workspace: workspace.root, schedule, budget: selected.budget, budgetPolicy: 'pause',
        ...(room ? { room: { id: room.id, revision: room.revision, memberId: role.id } } : { assistant: { id: role.id, revision: role.revision } }),
        ...(source.schedule.type === 'once' ? {} : { overlapPolicy: selected.overlapPolicy, ...(source.continuity && !room ? { continuity: true } : {}) }),
      };
      const installed = await apply(() => runtime.routines.create(definition, undefined, 'paused')), prior = receipt.routines![selected.key];
      if (prior && (prior.id !== installed.id || prior.revision !== installed.revision)) throw new ShareError('An imported routine changed after this installation started. Its current configuration was preserved.', 409);
      receipt.routines![selected.key] = { id: installed.id, revision: installed.revision, name: source.name, status: installed.status }; await save();
      baselines.routines![selected.key] = { revision: installed.revision, definition: { ...definition } }; await save();
    }
    await apply(async () => true);
    delete receipt.error; receipt.status = 'complete'; receipt.completedAt = Date.now(); await save();
    return receipt;
  } catch (error) {
    receipt.status = 'pending'; delete receipt.completedAt;
    receipt.error = redactCredentials(errorText(error)); await save();
    throw new ShareError('The selected template installation is incomplete. Read its receipt and retry the same original request after resolving: ' + receipt.error, 409);
  }
}
