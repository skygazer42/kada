import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { z } from 'zod';
import type { LocalRuntime } from './runtime.js';
import type { Assistant } from './assistants.js';
import { AssistantError } from './assistants.js';
import type { TemplateLibrary } from './template-library.js';
import { readTemplateInstall, stagePlaybook } from './template-install.js';
import { presetPersona, playbookSkillFiles } from './ports/openmaus-share/native-components.js';
import { pair, partHash } from './ports/openmaus-share/package-parts.js';
import { takesRelease } from './ports/openmaus-share/release-merge.js';
import type { PackageDefinition } from './ports/openmaus-share/package-format.js';
import { ShareError } from './ports/openmaus-share/folder-disk.js';
import { TEAM_TEMPLATE_SLUG } from './ports/openmaus-share/team-templates.js';
import { Workspace } from './workspace.js';
import { atomicJson, errorText, readJson, redactCredentials, SerialQueue } from './util.js';

const digest = z.string().regex(/^[a-f0-9]{64}$/), requestId = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
const key = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/), skillName = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(64);
const pin = z.object({ name: skillName, version: digest }).strict();
const fields = ['name', 'description', 'instructions', 'skills'] as const;
type Field = typeof fields[number];
const textRules = { name: z.string().min(1).max(80), description: z.string().max(1000), instructions: z.string().min(1).max(16000) };
const valuesSchema = z.object({ name: z.string(), description: z.string(), instructions: z.string(), skills: z.array(pin).max(16).optional() }).strict();
const patchSchema = z.object({ ...textRules, skills: z.array(pin).max(16) }).partial().strict(), pairSchema = z.object({ r: digest, w: digest }).strict();
const roleSchema = z.object({ kind: z.enum(['agent', 'preset']), key, id: z.string().uuid(), revision: z.number().int().positive(), values: valuesSchema,
  parts: z.object({ name: pairSchema, description: pairSchema, instructions: pairSchema, skills: pairSchema }).strict(),
  custom: z.array(z.enum(fields)), bindings: z.record(skillName, digest), references: z.object({ skills: z.array(skillName), playbooks: z.array(key) }).strict(),
}).strict();
const skillSchema = z.object({ kind: z.enum(['skill', 'playbook']), key, name: skillName, version: digest, part: pairSchema }).strict();
const sourceSchema = z.object({ slug: z.string().regex(TEAM_TEMPLATE_SLUG), digest, path: z.string(), packageId: z.string(), release: z.string() }).strict();
const snapshotSchema = z.object({ source: sourceSchema, roles: z.record(z.string(), roleSchema), skills: z.record(z.string(), skillSchema), head: digest.nullable() }).strict();
const keptSchema = z.object({ item: z.string(), reason: z.string() }).strict();
const roleStepSchema = z.object({ kind: z.literal('role'), item: z.string(), id: z.string().uuid(), revision: z.number().int().positive(),
  before: valuesSchema, patch: patchSchema, released: valuesSchema, started: z.boolean().optional(),
  done: z.object({ revision: z.number().int().positive(), values: valuesSchema }).strict().optional(),
}).strict();
const skillStepSchema = z.object({ kind: z.literal('skill'), item: z.string(), name: skillName, beforeVersion: digest, version: digest,
  sourcePath: z.string().optional(), disabled: z.boolean(), started: z.boolean().optional(), done: pin.optional(),
}).strict();
const stepSchema = z.discriminatedUnion('kind', [roleStepSchema, skillStepSchema]);
const draftSchema = z.object({ direction: z.enum(['upgrade', 'rollback']), before: snapshotSchema, next: snapshotSchema,
  steps: z.array(stepSchema), kept: z.array(keptSchema), revision: z.number().int().positive() }).strict();
const targetSchema = z.object({ direction: z.enum(['upgrade', 'rollback']), slug: z.string().regex(TEAM_TEMPLATE_SLUG).optional(), digest: digest.optional(),
  force: z.array(z.string().regex(/^(?:agent|preset):[a-z0-9][a-z0-9_-]{0,63}:(?:name|description|instructions|skills)$/)).max(256).default([]) }).strict();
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
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const clone = <T>(value: T): T => structuredClone(value);
const roleValues = (role: Pick<Assistant, 'name' | 'description' | 'instructions' | 'skills'>): Values => ({ name: role.name, description: role.description, instructions: role.instructions,
  ...(role.skills === undefined ? {} : { skills: clone(role.skills) }) });
