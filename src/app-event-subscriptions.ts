import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { z } from 'zod';
import { appEventBrokerConfig,appEventComposioConfig, eventWebhookPath, type AppEventBrokerConfig,type AppEventComposioConfig } from './config.js';
import type { LocalRoutines, Routine } from './routines.js';
import { selectedWebhookField } from './event-webhook.js';
import { unmatchedPayloadField } from './webhook-payload-filter.js';
import { atomicJson, readJson, redactCredentials, SerialQueue } from './util.js';
import { brokerClient, BrokerError, type AppTriggerBroker, type BrokerInventory,type AppTriggerEvent } from './ports/app-trigger-broker.js';
import { ComposioTriggers } from './ports/composio-triggers.js';
import { triggerConfig } from './ports/app-trigger-config.js';

const id = z.string().uuid(), digest = z.string().regex(/^[a-f0-9]{64}$/), revision = z.number().int().positive();
const requestId = z.string().regex(/^[A-Za-z0-9_-]{1,120}$/), name = z.string().trim().min(1).max(80).refine(value => !/[\p{Cc}\u2028\u2029]/u.test(value));
const configSchema = z.record(z.string(), z.json());
const specSchema = z.object({ routineId: requestId, routineRevision: revision, toolkit: z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/),
  slug: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,159}$/), connectedAccountId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,199}$/),
  config: configSchema.default({}), fields: z.record(z.string(), z.string()), payloadFilter: z.record(z.string(), z.string()).optional(),
}).strict();
const rowSchema = z.object({ id, revision, brokerKey: digest, name, enabled: z.boolean(), deleted: z.boolean(), spec: specSchema,
  eventType: z.string(), remoteId: z.string().min(1).max(256).optional(), creating: z.boolean(),
  state: z.enum(['pending', 'active', 'paused', 'unknown', 'outdated', 'reconnect', 'removed', 'error']), problem: z.string().optional(),
  createdAt: z.number().int().nonnegative(), syncedAt: z.number().int().nonnegative().optional(), lastEventAt: z.number().int().nonnegative().optional(),
  received: z.number().int().nonnegative(), filtered: z.number().int().nonnegative(),
}).strict();
type Subscription = z.output<typeof rowSchema>;
const storeSchema = z.object({ version: z.literal(1), subscriptions: z.array(rowSchema).max(128),
  cursors: z.record(digest, z.object({ after: z.number().int().nonnegative(), poller: id }).strict()),
  credentialScopes: z.record(digest, digest).default({}),
  operations: z.array(z.object({ requestId, fingerprint: digest, result: z.object({ id, revision }).strict() }).strict()),
}).strict();
type Store = z.output<typeof storeSchema>;
type InventoryRow = BrokerInventory['triggers'][number];
export class SubscriptionError extends Error { constructor(readonly status: number, message: string) { super(message); } }
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, item]) => [key, canonical(item)]));
  return value;
}
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const providerSpec = (spec: Subscription['spec']) => ({ toolkit: spec.toolkit, slug: spec.slug, connectedAccountId: spec.connectedAccountId, config: spec.config });
function validateSpec(spec: Subscription['spec']) {
  const fields = Object.entries(spec.fields);
  if (!fields.length || fields.length > 32 || fields.some(([key]) => !/^[A-Za-z0-9_-]{1,80}$/.test(key) || ['__proto__', 'prototype', 'constructor'].includes(key))) throw new SubscriptionError(400, 'Choose 1–32 named scalar event fields.');
  for (const [, pointer] of fields) eventWebhookPath(pointer);
  if (spec.payloadFilter && (Object.keys(spec.payloadFilter).length > 10 || Object.entries(spec.payloadFilter).some(([key, value]) => !key || key.length > 200 || value.length > 200))) throw new SubscriptionError(400, 'Provide at most ten bounded event filters.');
  if (Buffer.byteLength(JSON.stringify(spec.config)) > 32768) throw new SubscriptionError(400, 'Event provider settings exceed 32 KiB.');
}
function currentRule(row: Subscription, rules: readonly Routine[]) {
  return rules.find(rule => rule.id === row.spec.routineId && rule.revision === row.spec.routineRevision && rule.status === 'scheduled' && rule.event?.source === 'webhook' && rule.event.type === row.eventType);
}

