import { createHmac, randomBytes } from 'node:crypto';
import { isAbsolute, join } from 'node:path';
import { z } from 'zod';
import { atomicJson, readJson, SerialQueue } from './util.js';
import { WindowsCredentialProtection, type ProtectedCredentialFile } from './windows-credential-protection.js';
import { LOGIN_FIELD_MAX, loginPageCheck } from './ports/saved-login-origin.js';
import { browserProfilePattern } from './config.js';
import { BitwardenLoginProvider, bitwardenLoginReferenceSchema } from './ports/bitwarden-logins.js';

const name = z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/), digest = z.string().regex(/^[a-f0-9]{64}$/);
const requestId = z.string().regex(/^[A-Za-z0-9_-]{1,120}$/), revision = z.number().int().nonnegative();
const profile = z.string().regex(browserProfilePattern).nullable();
const field = z.string().max(LOGIN_FIELD_MAX).refine(value => !/[\0\r\n]/.test(value) && Buffer.from(value, 'utf8').toString('utf8') === value);
const metadataSchema = z.object({ name, origin: z.string(), browserProfile: profile, revision: revision.min(1), updatedAt: z.number().int().nonnegative(), external: bitwardenLoginReferenceSchema.optional() }).strict();
export type BrowserLogin = z.output<typeof metadataSchema>;
const questionId=z.string().regex(/^\d{1,20}$/),workId=z.string().min(1).max(120),conversationId=z.number().int().nonnegative();
export const browserLoginTargetSchema=z.discriminatedUnion('kind',[
  z.object({kind:z.literal('root'),questionId}).strict(),z.object({kind:z.literal('assistant'),workId,questionId}).strict(),z.object({kind:z.literal('room'),turnId:workId,questionId}).strict(),
]);
export type BrowserLoginTarget=z.output<typeof browserLoginTargetSchema>;
const fillScopeSchema=z.discriminatedUnion('kind',[
  z.object({kind:z.literal('assistant'),workId,conversationId}).strict(),z.object({kind:z.literal('room'),turnId:workId,stage:z.number().int().nonnegative(),conversationId}).strict(),
]);
const recordSchema = metadataSchema.extend({ project: z.string(), username: field.optional(), password: field.min(1).optional(), deleted: z.literal(true).optional() }).strict();
const bindingSchema = z.object({ taskId: z.string().uuid(), questionId: z.string().regex(/^\d{1,20}$/), browserDriver: digest,
  browserSession: z.string().regex(/^[A-Za-z0-9_-]{1,80}$/), browserProfile: profile, origin: z.string(),scope:fillScopeSchema.optional() }).strict();
export type BrowserLoginBinding = z.output<typeof bindingSchema>;
const fillSchema = z.object({ name, revision: revision.min(1), requestId }).strict();
export const browserLoginSaveSchema = z.object({ name, origin: z.string(), browserProfile: profile, username: field, password: field.min(1), expectedRevision: revision, requestId }).strict();
export const browserLoginLinkSchema = browserLoginSaveSchema.omit({ username: true, password: true }).extend({ external: bitwardenLoginReferenceSchema }).strict();
const linkedCredentialsSchema = browserLoginSaveSchema.pick({ username: true, password: true });
const fillResultSchema = z.object({ requestId, name, revision: revision.min(1), taskId: z.string().uuid(), questionId: z.string(),
  state: z.enum(['unknown', 'submitted', 'refused']), text: z.string(),scope:fillScopeSchema.optional() }).strict();
const storeSchema = z.object({ kind: z.literal('kada-browser-logins'), version: z.literal(1), salt: digest, items: z.array(recordSchema).max(256),
  operations: z.array(z.object({ project: z.string(), requestId, digest, result: metadataSchema }).strict()),
  fills: z.array(z.object({ project: z.string(), requestId, digest, result: fillResultSchema }).strict()),
}).strict();
type Saved = z.output<typeof storeSchema>;
export class BrowserLoginError extends Error { constructor(readonly status: number, message: string) { super(message); } }
function loginOrigin(value: string) {
  const url = URL.parse(value);
  if (!url || !loginPageCheck(value).ok || url.username || url.password || url.pathname !== '/' || url.search || url.hash || value.includes('\\')) throw new BrowserLoginError(400, 'Provide one exact HTTPS origin, or HTTP loopback for a local test.');
  return url.origin;
}
function projectKey(project: string) { if (!isAbsolute(project) || project.includes('\0')) throw new BrowserLoginError(400, 'Provide the original login project.'); }
function metadata(item: BrowserLogin): BrowserLogin { return { name: item.name, origin: item.origin, browserProfile: item.browserProfile, revision: item.revision, updatedAt: item.updatedAt, ...(item.external ? { external: item.external } : {}) }; }