function persona(pkg: PackageDefinition, role: Pick<Role, 'kind' | 'key'>) {
  if (role.kind === 'agent') {
    const source = pkg.agents.find(row => row.key === role.key);
    return source && { name: source.name.trim().normalize('NFC'), description: (source.description ?? '').trim(), instructions: source.soul ?? '',
      references: { skills: source.skills ?? [], playbooks: source.playbooks ?? [] } };
  }
  const preset = pkg.presets?.find(row => row.key === role.key); if (!preset) return;
  const source = presetPersona(preset);
  return { name: source.name.trim().normalize('NFC'), description: source.description.trim(), instructions: source.soul ?? '', references: { skills: source.skills, playbooks: source.playbooks } };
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
  private async context(workspace: string, installation: string) {
    const root = await Workspace.open(workspace, { create: false }), receipt = await readTemplateInstall(this.dataDir, root.root, installation);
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
          const roots = new Map(Object.values(snapshot.skills).map(row => [row.name, row.version]));
          snapshot.roles[kind + ':' + key] = { kind, key, id: ref.id, revision: ref.revision, values,
            parts: { name: pair(released.name, values.name), description: pair(released.description, values.description), instructions: pair(released.instructions, values.instructions), skills: pair(values.skills, values.skills) },
            custom, bindings: known ? Object.fromEntries((values.skills ?? []).filter(pin => roots.get(pin.name) === pin.version).map(pin => [pin.name, pin.version])) : {}, references: released.references };
        }
      }
      state = { version: 1, workspace: root.root, installationRequestId: installation, installationFingerprint: receipt.fingerprint, revision: 1, snapshot, operations: [] };
    }
    return { root, receipt, state, file };
  }
  private target(input: unknown) {
    const parsed = targetSchema.safeParse(input);
    if (!parsed.success || parsed.data.direction === 'upgrade' && (!parsed.data.slug || !parsed.data.digest) || parsed.data.direction === 'rollback' && (parsed.data.slug !== undefined || parsed.data.digest !== undefined)) throw new ShareError('Choose upgrade with its exact source digest, or rollback of the current version operation.');
    if (new Set(parsed.data.force).size !== parsed.data.force.length) throw new ShareError('Choose each field conflict once.');
    return parsed.data;
  }
  private force(snapshot: Snapshot, target: Target) {
    for (const value of target.force) if (!snapshot.roles[value.slice(0, value.lastIndexOf(':'))]) throw new ShareError('Choose conflict fields from this original installation.');
    return new Set(target.force);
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
        const managed = roots.get(name)!; nextPins.push({ name, version: managed.version }); bindings[name] = managed.version;
      }
      if (partHash(nextPins) !== partHash(values.skills ?? [])) {
        if (nextPins.length > 16) kept.push({ item: item + ':skills', reason: 'The new bindings exceed the native Skill limit; current bindings are retained.' });
        else { patch.skills = nextPins; nextRole.bindings = bindings; nextRole.parts.skills = pair(nextPins, nextPins); if (pinForce) nextRole.custom = nextRole.custom.filter(field => field !== 'skills'); }
      }
      const referenced = [...released.references.skills.map(key => 'skill:' + key), ...released.references.playbooks.map(key => 'playbook:' + key)];
      for (const dependency of referenced) if (!next.skills[dependency]) kept.push({ item: item + ':' + dependency, reason: 'This new source dependency was not part of the original selected installation.' });
      nextRole.references = released.references;
      if (Object.keys(patch).length) steps.push({ kind: 'role', item, id: role.id, revision: current.revision, before: values, patch, released: { ...values, ...patch } });
    }
    return draftSchema.parse({ direction: 'upgrade', before, next, steps, kept, revision: state.revision });
  }
  private async rollback(context: Awaited<ReturnType<TemplateVersions['context']>>, target: Target): Promise<Draft> {
    const { state } = context, before = clone(state.snapshot), next = clone(before), steps: Draft['steps'] = [], kept: Draft['kept'] = [], forced = this.force(before, target);
    const previous = state.operations.find(row => row.id === before.head);
    if (!previous || previous.status === 'pending') throw new ShareError('There is no completed or cancelled current version operation to roll back.', 409);
    next.source = clone(previous.before.source);
    for (const [item, role] of Object.entries(next.roles)) if (previous.before.roles[item]) role.references = clone(previous.before.roles[item]!.references);
    for (const step of previous.steps) {
      if (!step.done) { if (step.started) kept.push({ item: step.item, reason: 'The previous action has an unknown outcome; its current native state is retained.' }); continue; }
      if (step.kind === 'skill') {
        const head = await this.runtime.managedSkillHead(step.name), original = previous.before.skills[step.item];
        if (!original) throw new ShareError('The original Skill rollback snapshot is missing.', 409);
        if (!head || head.version !== step.version) { kept.push({ item: step.item, reason: 'The managed Skill head changed after this version operation.' }); continue; }
        if (head.version !== original.version) steps.push({ kind: 'skill', item: step.item, name: step.name, beforeVersion: head.version, version: original.version, disabled: head.disabled });
        next.skills[step.item] = clone(original); continue;
      }
      const role = before.roles[step.item]!, original = previous.before.roles[step.item]!;
      const current = await this.currentRole(role, context.receipt.project);
      if (!current || current.archived) { kept.push({ item: step.item, reason: 'The current native assistant is missing or archived.' }); continue; }
      const values = roleValues(current), patch: z.output<typeof patchSchema> = {};
      for (const field of fields) if (Object.hasOwn(step.patch, field)) {
        if (!forced.has(step.item + ':' + field) && partHash(values[field]) !== partHash(step.done.values[field])) { kept.push({ item: step.item + ':' + field, reason: 'The field changed after this version operation; the local value is retained.' }); continue; }
        if (field === 'skills') patch.skills = step.before.skills ?? [];
        else patch[field] = step.before[field];
        next.roles[step.item]!.parts[field] = clone(original.parts[field]);
        next.roles[step.item]!.custom = next.roles[step.item]!.custom.filter(value => value !== field);
        if (original.custom.includes(field) && !next.roles[step.item]!.custom.includes(field)) next.roles[step.item]!.custom.push(field);
        if (field === 'skills') next.roles[step.item]!.bindings = clone(original.bindings);
      }
      if (Object.keys(patch).length) steps.push({ kind: 'role', item: step.item, id: role.id, revision: current.revision, before: values, patch, released: { ...values, ...patch } });
    }
    return draftSchema.parse({ direction: 'rollback', before, next, steps, kept, revision: state.revision });
  }
  private build(context: Awaited<ReturnType<TemplateVersions['context']>>, target: Target) { return target.direction === 'upgrade' ? this.upgrade(context, target) : this.rollback(context, target); }
  preview(workspace: string, installation: string, input: unknown) {
    const target = this.target(input);
    return this.changes.run(async () => {
      const context = await this.context(workspace, installation);
      if (context.state.pending) throw new ShareError('Resume or explicitly cancel the original pending version operation first: ' + context.state.pending, 409);
      const draft = await this.build(context, target);
      return { workspace: context.root.root, installationRequestId: installation, scope: 'roles-and-skills', revision: draft.revision, previewDigest: hash(draft),
        source: draft.next.source, changes: draft.steps, kept: draft.kept, target };
    });
  }
  apply(workspace: string, installation: string, input: unknown) {
    const parsed = applySchema.safeParse(input); if (!parsed.success) throw new ShareError('Provide the original reviewed version plan, state revision and stable request ID.');
    const value = parsed.data, target = this.target({ direction: value.direction, slug: value.slug, digest: value.digest, force: value.force });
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
          if (step.kind === 'skill') {
            if (step.sourcePath) await this.runtime.importSkill(root.root, step.sourcePath, step.beforeVersion, step.version);
            step.done = await this.runtime.selectManagedSkillVersion({ name: step.name, version: step.version }, step.beforeVersion);
          } else {
            const result = await this.runtime.assistants.update(step.id, { revision: step.revision, ...step.patch }, {
              workspace: root.root, project: context.receipt.project, requestId: 'template-version-' + hash([id, step.item]),
            });
            step.done = { revision: result.revision, values: roleValues(result) };
            const role = operation.next.roles[step.item]!;
            role.revision = result.revision; role.values = step.done.values;
            if (operation.direction === 'upgrade') for (const field of fields) if (Object.hasOwn(step.patch, field)) role.parts[field] = pair(step.released[field], step.done.values[field]);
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
      return { workspace: state.workspace, installationRequestId: installation, scope: 'roles-and-skills', revision: state.revision, source: state.snapshot.source, head: state.snapshot.head,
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
      for (const step of done) if (step.kind === 'skill') partial.skills[step.item] = clone(operation.next.skills[step.item]!); else partial.roles[step.item] = clone(operation.next.roles[step.item]!);
      partial.head = operation.id; state.snapshot = partial; state.revision++; delete state.pending;
      operation.status = 'cancelled'; operation.completedAt = Date.now(); operation.after = clone(partial); await atomicJson(file, state);
      return publicOperation(operation);
    });
  }
}