/** Provider binding/cursor business state only; native LocalRoutines owns every occurrence and execution receipt. */
export class AppEventSubscriptions {
  private readonly changes = new SerialQueue();
  private readonly file: string;
  private readonly config?: AppEventBrokerConfig;
  private readonly direct?:AppEventComposioConfig;
  private readonly broker: AppTriggerBroker;
  private readonly abort = new AbortController();
  private running?: Promise<void>;
  private nextPollAt = 0;
  private closed = false;
  private lastProblem?: string;
  constructor(dataDir: string, private routines: Pick<LocalRoutines, 'list' | 'receiveEvent'>, config?: AppEventBrokerConfig, client?: AppTriggerBroker,direct?:AppEventComposioConfig) {
    this.file = join(dataDir, 'app-event-subscriptions.json'); this.config = config === undefined ? undefined : appEventBrokerConfig(config);
    this.direct=direct===undefined?undefined:appEventComposioConfig(direct);
    if(this.config&&this.direct)throw new SubscriptionError(400,'Choose one original app-event source for this host.');
    this.broker = client ?? (this.direct?new ComposioTriggers(this.direct,()=>this.token(),this.abort.signal):brokerClient(() => {
      if (!this.config) return null;
      const token = process.env[this.config.tokenEnv];
      if (!token || !/^[\x21-\x7e]{1,8192}$/.test(token)) throw new SubscriptionError(503, 'The configured app-event service credentials are unavailable.');
      return { url: this.config.url, token };
    }, (url, init) => fetch(url, { ...init, signal: AbortSignal.any([this.abort.signal, ...(init?.signal ? [init.signal] : [])]) })));
  }
  private token(){const value=process.env[(this.config??this.direct)!.tokenEnv];if(!value||!/^[\x21-\x7e]{1,8192}$/.test(value))throw new SubscriptionError(503,'The configured app-event credentials are unavailable.');return value;}
  private secrets(){return [process.env[(this.config??this.direct)?.tokenEnv??''],...(this.direct?[process.env[this.direct.webhookSecretEnv]]:[])].filter((value):value is string=>!!value);}
  private credentialScope(){const token=this.token();if(!this.direct)return hash(token);const secret=process.env[this.direct.webhookSecretEnv];if(!secret||Buffer.byteLength(secret)>8192)throw new SubscriptionError(503,'The configured Composio callback secret is unavailable.');return hash([token,secret]);}
  private key() {
    if (!this.config&&!this.direct) throw new SubscriptionError(503, 'Configure appEventBroker or explicit appEventComposio before registering subscriptions.');
    return this.direct?hash(['composio-direct',this.direct]):hash(this.config);
  }
  private async load(): Promise<Store> {
    const value = await readJson<unknown>(this.file).catch(error => { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; });
    if (value === undefined) return { version: 1, subscriptions: [], cursors: {}, credentialScopes: {}, operations: [] };
    const parsed = storeSchema.safeParse(value);
    if (!parsed.success || new Set(parsed.data.subscriptions.map(row => row.id)).size !== parsed.data.subscriptions.length) throw new SubscriptionError(409, 'The saved subscription registry is invalid.');
    for (const row of parsed.data.subscriptions) validateSpec(row.spec);
    return parsed.data;
  }
  private persist(store: Store) { if (!storeSchema.safeParse(store).success) throw new SubscriptionError(409, 'The subscription registry exceeds its limits.'); return atomicJson(this.file, store); }
  private error(error: unknown) {
    if (error instanceof SubscriptionError) return error;
    if (error instanceof BrokerError) return new SubscriptionError(error.status === 401 || error.status === 403 ? error.status : 503, 'The connected-apps service request failed (HTTP ' + error.status + ').');
    return new SubscriptionError(502, 'The connected-apps service returned unsupported data or settings.');
  }
  private publicData<T>(value: T): T {
    const secrets=this.secrets();
    return JSON.parse(JSON.stringify(value, (key, item) => {
      if (typeof item !== 'string') return item;
      const field = JSON.stringify({ [key]: item });
      return redactCredentials(field) !== field ? '[credential]' : redactCredentials(secrets.reduce((text,secret)=>text.replaceAll(secret,'[credential]'),item));
    })) as T;
  }
  private noSecrets(config: unknown) {
    const text = JSON.stringify(config);
    if (redactCredentials(text) !== text || this.secrets().some(secret=>text.includes(secret)||text.includes(JSON.stringify(secret).slice(1,-1)))) throw new SubscriptionError(400, 'Keep credentials in the configured service connection; event settings must not store secrets.');
  }
  private row(store: Store, value: string) {
    const row = store.subscriptions.find(item => item.id === value); if (!row) throw new SubscriptionError(404, 'App-event subscription not found.'); return row;
  }
  private scope(row: Subscription) { if (row.brokerKey !== this.key()) throw new SubscriptionError(409, 'Restore the original app-event source/account configuration and credential references to manage this subscription.'); }
  private bindingMatches(row:Subscription,binding:InventoryRow){return binding.slug===row.spec.slug&&binding.connectedAccountId===row.spec.connectedAccountId&&binding.toolkit===row.spec.toolkit&&(!this.direct||!!binding.remote?.config&&Object.entries(row.spec.config).every(([key,value])=>Object.hasOwn(binding.remote!.config!,key)&&hash(binding.remote!.config![key])===hash(value)));}
  private replay(store: Store, id: string, fingerprint: string) {
    const previous = store.operations.find(row => row.requestId === id);
    if (previous && previous.fingerprint !== fingerprint) throw new SubscriptionError(409, 'This subscription request already has different content.'); return previous?.result;
  }
  async list() { return { configured: !!(this.config??this.direct),source:this.direct?'composio-direct':this.config?'broker':null,callbackUrl:this.direct?this.direct.callbackOrigin+'/hooks/composio':null, problem: this.lastProblem ?? null,
    subscriptions: this.publicData((await this.load()).subscriptions.map(row => ({ ...row, currentBroker: this.config||this.direct ? row.brokerKey === this.key() : false }))) }; }
  async inspect(value: string) {
    const row = (await this.list()).subscriptions.find(row => row.id === value); if (!row) throw new SubscriptionError(404, 'App-event subscription not found.'); return row;
  }
  operation(value: unknown) {
    const parsed = requestId.safeParse(value); if (!parsed.success) throw new SubscriptionError(400, 'Provide the original subscription request ID.');
    return this.changes.run(async () => ({ result: (await this.load()).operations.find(row => row.requestId === parsed.data)?.result ?? null }));
  }
  async types(apps: string[]) {
    if (!apps.length || apps.length > 16 || apps.some(app => !/^[a-z][a-z0-9_-]{0,63}$/.test(app))) throw new SubscriptionError(400, 'Choose up to sixteen explicit app toolkit names.');
    this.key(); try { return this.publicData(await this.broker.triggerTypes(apps)); } catch (error) { throw this.error(error); }
  }
  async catalog(apps:string[]){const types=await this.types(apps);try{const accounts=await this.broker.connectedAccounts(apps);return this.publicData(Object.fromEntries(apps.map(app=>[app,{...(types[app]??{error:'The selected app returned no event catalog.'}),connection:accounts[app]!}])));}catch(error){throw this.error(error);}}
  private async account(toolkit:string,accountId:string){try{const accounts=await this.broker.connectedAccounts([toolkit]);if(!accounts[toolkit]?.accounts.some(row=>row.id===accountId&&/^active$/i.test(row.status)))throw new SubscriptionError(409,'Choose the exact active connected account ID from the current app-event catalog. Account names do not select or authorize another account.');}catch(error){throw this.error(error);}}
  async inventory() {
    this.key(); try { const data = await this.broker.inventory(); return this.publicData({ ...data, triggers: data.triggers.map(row => ({ ...row, bindingHash: hash(row) })) }); } catch (error) { throw this.error(error); }
  }
  save(input: unknown) {
    const parsed = z.object({ id: id.optional(), revision: revision.optional(), requestId, name, enabled: z.boolean(), spec: specSchema }).strict().safeParse(input);
    if (!parsed.success) throw new SubscriptionError(400, 'Provide a current rule revision, explicit provider/account/settings and selected payload fields.');
    const value = parsed.data; validateSpec(value.spec); this.noSecrets({ config: value.spec.config, payloadFilter: value.spec.payloadFilter ?? {} }); const brokerKey = this.key();
    return this.changes.run(async () => {
      const store = await this.load(), fingerprint = hash(['save', brokerKey, value]), previous = this.replay(store, value.requestId, fingerprint); if (previous) return previous;
      const rule = (await this.routines.list()).find(rule => rule.id === value.spec.routineId);
      if (!rule || rule.revision !== value.spec.routineRevision || rule.event?.source !== 'webhook' || rule.status !== 'scheduled') throw new SubscriptionError(409, 'Select the current scheduled native webhook event rule.');
      if(Object.keys(rule.event.equals).some(key=>!Object.hasOwn(value.spec.fields,key)))throw new SubscriptionError(400,'Map every native rule matching field to a selected provider payload field before saving this subscription.');
      let row: Subscription;
      if (value.id) {
        row = this.row(store, value.id); this.scope(row);
        if (row.deleted || row.revision !== value.revision) throw new SubscriptionError(409, 'The subscription changed or was removed.');
        if (hash(providerSpec(row.spec)) !== hash(providerSpec(value.spec))) {
          if (row.remoteId || row.creating) throw new SubscriptionError(409, 'Create a replacement subscription for a different app account, event or provider settings; remove the old binding explicitly.');
          let type; try { type = await this.broker.triggerType(value.spec.slug); } catch (error) { throw this.error(error); }
          if (!type || type.slug !== value.spec.slug || type.toolkit !== value.spec.toolkit) throw new SubscriptionError(400, 'The selected event type does not belong to that app.');
          await this.account(value.spec.toolkit,value.spec.connectedAccountId);
          try { triggerConfig(type, value.spec.config); } catch { throw new SubscriptionError(400, 'The provider settings contain unknown fields or miss required fields.'); }
        }
        row.spec = value.spec; row.eventType = rule.event.type; row.name = value.name; row.enabled = value.enabled; row.revision++;
        if (!row.creating) { row.state = 'pending'; delete row.problem; }
      } else {
        if (value.revision !== undefined || store.subscriptions.length >= 128) throw new SubscriptionError(409, 'New subscriptions do not carry an old revision, and the registry holds at most 128.');
        let type; try { type = await this.broker.triggerType(value.spec.slug); } catch (error) { throw this.error(error); }
        if (!type || type.slug !== value.spec.slug || type.toolkit !== value.spec.toolkit) throw new SubscriptionError(400, 'The selected event type does not belong to that app.');
        await this.account(value.spec.toolkit,value.spec.connectedAccountId);
        let normalized; try { normalized = triggerConfig(type, value.spec.config); } catch { throw new SubscriptionError(400, 'The provider settings contain unknown fields or miss required fields.'); }
        row = { id: randomUUID(), revision: 1, brokerKey, name: value.name, enabled: value.enabled, deleted: false,
          spec: { ...value.spec, config: normalized as Subscription['spec']['config'] }, eventType: rule.event.type,
          creating: false, state: 'pending', createdAt: Date.now(), received: 0, filtered: 0 };
        store.subscriptions.push(row);
      }
      const result = { id: row.id, revision: row.revision }; store.operations.push({ requestId: value.requestId, fingerprint, result });
      await this.persist(store); this.nextPollAt = 0; return result;
    });
  }
  remove(value: string, input: unknown) {
    const parsed = z.object({ revision, requestId }).strict().safeParse(input); if (!parsed.success) throw new SubscriptionError(400, 'Provide the displayed subscription revision and original remove request ID.');
    return this.changes.run(async () => {
      const store = await this.load(), row = this.row(store, value); this.scope(row);
      const fingerprint = hash(['remove', value, parsed.data]), previous = this.replay(store, parsed.data.requestId, fingerprint); if (previous) return previous;
      if (row.revision !== parsed.data.revision) throw new SubscriptionError(409, 'The subscription changed.');
      row.deleted = true; row.enabled = false; row.revision++; row.state = row.creating ? 'unknown' : 'pending';
      const result = { id: row.id, revision: row.revision }; store.operations.push({ requestId: parsed.data.requestId, fingerprint, result });
      await this.persist(store); this.nextPollAt = 0; return result;
    });
  }
  setEnabled(value: string, input: unknown) {
    const parsed = z.object({ revision, requestId, enabled: z.boolean() }).strict().safeParse(input);
    if (!parsed.success) throw new SubscriptionError(400, 'Provide the current subscription revision, original request ID and explicit enabled state.');
    return this.changes.run(async () => {
      const store = await this.load(), row = this.row(store, value); this.scope(row);
      const fingerprint = hash(['set-enabled', value, parsed.data]), previous = this.replay(store, parsed.data.requestId, fingerprint); if (previous) return previous;
      if (row.deleted || row.revision !== parsed.data.revision) throw new SubscriptionError(409, 'The subscription changed or was removed.');
      if (parsed.data.enabled && !currentRule(row, await this.routines.list())) throw new SubscriptionError(409, 'Select the current scheduled native event rule before enabling this subscription.');
      row.enabled = parsed.data.enabled; row.revision++;
      if (!row.creating) { row.state = 'pending'; delete row.problem; }
      const result = { id: row.id, revision: row.revision }; store.operations.push({ requestId: parsed.data.requestId, fingerprint, result });
      await this.persist(store); this.nextPollAt = 0; return result;
    });
  }
  adopt(value: string, input: unknown) {
    const parsed = z.object({ revision, requestId, remoteId: z.string().min(1).max(256), bindingHash: digest }).strict().safeParse(input);
    if (!parsed.success) throw new SubscriptionError(400, 'Provide the current subscription revision and reviewed remote inventory binding/hash.');
    return this.changes.run(async () => {
      const store = await this.load(), row = this.row(store, value); this.scope(row);
      const fingerprint = hash(['adopt', value, parsed.data]), previous = this.replay(store, parsed.data.requestId, fingerprint); if (previous) return previous;
      if (row.revision !== parsed.data.revision || row.remoteId) throw new SubscriptionError(409, 'Only an unresolved remote identity can be adopted at its current revision.');
      let inventory; try { inventory = await this.broker.inventory(); } catch (error) { throw this.error(error); }
      const binding = inventory.triggers.find(item => item.triggerId === parsed.data.remoteId);
      if (!binding || hash(binding) !== parsed.data.bindingHash || binding.slug !== row.spec.slug || binding.toolkit !== row.spec.toolkit || binding.connectedAccountId !== row.spec.connectedAccountId || !binding.remote || binding.remote.state === 'missing' || Object.keys(row.spec.config).length > 0 && !binding.remote.config) throw new SubscriptionError(409, 'The reviewed remote subscription changed, cannot be inspected or belongs to a different app/account.');
      if (binding.remote?.config) {
        this.noSecrets(binding.remote.config);
        if (Object.entries(row.spec.config).some(([key, expected]) => !Object.hasOwn(binding.remote!.config!, key) || hash(binding.remote!.config![key]) !== hash(expected))) throw new SubscriptionError(409, 'Remote provider settings do not match the original requested fields.');
      }
      row.remoteId = binding.triggerId; row.creating = false; row.state = 'pending'; row.revision++; delete row.problem;
      const result = { id: row.id, revision: row.revision }; store.operations.push({ requestId: parsed.data.requestId, fingerprint, result });
      await this.persist(store); this.nextPollAt = 0; return result;
    });
  }
  private async reconcile(store: Store, rules: readonly Routine[], inventory: BrokerInventory, retryRejected: boolean) {
    const key = this.key(), bindings = new Map(inventory.triggers.map(row => [row.triggerId, row]));
    for (const row of store.subscriptions.filter(row => row.brokerKey === key)) {
      if (row.deleted) continue;
      const eligible = !!currentRule(row, rules);
      if (!eligible) { row.state = 'outdated'; row.problem = 'native_rule_changed'; continue; }
      let remote = row.remoteId ? bindings.get(row.remoteId) : undefined;
      if (remote && !this.bindingMatches(row,remote)) { row.state = 'error'; row.problem = 'remote_binding_mismatch'; continue; }
      if (row.creating) { row.state = 'unknown'; row.problem = 'registration_outcome_unknown'; continue; }
      if (!retryRejected && (row.problem === 'provider_settings_rejected' || row.problem === 'broker_authorization_required')) continue;
      if (!row.remoteId || remote?.remote?.state === 'missing' || !remote) {
        if (!row.enabled) { row.state = 'paused'; continue; }
        if(this.direct&&inventory.triggers.some(binding=>binding.slug===row.spec.slug&&binding.toolkit===row.spec.toolkit&&binding.connectedAccountId===row.spec.connectedAccountId&&binding.remote?.config&&Object.entries(row.spec.config).every(([key,value])=>Object.hasOwn(binding.remote!.config!,key)&&hash(binding.remote!.config![key])===hash(value))&&!store.subscriptions.some(other=>other.brokerKey===key&&other.remoteId===binding.triggerId&&other.state!=='removed'))){delete row.remoteId;row.state='unknown';row.problem='review_existing_direct_trigger';continue;}
        row.creating = true; row.state = 'pending'; delete row.remoteId; await this.persist(store);
        try { const created = await this.broker.create({ slug: row.spec.slug, connectedAccountId: row.spec.connectedAccountId, config: row.spec.config }); row.remoteId = created.triggerId; row.creating = false; }
        catch (error) {
          if (error instanceof BrokerError && [400, 401, 403, 404, 409, 422, 429].includes(error.status)) {
            row.creating = false; row.state = 'error'; row.problem = error.status === 401 || error.status === 403 ? 'broker_authorization_required' : 'provider_settings_rejected';
            if (error.status === 429) { row.problem = 'provider_rate_limited'; this.nextPollAt = Math.max(this.nextPollAt, Date.now() + Math.min(3600, Math.max(30, error.retryAfterS ?? 30)) * 1000); }
          } else { row.state = 'unknown'; row.problem = 'registration_outcome_unknown'; }
          await this.persist(store); continue;
        }
        delete row.problem; row.syncedAt = Date.now(); row.state = 'pending'; await this.persist(store);
      }
    }
    const groups = new Map<string, Subscription[]>();
    for (const row of store.subscriptions.filter(row => row.brokerKey === key && row.remoteId && !(row.deleted && row.state === 'removed'))) { const rows = groups.get(row.remoteId!) ?? []; rows.push(row); groups.set(row.remoteId!, rows); }
    for (const [remoteId, rows] of groups) {
      const known = bindings.get(remoteId);
      if (known && rows.some(row => !this.bindingMatches(row,known))) {
        for (const row of rows) { row.state = 'error'; row.problem = 'remote_binding_mismatch'; }
        continue;
      }
      const live = rows.filter(row => !row.deleted), wanted = live.some(row => row.enabled && !!currentRule(row, rules) && row.problem !== 'remote_binding_mismatch' && row.state !== 'reconnect');
      try {
        if (!live.length) await this.broker.remove(remoteId);
        else if (!known || known.enabled !== wanted || known.remote && known.remote.state !== (wanted ? 'enabled' : 'disabled') && !(known.remote.state === 'missing' && !wanted)) await this.broker.setEnabled(remoteId, wanted);
        for (const row of rows) { row.syncedAt = Date.now(); if (row.deleted) row.state = 'removed'; else if (row.state !== 'outdated' && row.state !== 'error' && row.state !== 'reconnect') row.state = row.enabled ? 'active' : 'paused'; }
      } catch (error) {
        if (error instanceof BrokerError && error.status === 404 && !live.length) for (const row of rows) row.state = 'removed';
        else for (const row of rows) { row.problem = 'remote_state_unconfirmed'; if (row.state !== 'outdated' && row.state !== 'reconnect') row.state = 'error'; }
      }
    }
    for (const row of store.subscriptions.filter(row => row.brokerKey === key && row.deleted && !row.remoteId && !row.creating)) row.state = 'removed';
    await this.persist(store);
  }
  private async deliver(store: Store, event: AppTriggerEvent, rules: readonly Routine[]) {
    let accepted=false;
    const rows = store.subscriptions.filter(row => row.brokerKey === this.key() && row.remoteId === event.triggerId);
    if (event.kind === 'account_expired' || event.kind === 'trigger_disabled') {
      for (const row of store.subscriptions.filter(row => row.brokerKey === this.key() && (rows.includes(row) || event.event.data?.connected_account_id === row.spec.connectedAccountId))) { row.state = 'reconnect'; row.problem = 'account_reconnect_required'; }
      return {accepted};
    }
    if (!rows.length && store.subscriptions.some(row => row.brokerKey === this.key() && row.creating)) throw new SubscriptionError(409, 'Resolve the pending subscription identity before advancing past an unbound event.');
    for (const row of rows) {
      if (row.deleted || !row.enabled || row.state !== 'active' || !currentRule(row, rules) || event.receivedAt < row.createdAt) continue;
      if (unmatchedPayloadField(row.spec.payloadFilter, event.event) !== null) { row.filtered++; continue; }
      let data: Record<string, string | number | boolean | null>;
      try {
        data = Object.fromEntries(Object.entries(row.spec.fields).map(([key, pointer]) => {
          const value = selectedWebhookField(event.event, pointer);
          if (!(value === null || typeof value === 'string' && value.length <= 1024 || typeof value === 'number' && Number.isFinite(value) || typeof value === 'boolean')) throw new Error('Unsupported selected field.');
          const field = JSON.stringify({ [key]: value }), sourceField = JSON.stringify({ [eventWebhookPath(pointer).at(-1) ?? key]: value });
          return [key, typeof value === 'string' ? redactCredentials(field) !== field || redactCredentials(sourceField) !== sourceField ? '[credential]' : this.publicData(value) : value];
        }));
      } catch { row.problem = 'selected_event_field_invalid'; throw new SubscriptionError(409, this.direct?'An event field is missing or exceeds its scalar bound; the original callback was not confirmed.':'An event field is missing or exceeds its scalar bound; the original service cursor was retained.'); }
      const deliveryId = hash([row.brokerKey, row.id, event.id]), webhookId = 'app-' + row.id;
      const admitted = await this.routines.receiveEvent(row.spec.routineId, { source: 'webhook', type: row.eventType,
        eventId: 'webhook-' + hash([webhookId, deliveryId]), data }, row.spec.routineRevision, { id: webhookId, deliveryId });
      if (admitted.outcome === 'accepted') {row.received++;accepted=true;} else row.filtered++; row.lastEventAt = event.receivedAt;
    }
    return {accepted};
  }
  receiveDirect(event:AppTriggerEvent){return this.changes.run(async()=>{
    if(!this.direct||this.closed)throw new SubscriptionError(503,'The original direct Composio source is unavailable.');
    const store=await this.load(),key=this.key(),own=store.subscriptions.filter(row=>row.brokerKey===key);
    if(!own.length)return {accepted:false};if(store.credentialScopes[key]!==this.credentialScope())throw new SubscriptionError(409,'Review and synchronize the original direct credentials before receiving callbacks.');
    const rows=own.filter(row=>row.remoteId===event.triggerId);if(event.triggerId&&!rows.length&&own.some(row=>row.creating))throw new SubscriptionError(409,'Resolve the original pending registration before confirming this callback.');
    const account=event.event.metadata?.connected_account_id,rawSlug=event.event.metadata?.trigger_slug,slug=typeof rawSlug==='string'?rawSlug.toUpperCase():rawSlug;
    if(rows.some(row=>account!==undefined&&account!==row.spec.connectedAccountId||slug!==undefined&&slug!==row.spec.slug))throw new SubscriptionError(409,'The original callback app/account binding does not match.');
    try{return await this.deliver(store,event,await this.routines.list());}finally{await this.persist(store);}
  });}
  private async run(retryRejected: boolean) {
    const store = await this.load(), key = this.key(), own = store.subscriptions.filter(row => row.brokerKey === key);
    if (!own.length || own.every(row => row.deleted && row.state === 'removed')) return;
    const credentialScope = this.credentialScope(), previousScope = store.credentialScopes[key];
    if (previousScope && previousScope !== credentialScope) {
      if (!retryRejected) throw new SubscriptionError(409, 'The app-event credential changed. Explicitly synchronize after reviewing the original service/account scope.');
      delete store.cursors[key];
    }
    store.credentialScopes[key] = credentialScope; await this.persist(store);
    const rules = await this.routines.list();
    let inventory: BrokerInventory; try { inventory = await this.broker.inventory(); } catch (error) { throw this.error(error); }
    await this.reconcile(store, rules, inventory, retryRejected);
    if(this.direct){delete this.lastProblem;await this.persist(store);return;}
    const cursor = store.cursors[key] ??= { after: 0, poller: randomUUID() };
    if (!own.some(row => row.enabled && !row.deleted || row.creating)) { await this.persist(store); return; }
    let batch; try { batch = await this.broker.poll({ after: cursor.after, waitS: 0, poller: cursor.poller, signal: this.abort.signal }); } catch (error) { throw this.error(error); }
    if (!Number.isSafeInteger(batch.cursor) || batch.cursor < cursor.after || batch.events.some(row => !Number.isSafeInteger(row.seq) || row.seq > batch.cursor)) throw new SubscriptionError(502, 'The service returned an invalid event cursor.');
    try {
      for (const event of [...batch.events].sort((a, b) => a.seq - b.seq)) { if (event.seq <= cursor.after) continue; await this.deliver(store, event, rules); cursor.after = event.seq; await this.persist(store); }
      cursor.after = batch.cursor; delete this.lastProblem;
    } finally { await this.persist(store); }
  }
  synchronize(retryRejected = true) { return this.changes.run(() => this.run(retryRejected)); }
  tick() {
    if ((!this.config&&!this.direct) || this.closed || this.running || Date.now() < this.nextPollAt) return;
    this.nextPollAt = Date.now() + 30_000;
    this.running = this.synchronize(false).catch(error => { this.lastProblem = this.error(error).message; }).finally(() => { this.running = undefined; });
  }
  async close() { this.closed = true; this.abort.abort(); await this.running; await this.changes.run(async () => {}); }
}
