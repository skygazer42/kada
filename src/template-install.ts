import { createHash } from 'node:crypto';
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

const key = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/), digest = z.string().regex(/^[a-f0-9]{64}$/);
const requestId = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/), uuid = z.string().uuid();
const skillName = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(64);
const planSchema = z.object({
  workspace: z.string().max(8192), requestId, digest,
  agents: z.array(z.object({ key, name: z.string().min(1).max(80), tools: z.array(z.string()).max(128),
    skills: z.array(skillName).max(16).default([]), instructions: z.string().max(16000).optional(), description: z.string().max(1000).optional(),
    memoryScope: z.enum(['shared', 'isolated']).optional(),
  }).strict()).max(32).default([]),
  skills: z.array(z.object({ name: skillName, expectedVersion: digest.optional() }).strict()).max(32).default([]),
  team: z.object({ title: z.string(), members: z.array(key).min(2).max(8) }).strict().optional(),
}).strict();
const refSchema = z.object({ id: uuid, revision: z.number().int().positive(), name: z.string() }).strict();
const skillSchema = z.object({ name: skillName, version: digest }).strict();
const receiptSchema = z.object({
  version: z.literal(1), workspace: z.string(), project: z.string(), requestId, slug: z.string(), digest, fingerprint: digest,
  status: z.enum(['pending', 'complete']), agents: z.record(key, refSchema), skills: z.record(skillName, skillSchema),
  team: z.object({ id: uuid }).strict().optional(), error: z.string().optional(), completedAt: z.number().int().nonnegative().optional(),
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
export async function readTemplateInstall(dataDir: string, workspace: unknown, id: unknown) {
  if (typeof workspace !== 'string' || !isAbsolute(workspace) || workspace.includes('\0') || !requestId.safeParse(id).success) throw new ShareError('Provide the original installation workspace and request ID.');
  const root = await Workspace.open(workspace, { create: false });
  const receipt = await savedReceipt(receiptFile(dataDir, root.root, id as string));
  if (!receipt) throw new ShareError('Template installation not found.', 404);
  return receipt;
}

/** Persona mapping follows OpenMaus package-import.ts; mutations remain native Kada/Pi operations. */
export async function installTemplate(dataDir: string, library: TemplateLibrary, runtime: LocalRuntime, slug: string, input: Record<string, unknown>) {
  const parsed = planSchema.safeParse(input);
  if (!parsed.success || !TEAM_TEMPLATE_SLUG.test(slug)) throw new ShareError('Provide the original template digest, workspace, stable request ID and explicit agent/Skill/team selection.');
  const plan = parsed.data;
  if (!isAbsolute(plan.workspace) || plan.workspace.includes('\0') || !plan.agents.length && !plan.skills.length) throw new ShareError('Choose an existing absolute project and at least one agent or Skill.');
  if (new Set(plan.agents.map(row => row.key)).size !== plan.agents.length || new Set(plan.skills.map(row => row.name)).size !== plan.skills.length ||
    plan.agents.some(row => new Set(row.skills).size !== row.skills.length)) throw new ShareError('Choose each original agent and Skill once.');
  const workspace = await Workspace.open(plan.workspace, { create: false }), project = await assistantProject(workspace.root);
  const fingerprint = hash([slug, { ...plan, workspace: workspace.root }]), file = receiptFile(dataDir, workspace.root, plan.requestId);
  let receipt = await savedReceipt(file);
  if (receipt && receipt.fingerprint !== fingerprint) throw new ShareError('This installation request already has different content.', 409);
  if (receipt && (receipt.workspace !== workspace.root || receipt.project !== project || receipt.requestId !== plan.requestId || receipt.slug !== slug || receipt.digest !== plan.digest)) throw new ShareError('The original installation project or source binding changed.', 409);
  if (receipt?.status === 'complete') return receipt;
  const staging = '.kada/template-imports/' + fingerprint, stage = await workspace.path(staging);
  if (!receipt) await library.export(slug, { workspace: workspace.root, path: staging, digest: plan.digest });
  const snapshot = library.snapshotFolder(stage);
  if (snapshot.digest !== plan.digest) throw new ShareError('The original reviewed template files changed.', 409);
  const pkg = snapshot.document.package, sourceAgents = new Map(pkg.agents.map(agent => [agent.key, agent]));
  const sourceSkills = new Set(pkg.skills?.entries.map(skill => skill.name) ?? []), chosenKeys = new Set(plan.agents.map(agent => agent.key));
  if (plan.agents.some(agent => !sourceAgents.has(agent.key)) || plan.skills.some(skill => !sourceSkills.has(skill.name))) throw new ShareError('Choose agents and Skills actually present in this reviewed package.');
  const title = plan.team ? threadTitle(plan.team.title) : undefined;
  if (plan.team && (new Set(plan.team.members).size !== plan.team.members.length || plan.team.members.some(member => !chosenKeys.has(member)))) throw new ShareError('Choose two to eight distinct selected agents for the team.');
  const skills = new Map<string, { name: string; version: string }>();
  for (const selected of plan.skills) {
    const pin = await runtime.previewSkillImport(workspace.root, join(staging, 'skills', selected.name), selected.expectedVersion);
    if (pin.name !== selected.name) throw new ShareError('The native Skill name does not match the reviewed package selection.');
    skills.set(selected.name, pin);
  }
  const roles = [];
  for (const selected of plan.agents) {
    if (selected.skills.some(name => !skills.has(name))) throw new ShareError('Explicitly select every Skill attached to an imported agent.');
    const source = memberFromAgent(sourceAgents.get(selected.key)!);
    const definition = { workspace: workspace.root, name: selected.name, description: selected.description ?? source.description,
      instructions: selected.instructions ?? source.soul, model: null, tools: selected.tools,
      skills: selected.skills.map(name => skills.get(name)!), ...(selected.memoryScope ? { memoryScope: selected.memoryScope } : {}),
    };
    const request = { requestId: 'template-role-' + hash([workspace.root, plan.requestId, selected.key]), workspace: workspace.root, project };
    const preview = await runtime.assistants.previewCreate(definition, request);
    roles.push({ key: selected.key, definition, request, preview });
  }
  if (new Set(roles.map(row => row.preview.name.trim().normalize('NFC').toLowerCase())).size !== roles.length) throw new ShareError('Choose distinct assistant names in this project.');
  if (library.snapshotFolder(stage).digest !== plan.digest) throw new ShareError('The original reviewed template files changed during preflight.', 409);
  receipt ??= { version: 1, workspace: workspace.root, project, requestId: plan.requestId, slug, digest: plan.digest, fingerprint, status: 'pending', agents: {}, skills: {},
    notInstalled: { agents: pkg.agents.length - plan.agents.length, skills: (pkg.skills?.entries.length ?? 0) - plan.skills.length,
      sourceRooms: pkg.rooms?.length ?? 0, routines: pkg.routines?.length ?? 0, playbooks: pkg.playbooks?.length ?? 0,
      connections: pkg.connections?.length ?? 0, presets: pkg.presets?.length ?? 0,
      appearances: pkg.agents.length, seedMemories: pkg.agents.filter(agent => !!agent.seed).length },
  };
  const save = () => atomicJson(file, receipt);
  await save();
  try {
    for (const selected of plan.skills) {
      const expected = skills.get(selected.name)!;
      const installed = await runtime.importSkill(workspace.root, join(staging, 'skills', selected.name), selected.expectedVersion, expected.version);
      if (installed.name !== expected.name || installed.version !== expected.version) throw new ShareError('The original Skill source changed during installation.', 409);
      const available = (await runtime.skillCatalog(workspace.root)).find(row => row.name === installed.name);
      if (!available?.enabled || !available.versions.includes(installed.version)) throw new ShareError('The installed Skill is disabled, shadowed or unavailable. Review it in the original Skill controls.', 409);
      receipt.skills[selected.name] = installed; await save();
    }
    for (const role of roles) {
      const installed = await runtime.assistants.create(role.definition, role.request), current = await runtime.assistants.get(installed.id);
      if (current.revision !== installed.revision || current.archived) throw new ShareError('An imported assistant changed after this installation started. Its current settings were preserved.', 409);
      receipt.agents[role.key] = { id: installed.id, revision: installed.revision, name: installed.name }; await save();
    }
    if (plan.team) {
      const room = await runtime.createBrowserRoom(workspace.root, { requestId: 'template-team-' + hash([workspace.root, plan.requestId]).slice(0, 64), title,
        members: plan.team.members.map(key => { const role = receipt!.agents[key]!; return { id: role.id, revision: role.revision, workspace: workspace.root }; }),
      });
      receipt.team = { id: room.id }; await save();
    }
    delete receipt.error; receipt.status = 'complete'; receipt.completedAt = Date.now(); await save();
    return receipt;
  } catch (error) {
    receipt.status = 'pending'; delete receipt.completedAt;
    receipt.error = redactCredentials(errorText(error)); await save();
    throw new ShareError('The selected template installation is incomplete. Read its receipt and retry the same original request after resolving: ' + receipt.error, 409);
  }
}
