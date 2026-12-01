import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { z } from 'zod';
import type { LocalRuntime } from './runtime.js';
import type { TemplateLibrary } from './template-library.js';
import { templateInstallPlanSchema, type TemplateMutationAccess } from './template-install.js';
import { resolveTemplateSelection, templatePlanSelection, templateSelectionSchema } from './ports/openmaus-share/install-selection.js';
import { ShareError } from './ports/openmaus-share/folder-disk.js';
import { TEAM_TEMPLATE_SLUG } from './ports/openmaus-share/team-templates.js';
import { atomicJson, errorText, readJson, redactCredentials, SerialQueue } from './util.js';
import { Workspace } from './workspace.js';

// OpenMaus package-import.ts/org-library.ts bind selected components to a reviewed release; pairing and one-time host approval are Kada adapters.
const digest = z.string().regex(/^[a-f0-9]{64}$/), requestId = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
const peerId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/), uuid = z.string().uuid();
const requesterSchema = z.object({ accountId: peerId, deviceId: peerId, pairingId: digest, tokenHash: digest }).strict();
export type TemplateRequester = z.output<typeof requesterSchema>;
export type TemplateRequestAccess = <T>(peer: TemplateRequester, slug: string, digest: string | undefined,
  work: (source: Awaited<ReturnType<TemplateLibrary['read']>>) => Promise<T>) => Promise<T>;
const resultSchema = z.object({
  assistants: z.array(z.object({ id: uuid, revision: z.number().int().positive(), name: z.string(), kind: z.enum(['agent', 'preset']) }).strict()),
  skills: z.array(z.object({ name: z.string(), version: digest }).strict()), rooms: z.array(z.object({ id: uuid }).strict()),
  routines: z.array(z.object({ id: z.string(), name: z.string(), status: z.string() }).strict()),
  connections: z.array(z.object({ id: z.string(), enabled: z.boolean() }).strict()), notInstalled: z.record(z.string(), z.number().int().nonnegative()),
}).strict();
const rowSchema = z.object({
  id: digest, requestId, fingerprint: digest, peer: requesterSchema, slug: z.string().regex(TEAM_TEMPLATE_SLUG), digest,
  name: z.string(), release: z.string(), selection: templateSelectionSchema, revision: z.number().int().positive(),
  status: z.enum(['pending', 'approved', 'installed', 'declined', 'cancelled']), createdAt: z.number().int(), updatedAt: z.number().int(),
  decision: z.object({ action: z.enum(['approve', 'decline', 'cancel']), requestId, revision: z.number().int().positive(), fingerprint: digest, at: z.number().int() }).strict().optional(),
  approvedPlan: templateInstallPlanSchema.optional(), result: resultSchema.optional(), error: z.string().optional(),
}).strict();
type Request = z.output<typeof rowSchema>;
const storeSchema = z.object({ version: z.literal(1), requests: z.array(rowSchema).max(200) }).strict();
const submitSchema = z.object({ requestId, digest, selection: templateSelectionSchema }).strict();
const decisionBase = z.object({ revision: z.number().int().positive(), requestId });
const decisionSchema = z.discriminatedUnion('action', [
  decisionBase.extend({ action: z.literal('approve'), plan: templateInstallPlanSchema.omit({ workspace: true, requestId: true, digest: true }) }).strict(),
  decisionBase.extend({ action: z.literal('decline') }).strict(),
]);
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const samePeer = (a: TemplateRequester, b: TemplateRequester) => a.accountId === b.accountId && a.deviceId === b.deviceId && a.pairingId === b.pairingId && a.tokenHash === b.tokenHash;
function summary(row: Request) {
  return { id: row.id, requestId: row.requestId, slug: row.slug, digest: row.digest, name: row.name, release: row.release,
    selection: row.selection, revision: row.revision, status: row.status, createdAt: row.createdAt, updatedAt: row.updatedAt,
    ...(row.decision?.action==='cancel'?{cancelReceipt:{requestId:row.decision.requestId,revision:row.decision.revision}}:{}),
    ...(row.result ? { result: row.result } : {}), ...(row.error ? { error: '安装尚未完成，请宿主处理并按原请求继续。' } : {}) };
}
function ownerSummary(row: Request) {
  return { ...summary(row), peer: { accountId: row.peer.accountId, deviceId: row.peer.deviceId, pairingId: row.peer.pairingId },
    ...(row.error ? { error: row.error } : {}), ...(row.approvedPlan ? { approvedPlan: row.approvedPlan } : {}),
    ...(row.decision ? { decision: { action: row.decision.action, requestId: row.decision.requestId, revision: row.decision.revision, at: row.decision.at } } : {}) };
}