/** The owner saves local secrets or external references; callers receive metadata and status only. */
export class BrowserLogins {
  // OpenMausBot@3aec210054cdbafec0701100796335f0de1a5b8e provider port; keep Kada's protected store and durable receipts.
  readonly linked = new BitwardenLoginProvider();
  private changes = new SerialQueue();
  private protection = new WindowsCredentialProtection('kada/browser-logins/v1');
  private path: string;
  constructor(dataDir: string) { this.path = join(dataDir, 'browser-logins', 'items.json'); }
  private async load(): Promise<Saved> {
    const file = await readJson<ProtectedCredentialFile>(this.path).catch(error => { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; });
    if (file === undefined) return { kind: 'kada-browser-logins', version: 1, salt: randomBytes(32).toString('hex'), items: [], operations: [], fills: [] };
    try {
      const saved = storeSchema.parse(JSON.parse(await this.protection.open(file)));
      for (const item of saved.items) {
        projectKey(item.project);
        if (loginOrigin(item.origin) !== item.origin || (item.external ? item.username !== undefined || item.password !== undefined : !item.deleted && (item.username === undefined || item.password === undefined))) throw new Error('Invalid login record.');
      }
      if (new Set(saved.items.map(item => JSON.stringify([item.project, item.name]))).size !== saved.items.length) throw new Error('Duplicate login identity.');
      return saved;
    } catch { throw new BrowserLoginError(409, 'The protected login store could not be opened. It was not changed.'); }
  }
  private async persist(saved: Saved) {
    if (process.platform !== 'win32') throw new BrowserLoginError(501, 'Browser login storage requires the configured Windows user protection backend.');
    await atomicJson(this.path, await this.protection.seal(JSON.stringify(saved)));
  }
  list(project: string) {
    projectKey(project); return this.changes.run(async () => (await this.load()).items.filter(item => item.project === project && !item.deleted).map(metadata));
  }
  save(project: string, input: unknown) {
    projectKey(project); const parsed = browserLoginSaveSchema.safeParse(input);
    if (!parsed.success) throw new BrowserLoginError(400, 'Provide exact login metadata, profile, revision and protected username/password input.');
    const value = { ...parsed.data, origin: loginOrigin(parsed.data.origin) };
    return this.changes.run(async () => {
      const saved = await this.load(), hash = createHmac('sha256', saved.salt).update(JSON.stringify([project, value])).digest('hex');
      const receipt = saved.operations.find(row => row.project === project && row.requestId === value.requestId);
      if (receipt) { if (receipt.digest !== hash) throw new BrowserLoginError(409, 'This login save request already has different content.'); return receipt.result; }
      const index = saved.items.findIndex(item => item.project === project && item.name === value.name), previous = saved.items[index];
      if ((previous?.revision ?? 0) !== value.expectedRevision) throw new BrowserLoginError(409, 'The saved login changed. Read its current revision before replacing it.');
      const next = { project, name: value.name, origin: value.origin, browserProfile: value.browserProfile, username: value.username, password: value.password,
        revision: value.expectedRevision + 1, updatedAt: Date.now() };
      if (index < 0) saved.items.push(next); else saved.items[index] = next;
      saved.operations.push({ project, requestId: value.requestId, digest: hash, result: metadata(next) });
      await this.persist(saved); return metadata(next);
    });
  }
  link(project: string, input: unknown) {
    projectKey(project); const parsed = browserLoginLinkSchema.safeParse(input);
    if (!parsed.success) throw new BrowserLoginError(400, 'Provide exact login metadata, profile, revision and an external login reference.');
    const value = { ...parsed.data, origin: loginOrigin(parsed.data.origin) };
    return this.changes.run(async () => {
      const saved = await this.load(), hash = createHmac('sha256', saved.salt).update(JSON.stringify([project, value])).digest('hex');
      const receipt = saved.operations.find(row => row.project === project && row.requestId === value.requestId);
      if (receipt) { if (receipt.digest !== hash) throw new BrowserLoginError(409, 'This login save request already has different content.'); return receipt.result; }
      const index = saved.items.findIndex(item => item.project === project && item.name === value.name), previous = saved.items[index];
      if ((previous?.revision ?? 0) !== value.expectedRevision) throw new BrowserLoginError(409, 'The saved login changed. Read its current revision before replacing it.');
      let available: Awaited<ReturnType<BitwardenLoginProvider['list']>>;
      try { available = await this.linked.list(); }
      catch { throw new BrowserLoginError(409, 'The external login manager could not provide this connected account. Reconnect the original account before linking.'); }
      const external = value.external;
      const entry = available.find(row => row.reference.provider === external.provider && row.reference.itemId === external.itemId && row.reference.accountId === external.accountId && row.reference.server === external.server);
      if (!entry || !entry.origins.includes(value.origin)) throw new BrowserLoginError(409, 'The external login reference, connected account or exact origin does not match.');
      const next = { project, name: value.name, origin: value.origin, browserProfile: value.browserProfile, external,
        revision: value.expectedRevision + 1, updatedAt: Date.now() };
      if (index < 0) saved.items.push(next); else saved.items[index] = next;
      saved.operations.push({ project, requestId: value.requestId, digest: hash, result: metadata(next) });
      await this.persist(saved); return metadata(next);
    });
  }
  remove(project: string, input: unknown) {
    projectKey(project); const parsed = z.object({ name, revision: revision.min(1) }).strict().safeParse(input);
    if (!parsed.success) throw new BrowserLoginError(400, 'Provide the saved login name and current revision.');
    return this.changes.run(async () => {
      const saved = await this.load(), item = saved.items.find(row => row.project === project && row.name === parsed.data.name);
      if (!item) throw new BrowserLoginError(404, 'Saved login not found in this project.');
      if (item.revision !== parsed.data.revision) throw new BrowserLoginError(409, 'The saved login changed.');
      delete item.username; delete item.password; delete item.external; item.deleted = true; item.revision++; item.updatedAt = Date.now();
      await this.persist(saved); return { removed: true, revision: item.revision };
    });
  }
  receipt(project: string, id: string) {
    projectKey(project);
    if (!requestId.safeParse(id).success) throw new BrowserLoginError(400, 'Provide the original fill request ID.');
    return this.changes.run(async () => {
      const receipt = (await this.load()).fills.find(row => row.project === project && row.requestId === id);
      if (!receipt) throw new BrowserLoginError(404, 'Saved login fill receipt not found in this project.');
      return receipt.result;
    });
  }
  operation(project:string,id:string){projectKey(project);if(!requestId.safeParse(id).success)throw new BrowserLoginError(400,'Provide the original protected save request ID.');return this.changes.run(async()=>({result:(await this.load()).operations.find(row=>row.project===project&&row.requestId===id)?.result??null}));}
  targetReceipt(taskId:string,target:BrowserLoginTarget,id:string){
    if(!z.string().uuid().safeParse(taskId).success||!browserLoginTargetSchema.safeParse(target).success||!requestId.safeParse(id).success)throw new BrowserLoginError(400,'Choose the exact original task, target and fill request.');
    return this.changes.run(async()=>{const rows=(await this.load()).fills.filter(row=>{const result=row.result,scope=result.scope;return row.requestId===id&&result.taskId===taskId&&result.questionId===target.questionId&&
      (target.kind==='root'?!scope:target.kind==='assistant'?scope?.kind==='assistant'&&scope.workId===target.workId:scope?.kind==='room'&&scope.turnId===target.turnId);});
      if(rows.length!==1)throw new BrowserLoginError(rows.length?409:404,'The original target fill receipt is missing or ambiguous. No replacement was sent.');return rows[0]!.result;});
  }
  fill(project: string, input: unknown, binding: BrowserLoginBinding,
    perform: (value: { origin: string; username: string; password: string; operationId: string }) => Promise<{ ok: boolean }>) {
    projectKey(project); const parsed = fillSchema.safeParse(input);
    if (!parsed.success || !bindingSchema.safeParse(binding).success) throw new BrowserLoginError(400, 'Provide the displayed login revision and original sign-in request.');
    const value = parsed.data;
    return this.changes.run(async () => {
      const saved = await this.load(), hash = createHmac('sha256', saved.salt).update(JSON.stringify([project, value, binding])).digest('hex');
      const prior = saved.fills.find(row => row.project === project && row.requestId === value.requestId);
      if (prior) { if (prior.digest !== hash) throw new BrowserLoginError(409, 'This login fill request already has different content.'); return prior.result; }
      const item = saved.items.find(row => row.project === project && row.name === value.name && !row.deleted);
      if (!item || item.revision !== value.revision || item.origin !== binding.origin || item.browserProfile !== binding.browserProfile) throw new BrowserLoginError(409, 'The current login, original browser profile or exact origin does not match.');
      const result: z.output<typeof fillResultSchema> = { name: item.name, revision: item.revision, requestId: value.requestId,
        taskId: binding.taskId, questionId: binding.questionId,...(binding.scope?{scope:binding.scope}:{}), state: 'unknown', text: 'Fill outcome is unresolved. Inspect the original browser; this request will not be sent again.' };
      saved.fills.push({ project, requestId: value.requestId, digest: hash, result }); await this.persist(saved);
      let credentials: { username: string; password: string };
      if (item.external) {
        try { credentials = linkedCredentialsSchema.parse(await this.linked.read(item.external, item.origin)); }
        catch {
          result.state = 'refused'; result.text = 'The external login manager refused this login before browser submission. Reconnect the original account and use the original sign-in controls.';
          await this.persist(saved); return result;
        }
      } else credentials = { username: item.username!, password: item.password! };
      try {
        const outcome = await perform({ origin: item.origin, ...credentials, operationId: hash });
        result.state = outcome.ok ? 'submitted' : 'refused';
        result.text = outcome.ok ? 'Saved login submitted. Verify the browser and finish the original sign-in handoff.' : 'The browser refused this saved login before submission. Use the original sign-in controls.';
      } catch { /* The durable unknown receipt prevents retrying an ambiguous browser action. */ }
      await this.persist(saved); return result;
    });
  }
}