/** Only installation intent and original native receipts live here; no Agent, scheduler or automatic retry. */
export class TemplateInstallRequests {
  private readonly changes = new SerialQueue();
  private readonly file: string;
  constructor(dataDir: string, private readonly templates: TemplateLibrary, private readonly runtime: LocalRuntime, private readonly access: TemplateRequestAccess) {
    this.file = join(dataDir, 'template-library', 'install-requests.json');
  }
  private async load() {
    const raw = await readJson<unknown>(this.file).catch(error => { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; });
    if (raw === undefined) return { version: 1 as const, requests: [] as Request[] };
    const parsed = storeSchema.safeParse(raw);
    if (!parsed.success || parsed.data.requests.some(row => ['approved', 'installed'].includes(row.status) && (!row.approvedPlan || row.decision?.action !== 'approve') || row.status === 'installed' && !row.result)) throw new ShareError('The original template installation request file is invalid.', 409);
    return parsed.data;
  }
  private find(rows: Request[], id: string) {
    if (!digest.safeParse(id).success) throw new ShareError('Provide the original installation request ID.');
    const row = rows.find(row => row.id === id); if (!row) throw new ShareError('Template installation request not found.', 404);
    return row;
  }
  submit(peer: TemplateRequester, slug: string, input: unknown) {
    const parsed = submitSchema.safeParse(input);
    if (!requesterSchema.safeParse(peer).success || !TEAM_TEMPLATE_SLUG.test(slug) || !parsed.success) throw new ShareError('Choose the shared template, original digest, stable request ID and source components.');
    return this.changes.run(() => this.access(peer, slug, parsed.data.digest, async source => {
      const selection = resolveTemplateSelection(source.document.package, parsed.data.selection), id = hash([peer, parsed.data.requestId]);
      const fingerprint = hash([slug, parsed.data.digest, selection]), state = await this.load(), previous = state.requests.find(row => row.id === id);
      if (previous) { if (previous.fingerprint !== fingerprint) throw new ShareError('This original installation request already has different content.', 409); return summary(previous); }
      if (state.requests.length >= 200) throw new ShareError('This host installation request history is full; existing requests were preserved.', 409);
      const now = Date.now(), row: Request = { id, requestId: parsed.data.requestId, fingerprint, peer: { ...peer }, slug, digest: parsed.data.digest,
        name: source.name, release: source.release, selection, revision: 1, status: 'pending', createdAt: now, updatedAt: now };
      state.requests.push(row); await atomicJson(this.file, state); return summary(row);
    }));
  }
  async listFor(peer: TemplateRequester) {
    const rows = await this.changes.run(async () => (await this.load()).requests.filter(row => samePeer(row.peer, peer)));
    const visible = [];
    for (const row of rows) {
      try { visible.push(await this.access(peer, row.slug, undefined, async () => summary(row))); }
      catch (error) { if (!(error instanceof ShareError) || ![403, 404].includes(error.status)) throw error; }
    }
    return visible.sort((a, b) => b.createdAt - a.createdAt);
  }
  async readFor(peer: TemplateRequester, id: string) {
    const row = await this.changes.run(async () => this.find((await this.load()).requests, id));
    if (!samePeer(row.peer, peer)) throw new ShareError('Template installation request not found.', 404);
    return this.access(peer, row.slug, undefined, async () => summary(row));
  }
  cancel(peer: TemplateRequester, id: string, input: unknown) {
    const parsed = decisionBase.strict().safeParse(input);
    if (!parsed.success) throw new ShareError('Provide the original request revision and stable cancellation ID.');
    return this.changes.run(async () => {
      const state = await this.load(), row = this.find(state.requests, id);
      if (!samePeer(row.peer, peer)) throw new ShareError('Template installation request not found.', 404);
      return this.access(peer, row.slug, undefined, async () => {
        const fingerprint = hash(parsed.data);
        if (row.decision?.action === 'cancel' && row.decision.requestId === parsed.data.requestId && row.decision.fingerprint === fingerprint) return summary(row);
        if (row.status !== 'pending' || row.revision !== parsed.data.revision) throw new ShareError('Only this original pending installation request can be cancelled.', 409);
        row.status = 'cancelled'; row.revision++; row.updatedAt = Date.now(); row.decision = { action: 'cancel', requestId: parsed.data.requestId, revision: parsed.data.revision, fingerprint, at: row.updatedAt };
        await atomicJson(this.file, state); return summary(row);
      });
    });
  }
  async list(workspace: string) {
    const root = (await Workspace.open(workspace, { create: false })).root;
    return this.changes.run(async () => (await this.load()).requests.filter(row => !row.approvedPlan || row.approvedPlan.workspace === root).sort((a, b) => b.createdAt - a.createdAt).map(ownerSummary));
  }
  async read(workspace: string, id: string) {
    const root = (await Workspace.open(workspace, { create: false })).root;
    const row = await this.changes.run(async () => this.find((await this.load()).requests, id));
    if (row.approvedPlan && row.approvedPlan.workspace !== root) throw new ShareError('This installation belongs to another original project.', 404);
    const source = await this.templates.read(row.slug).catch(error => { if (!(error instanceof ShareError) || error.status !== 404) throw error; });
    return { workspace: root, request: ownerSummary(row), source: source?.digest === row.digest ? source : null, sourceChanged: source?.digest !== row.digest };
  }
  decide(workspace: string, id: string, input: unknown) {
    const parsed = decisionSchema.safeParse(input);
    if (!parsed.success) throw new ShareError('Provide the original request revision, decision ID and explicit native installation settings.');
    return this.changes.run(async () => {
      const root = (await Workspace.open(workspace, { create: false })).root, state = await this.load(), row = this.find(state.requests, id);
      const value = parsed.data, fingerprint = hash([root, value]);
      if (row.decision && (row.decision.requestId !== value.requestId || row.decision.fingerprint !== fingerprint)) throw new ShareError('This original request already has a different decision or approved plan.', 409);
      if (row.decision && row.status !== 'approved') return ownerSummary(row);
      if (!row.decision) {
        if (row.status !== 'pending' || row.revision !== value.revision) throw new ShareError('The pending installation request changed. Read it again.', 409);
        if (value.action === 'decline') {
          row.status = 'declined'; row.revision++; row.updatedAt = Date.now(); row.decision = { action: value.action, requestId: value.requestId, revision: value.revision, fingerprint, at: row.updatedAt };
          await atomicJson(this.file, state); return ownerSummary(row);
        }
        const plan = templateInstallPlanSchema.parse({ ...value.plan, workspace: root, requestId: 'remote-template-' + row.id, digest: row.digest });
        if (JSON.stringify(templatePlanSelection(plan)) !== JSON.stringify(row.selection)) throw new ShareError('The approved plan must contain exactly the requested source components and their dependencies.');
        await this.access(row.peer, row.slug, row.digest, async () => true);
        row.approvedPlan = plan; row.status = 'approved'; row.revision++; row.updatedAt = Date.now();
        row.decision = { action: value.action, requestId: value.requestId, revision: value.revision, fingerprint, at: row.updatedAt }; await atomicJson(this.file, state);
      }
      const apply: TemplateMutationAccess = work => this.access(row.peer, row.slug, row.digest, () => work());
      try {
        await apply(async () => true);
        const receipt = await this.templates.install(row.slug, row.approvedPlan!, this.runtime, apply);
        row.result = {
          assistants: [...Object.values(receipt.agents).map(ref => ({ ...ref, kind: 'agent' as const })), ...Object.values(receipt.presets ?? {}).map(ref => ({ ...ref, kind: 'preset' as const }))],
          skills: [...Object.values(receipt.skills), ...Object.values(receipt.playbooks ?? {})],
          rooms: [...(receipt.team ? [receipt.team] : []), ...Object.values(receipt.rooms ?? {}).map(({ id }) => ({ id }))],
          routines: Object.values(receipt.routines ?? {}).map(({ id, name, status }) => ({ id, name, status })),
          connections: Object.values(receipt.connections ?? {}).map(({ id, enabled }) => ({ id, enabled })), notInstalled: receipt.notInstalled,
        };
        row.status = 'installed'; row.revision++; row.updatedAt = Date.now(); delete row.error; await atomicJson(this.file, state);
        return ownerSummary(row);
      } catch (error) {
        row.error = redactCredentials(errorText(error)); row.updatedAt = Date.now(); await atomicJson(this.file, state);
        throw new ShareError('The approved installation is incomplete. Preserve its original plan and retry after resolving: ' + row.error, 409);
      }
    });
  }
}
