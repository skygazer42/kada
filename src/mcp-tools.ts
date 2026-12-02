import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { Type } from '@earendil-works/pi-ai';
import { defineTool, type JsonObject, type ToolExecutionApi, type ToolExecutionResult } from '@earendil-works/pi-durable';
import type { Context } from '@earendil-works/chord/context';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import { UnauthorizedError } from '@modelcontextprotocol/sdk/client/auth.js';
import type { CallToolResult, Tool as ServerTool } from '@modelcontextprotocol/sdk/types.js';
import { memoryProject } from './memory-sources.js';
import { atomicJson, readJson, redactCredentials, SerialQueue } from './util.js';
import { McpOAuth, McpAuthError, loopback, oauthUrl, normalizeOAuth, type McpAuthSession, type McpOAuthSetting,type McpNativeOAuthContext } from './mcp-oauth.js';
import type { NativeConnectionSave } from './native-connections.js';
import { stableJson,changeFingerprint } from './routine-fingerprint.js';
export { stableJson } from './routine-fingerprint.js';

export type McpRemoteTransport = 'http' | 'sse';
type McpUrlDefinition = { id: string; transport: McpRemoteTransport; url: string; headers?: Record<string, string>; oauth?: McpOAuthSetting };
export type TemplateMcpDefinition=Omit<McpUrlDefinition,'oauth'>;
export type TemplateMcpState={definition:TemplateMcpDefinition;revision:string;creationRequest:string;enabled:boolean};
export type McpDefinition = { id: string; transport: 'stdio'; command: string; args?: string[]; env?: Record<string, string> } | McpUrlDefinition;
export type McpConnectionProposalInput = { connectionId: string; endpoint: string; transport?: McpRemoteTransport };
export type McpPin = { id: string; revision: string; tools: string[]; discovery?: FoundTool[]; approvalTools?: string[] };
export type ProjectMcpTool = { id: string; tool: string };
export type McpPrecheck = { id: string; revision: string; tool: string; arguments: JsonObject };
export type McpWatch=McpPrecheck&{track?:string[]};
export type McpWatchChange=McpWatch&{sha256:string};
type FoundTool = Pick<ServerTool, 'name' | 'description' | 'inputSchema'> & { readOnly?: true };
type McpTest = { checkedAt: string; tools?: FoundTool[] } & (
  | { status: 'ok'; tools: FoundTool[] }
  | { status: 'failed'; message: string }
);
type SavedConnection = { definition: McpDefinition; revision: string; allowedTools: string[]; enabled: boolean; test?: McpTest; approvalTools?: string[]; creationRequest?: string };
export type McpConnection = Omit<SavedConnection, 'definition' | 'test'> & {
  id: string;
  transport: McpDefinition['transport'];
  oauth?: { credentialsSaved: boolean; authorizationPending: boolean };
  test?: Omit<McpTest, 'tools'> & { message?: string; tools?: Array<Pick<FoundTool, 'name' | 'description' | 'readOnly'>> };
};
export type McpConnectionProposal = { id: string; sourceTaskId: string; connectionId: string; endpoint: string; transport: McpRemoteTransport;
  state: 'pending' | 'registered' | 'declined'; createdAt: string; settledAt?: string; connectionRevision?: string };
export type McpProposalDecision = 'apply' | 'decline';
type StoredMcpProposal = Omit<McpConnectionProposal, 'transport'> & { project: string; transport?: McpRemoteTransport };
type TemplateMcpReceipt={requestId:string;fingerprint:string;result:McpConnection};
type NativeConnectionResult={connectionId:string;requestId:string;operation:NativeConnectionSave['operation'];recorded:true;state:'unknown'|'complete'|'failed';connection?:McpConnection;message?:string};
type NativeConnectionOperation={requestId:string;fingerprint:string;result:NativeConnectionResult};
type McpConfiguration = { connections: SavedConnection[]; proposals?: StoredMcpProposal[];templateEdits?:TemplateMcpReceipt[];nativeOperations?:NativeConnectionOperation[] };
export type McpProjectToolProposal = { id: string; sourceTaskId: string; tools: ProjectMcpTool[] | null; previous: ProjectMcpTool[] | null;
  effective: ProjectMcpTool[]; state: 'pending' | 'applied' | 'declined'; createdAt: string; settledAt?: string };
export type McpSettingsProposal = McpConnectionProposal | McpProjectToolProposal;
type StoredToolProposal = McpProjectToolProposal & { project: string; baseline: string };
type ProjectToolSettingsResult={version:string;tools:ProjectMcpTool[]|null};
type ProjectToolOperation={project:string;requestId:string;fingerprint:string;result:ProjectToolSettingsResult};
type McpProjectSettings = { projects: Record<string, ProjectMcpTool[]>; proposals?: StoredToolProposal[];operations?:ProjectToolOperation[] };
const projectToolHash=(value:unknown)=>createHash('sha256').update(stableJson(value)).digest('hex');
function projectToolInput(raw:unknown){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new McpProposalError(400,'Provide the original MCP project settings input.');
  const value=raw as Record<string,unknown>;
  if(Object.keys(value).some(key=>!['requestId','version','tools'].includes(key))||typeof value.requestId!=='string'||!/^[A-Za-z0-9_-]{1,120}$/.test(value.requestId)||typeof value.version!=='string'||!/^[a-f0-9]{64}$/.test(value.version)||value.tools!==null&&(!validProjectTools(value.tools)||value.tools.length>512||value.tools.some(tool=>Object.keys(tool).some(key=>!['id','tool'].includes(key))||tool.tool.length>256||/[\p{Cc}]/u.test(tool.tool))||new Set(value.tools.map(tool=>JSON.stringify([tool.id,tool.tool]))).size!==value.tools.length))throw new McpProposalError(400,'Choose only the original request, current scope version and distinct enabled tools or inheritance.');
  return {requestId:value.requestId,version:value.version,tools:value.tools===null?null:(value.tools as ProjectMcpTool[]).map(({id,tool})=>({id,tool}))};
}
function projectToolState(project:string,data:McpProjectSettings,connections:SavedConnection[]):ProjectToolSettingsResult{
  const tools=data.projects[project]??null;
  return {version:projectToolHash([project,projectBaseline(connections,tools,null)]),tools:structuredClone(tools)};
}

export class McpProposalError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

function mcpProposalView({ project: _project, transport = 'http', ...view }: StoredMcpProposal): McpConnectionProposal { return { ...view, transport }; }
function toolProposalView({ project: _project, baseline: _baseline, ...view }: StoredToolProposal): McpProjectToolProposal { return view; }

function selectProjectTools(connections: SavedConnection[], tools: ProjectMcpTool[]): ProjectMcpTool[] {
  if (tools.some(({ id, tool }) => !connections.some(connection =>
    connection.enabled && connection.definition.id === id && connection.allowedTools.includes(tool)))) {
    throw new Error('Only currently enabled MCP tools may be selected for a project.');
  }
  return Object.values(Object.fromEntries(tools.map(({ id, tool }) => [JSON.stringify([id, tool]), { id, tool }])));
}

function projectBaseline(connections: SavedConnection[], previous: ProjectMcpTool[] | null, next: ProjectMcpTool[] | null) {
  const relevant = new Set([...(previous ?? []), ...(next ?? [])].map(item => item.id));
  const state = connections.filter(connection => connection.enabled && (previous === null || next === null || relevant.has(connection.definition.id)))
    .map(connection => ({ id: connection.definition.id, revision: connection.revision, tools: connection.allowedTools, approvals: connection.approvalTools ?? [] }))
    .sort((a, b) => a.id.localeCompare(b.id));
  return stableJson([previous, state]);
}

const pinOf = (connection: SavedConnection): McpPin => ({
  id: connection.definition.id,
  revision: connection.revision,
  tools: connection.allowedTools,
  discovery: connection.test?.tools?.filter(tool => connection.allowedTools.includes(tool.name)),
  ...(connection.approvalTools?.length ? { approvalTools: connection.approvalTools.filter(tool => connection.allowedTools.includes(tool)) } : {}),
});

const idPattern = /^[a-z0-9][a-z0-9-]{0,31}$/;
const envPattern = /^[A-Za-z_][A-Za-z0-9_]*$/;
const headerPattern = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;

export function normalizeMcpPrecheck(input: unknown): McpPrecheck {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !['id', 'revision', 'tool', 'arguments'].includes(key))) {
    throw new Error('Provide an MCP precheck connection, revision, tool and arguments.');
  }
  const { id, revision, tool, arguments: args } = input as Record<string, unknown>;
  if (typeof id !== 'string' || !idPattern.test(id) || typeof revision !== 'string' || !revision || revision.length > 120 ||
    typeof tool !== 'string' || !tool || tool.length > 256 || tool.includes('\0') ||
    !args || typeof args !== 'object' || Array.isArray(args) || JSON.stringify(args).length > 16_000) {
    throw new Error('Provide a tested MCP tool revision and an argument object of up to 16,000 characters.');
  }
  return { id, revision, tool, arguments: JSON.parse(stableJson(args)) as JsonObject };
}

export function normalizeMcpWatch(input:unknown):McpWatch {
  if(!input||typeof input!=='object'||Array.isArray(input))throw new Error('Choose the original project read-only MCP query.');
  const {track,...check}=input as Record<string,unknown>,normalized=normalizeMcpPrecheck(check);
  if(track!==undefined&&(!Array.isArray(track)||!track.length||track.length>16||track.some(field=>typeof field!=='string'||!field.trim()||field.length>80||field.includes('\0'))||new Set(track).size!==track.length))throw new Error('Choose one to sixteen distinct tracked field names, starting with item identity.');
  return {...normalized,...(track===undefined?{}:{track:[...track as string[]]})};
}

export async function projectRoot(workspace: string): Promise<string> {
  const project = await memoryProject(workspace);
  if (!project) throw new Error('The MCP settings workspace must be an existing directory.');
  return project;
}

function validProjectTools(value: unknown): value is ProjectMcpTool[] {
  return Array.isArray(value) && value.every(entry => entry && typeof entry.id === 'string' &&
    idPattern.test(entry.id) && typeof entry.tool === 'string' && entry.tool.length > 0);
}

function envRefs(entries: Record<string, string> | undefined, keyPattern: RegExp): Record<string, string> | undefined {
  if (entries === undefined) return;
  if (!entries || typeof entries !== 'object' || Array.isArray(entries)) throw new Error('MCP credentials must reference environment variables.');
  const pairs = Object.entries(entries).sort(([a], [b]) => a.localeCompare(b));
  if (pairs.some(([key, ref]) => !keyPattern.test(key) || typeof ref !== 'string' || !envPattern.test(ref))) {
    throw new Error('MCP credentials must reference environment variables.');
  }
  return Object.fromEntries(pairs);
}

function normalize(def: McpDefinition): McpDefinition {
  if (!def || typeof def.id !== 'string' || !idPattern.test(def.id)) throw new Error('MCP id must be 1–32 lowercase letters, digits or hyphens.');
  if (def.transport === 'stdio') {
    if ('oauth' in def && def.oauth) throw new Error('OAuth requires an HTTP MCP connection.');
    if (typeof def.command !== 'string' || !def.command.trim()) throw new Error('A local MCP command is required.');
    if (def.args !== undefined && (!Array.isArray(def.args) || def.args.some(arg => typeof arg !== 'string'))) throw new Error('MCP command arguments must be strings.');
    return { id: def.id, transport: def.transport, command: def.command, args: def.args ?? [], env: envRefs(def.env, envPattern) };
  }
  if (def.transport === 'http' || def.transport === 'sse') {
    let url: URL;
    try {
      url = new URL(def.url);
    } catch {
      throw new Error('An absolute HTTP or HTTPS MCP endpoint is required.');
    }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
      throw new Error('Use an HTTP or HTTPS MCP endpoint with credentials supplied by environment-backed headers.');
    }
    const oauth = normalizeOAuth(def.oauth, url);
    const headers = envRefs(def.headers, headerPattern);
    if (oauth) {
      oauthUrl(url, true);
      if (Object.keys(headers ?? {}).length) throw new Error('Use OAuth or environment-backed MCP headers, one per connection.');
    }
    return { id: def.id, transport: def.transport, url: url.href, headers, ...(oauth ? { oauth } : {}) };
  }
  throw new Error('Unsupported MCP transport.');
}

function resolveEnv(refs: Record<string, string> | undefined): Record<string, string> {
  return Object.fromEntries(Object.entries(refs ?? {}).map(([key, name]) => {
    const value = process.env[name];
    if (!value) throw new Error('A configured MCP environment variable is missing.');
    return [key, value];
  }));
}

export function templateConnectionDefinition(definition:TemplateMcpDefinition):TemplateMcpDefinition{
  const normalized=normalize(definition);
  if(normalized.transport==='stdio'||normalized.oauth)throw new McpProposalError(409,'Template connection versions require the original environment-backed HTTP/SSE slot.');
  return normalized;
}

function hasCredential(value: unknown, credentials: string[]): boolean {
  if (typeof value === 'string') return credentials.some(credential =>
    value === credential || (credential.length >= 8 && value.includes(credential)));
  if (Array.isArray(value)) return value.some(item => hasCredential(item, credentials));
  if (value && typeof value === 'object') return Object.entries(value).some(([key, item]) =>
    hasCredential(key, credentials) || hasCredential(item, credentials));
  return false;
}

function status(connection: SavedConnection): McpConnection {
  const { definition, test, ...publicFields } = connection;
  return {
    id: definition.id, transport: definition.transport, ...publicFields,
    test: test && (test.status === 'ok'
      ? { status: 'ok', checkedAt: test.checkedAt, tools: test.tools.map(({ name, description, readOnly }) => ({ name, description, ...(readOnly ? { readOnly } : {}) })) }
      : { status: 'failed', checkedAt: test.checkedAt, message: test.message }),
  };
}

function toolName(id: string, name: string): string {
  const prefix = `mcp_${id}_`;
  const suffix = createHash('sha256').update(name).digest('hex').slice(0, 12);
  return `${prefix}${name.replace(/[^\w-]/g, '_').slice(0, 63 - prefix.length - suffix.length)}_${suffix}`;
}

async function discover(client: Client, signal: AbortSignal): Promise<FoundTool[]> {
  const tools = new Map<string, FoundTool>();
  let cursor: string | undefined;
  do {
    const page = await client.listTools(cursor ? { cursor } : {}, { signal });
    for (const { name, description, inputSchema, annotations } of page.tools) {
      if (!name || tools.has(name)) throw new Error('MCP discovery returned an invalid tool name.');
      tools.set(name, { name, description, inputSchema, ...(annotations?.readOnlyHint === true ? { readOnly: true } : {}) });
    }
    if (tools.size > 128 || (page.nextCursor && (page.nextCursor === cursor || page.tools.length === 0))) {
      throw new Error('MCP discovery returned too many tools or an invalid page.');
    }
    cursor = page.nextCursor;
  } while (cursor);
  return [...tools.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export class McpTools {
  private readonly path: string;
  private readonly projectsPath: string;
  private readonly changes = new SerialQueue();
  private readonly active = new Set<{ id: string; controller: AbortController; done: Promise<unknown> }>();
  private closed = false;
  private readonly oauth: McpOAuth;
  private readonly nativeChanges=new SerialQueue();
  private readonly oauthSessions = new Map<string, SerialQueue>();

  constructor(dataDir: string) {
    this.path = join(dataDir, 'mcp-connections.json');
    this.projectsPath = join(dataDir, 'mcp-projects.json');
    this.oauth = new McpOAuth(dataDir);
  }

  private binding(definition: McpDefinition) { return createHash('sha256').update(JSON.stringify(definition)).digest('hex'); }

  private async summary(connection: SavedConnection): Promise<McpConnection> {
    const result = status(connection);
    if (connection.definition.transport !== 'stdio' && connection.definition.oauth) {
      result.oauth = await this.oauth.status(connection.definition.id, this.binding(connection.definition));
    }
    return result;
  }

  private async readConfiguration(): Promise<McpConfiguration> {
    try {
      const data = await readJson<SavedConnection[] | McpConfiguration>(this.path);
      if (Array.isArray(data)) return { connections: data };
      if (!Array.isArray(data?.connections)) throw new Error('MCP connection configuration must contain a connection list.');
      if(data.templateEdits!==undefined&&(!Array.isArray(data.templateEdits)||data.templateEdits.length>256||data.templateEdits.some(row=>!row||typeof row.requestId!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(row.requestId)||typeof row.fingerprint!=='string'||!/^[a-f0-9]{64}$/.test(row.fingerprint)||!row.result||row.result.enabled!==false||!Array.isArray(row.result.allowedTools)||row.result.allowedTools.some(tool=>typeof tool!=='string')||!['http','sse'].includes(row.result.transport)||typeof row.result.id!=='string'||typeof row.result.revision!=='string')))throw new Error('The original MCP template version receipts are invalid; preserve this configuration.');
      if(data.nativeOperations!==undefined&&(!Array.isArray(data.nativeOperations)||data.nativeOperations.some(row=>!row||typeof row.requestId!=='string'||!/^phone-connection-[a-f0-9]{64}$/.test(row.requestId)||typeof row.fingerprint!=='string'||!/^[a-f0-9]{64}$/.test(row.fingerprint)||!row.result||row.result.recorded!==true||!['unknown','complete','failed'].includes(row.result.state))))throw new Error('The original native connection receipts are unreadable; preserve this configuration.');
      return data;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { connections: [] };
      throw error;
    }
  }

  private async read(): Promise<SavedConnection[]> { return (await this.readConfiguration()).connections; }

  private async writeConfiguration(data: McpConfiguration) {
    await atomicJson(this.path, data.proposals?.length||data.templateEdits?.length||data.nativeOperations?.length ? data : data.connections);
  }

  private async update(id: string, change: (old?: SavedConnection) => SavedConnection | Promise<SavedConnection>, after?: (next: SavedConnection, old?: SavedConnection) => Promise<void>): Promise<McpConnection> {
    return this.changes.run(async () => {
      const data = await this.readConfiguration();
      const connections = data.connections;
      const previous = connections.find(connection => connection.definition.id === id);
      const next = await change(previous);
      await this.writeConfiguration({ ...data, connections: [...connections.filter(connection => connection !== previous), next] });
      const revoked = previous?.enabled && (!next.enabled || previous.allowedTools.some(name => !next.allowedTools.includes(name)));
      if (previous && (next.revision !== previous.revision || revoked)) {
        this.cancel(id);
      }
      await after?.(next, previous);
      return this.summary(next);
    });
  }

  private require(connection?: SavedConnection): SavedConnection {
    if (!connection) throw new Error('Unknown MCP connection.');
    return connection;
  }

  async list(): Promise<McpConnection[]> {
    return Promise.all((await this.read()).sort((a, b) => a.definition.id.localeCompare(b.definition.id)).map(connection => this.summary(connection)));
  }
  private nativeVersion(connection:SavedConnection){return createHash('sha256').update(stableJson(connection)).digest('hex');}
  async nativeConnectionIdentity(id:string){const saved=(await this.read()).find(row=>row.definition.id===id);if(!saved||saved.definition.transport==='stdio')return;return {binding:this.binding(saved.definition),tools:saved.test?.status==='ok'?saved.test.tools.map(row=>row.name):[]};}
  async nativeConnectionState(id:string,ceiling:string[]){const saved=this.require((await this.read()).find(row=>row.definition.id===id));const connection=await this.summary(saved);return {...connection,binding:this.binding(saved.definition),version:this.nativeVersion(saved),allowedTools:connection.allowedTools.filter(name=>ceiling.includes(name)),test:connection.test?{...connection.test,tools:connection.test.tools?.filter(tool=>ceiling.includes(tool.name))}:undefined};}
  private nativeFingerprint(context:McpNativeOAuthContext,body:NativeConnectionSave){return createHash('sha256').update(stableJson([context,body])).digest('hex');}
  async nativeConnectionReceipt(context:McpNativeOAuthContext,requestId:string,body:NativeConnectionSave){
    const row=(await this.readConfiguration()).nativeOperations?.find(row=>row.requestId===requestId);if(!row)return null;
    if(row.fingerprint!==this.nativeFingerprint(context,body))throw new McpProposalError(409,'Keep the complete original application connection command.');const {connection:_connection,...receipt}=row.result;return receipt;
  }
  async nativeConnectionAuthorization(context:McpNativeOAuthContext){return this.oauth.nativeAuthorization(context.connectionId,context.binding,context);}
  async nativeAuthorizationContext(state:string){return this.oauth.nativeContext(state);}
  async nativeConnectionAction(context:McpNativeOAuthContext,requestId:string,body:NativeConnectionSave,ceiling:string[],redirectUrl:string){
    return this.nativeChanges.run(async()=>{
      const recorded=await this.nativeConnectionReceipt(context,requestId,body);if(recorded)return recorded;
      await this.changes.run(async()=>{
        const data=await this.readConfiguration(),saved=this.require(data.connections.find(row=>row.definition.id===context.connectionId));
        if(saved.definition.transport==='stdio'||body.binding!==context.binding||this.binding(saved.definition)!==context.binding||this.nativeVersion(saved)!==body.version)throw new McpProposalError(409,'Read the original connection version before changing it.');
        if(body.operation==='enable'&&body.tools.some(name=>!ceiling.includes(name)))throw new McpProposalError(403,'Choose only the tools explicitly granted by the original computer owner.');
        if(body.operation==='login'&&(!saved.definition.oauth||new URL(redirectUrl).protocol!=='https:'))throw new McpProposalError(409,'OAuth needs the original configured HTTPS portal and an OAuth-enabled connection.');
        const result:NativeConnectionResult={connectionId:context.connectionId,requestId:body.requestId,operation:body.operation,recorded:true,state:'unknown'};
        data.nativeOperations??=[];data.nativeOperations.push({requestId,fingerprint:this.nativeFingerprint(context,body),result});await this.writeConfiguration(data);
      });
      let result:NativeConnectionResult;
      try{
        let connection:McpConnection;
        if(body.operation==='login'){await this.login(context.connectionId,redirectUrl,{context,version:body.version});connection=await this.nativeConnectionState(context.connectionId,ceiling);}
        else if(body.operation==='logout')connection=await this.logout(context.connectionId,body.version);
        else if(body.operation==='disable')connection=await this.disable(context.connectionId,body.version);
        else if(body.operation==='discover')connection=await this.test(context.connectionId,undefined,body.version);
        else connection=await this.enable(context.connectionId,body.tools,undefined,{version:body.version,requireWriteApproval:true});
        result={connectionId:context.connectionId,requestId:body.requestId,operation:body.operation,recorded:true,state:'complete',connection:{...connection,allowedTools:connection.allowedTools.filter(name=>ceiling.includes(name)),test:connection.test?{...connection.test,tools:connection.test.tools?.filter(tool=>ceiling.includes(tool.name))}:undefined}};
      }catch{result={connectionId:context.connectionId,requestId:body.requestId,operation:body.operation,recorded:true,state:'unknown',message:'The original operation outcome remains unresolved. Read the connection status; the same request will not be sent again.'};}
      await this.changes.run(async()=>{const data=await this.readConfiguration(),row=data.nativeOperations!.find(row=>row.requestId===requestId)!;row.result=result;await this.writeConfiguration(data);});return result;
    });
  }

  async templateState(id:string):Promise<TemplateMcpState|undefined>{
    const current=(await this.read()).find(row=>row.definition.id===id);
    if(!current||current.definition.transport==='stdio'||current.definition.oauth||!current.creationRequest)return;
    return {definition:structuredClone(templateConnectionDefinition(current.definition)),revision:current.revision,creationRequest:current.creationRequest,enabled:current.enabled};
  }

  replaceTemplateConnection(input:{before:TemplateMcpState;definition:TemplateMcpDefinition;requestId:string}):Promise<McpConnection>{
    const definition=templateConnectionDefinition(input.definition),before=templateConnectionDefinition(input.before.definition);
    if(!/^[A-Za-z0-9_-]{1,100}$/.test(input.requestId)||!input.before.creationRequest||input.before.enabled!==false||before.id!==definition.id)throw new McpProposalError(400,'Provide the exact disabled template connection, original creation identity and version request.');
    const fingerprint=createHash('sha256').update(stableJson({before:{...input.before,definition:before},definition})).digest('hex');
    return this.changes.run(async()=>{
      const data=await this.readConfiguration(),receipts=data.templateEdits??[],receipt=receipts.find(row=>row.requestId===input.requestId);
      if(receipt){if(receipt.fingerprint!==fingerprint)throw new McpProposalError(409,'This connection version request already has different content.');return structuredClone(receipt.result);}
      if(receipts.length>=256)throw new McpProposalError(409,'The original connection version history is full; all receipts were retained.');
      const previous=data.connections.find(row=>row.definition.id===definition.id);
      if(!previous||previous.enabled||previous.creationRequest!==input.before.creationRequest||previous.revision!==input.before.revision||stableJson(previous.definition)!==stableJson(before))throw new McpProposalError(409,'The original template connection changed or is enabled. Disable and review it in its original manager.');
      const next:SavedConnection=stableJson(before)===stableJson(definition)?previous:{definition,revision:randomUUID(),enabled:false,allowedTools:[],creationRequest:previous.creationRequest,...(previous.approvalTools?.length?{approvalTools:[...previous.approvalTools]}:{})};
      const result=JSON.parse(JSON.stringify(status(next))) as McpConnection;
      await this.writeConfiguration({...data,connections:data.connections.map(row=>row===previous?next:row),templateEdits:[...receipts,{requestId:input.requestId,fingerprint,result}]});
      if(next.revision!==previous.revision)this.cancel(definition.id);
      return structuredClone(result);
    });
  }

  previewConfigure(definition:McpDefinition,creationRequest:string){
    const normalized=normalize(definition);
    if(!/^[A-Za-z0-9_-]{1,100}$/.test(creationRequest))throw new McpProposalError(400,'Provide the original MCP creation request.');
    return this.changes.run(async()=>{const old=(await this.read()).find(row=>row.definition.id===normalized.id);
      if(old&&(old.creationRequest!==creationRequest||JSON.stringify(old.definition)!==JSON.stringify(normalized)))throw new McpProposalError(409,'This MCP connection name is already occupied or its original definition changed.');
      return {id:normalized.id,definition:normalized,revision:old?.revision??null};
    });
  }
  configure(definition: McpDefinition, creationRequest?: string): Promise<McpConnection> {
    const normalized = normalize(definition);
    if (creationRequest !== undefined && !/^[A-Za-z0-9_-]{1,100}$/.test(creationRequest)) throw new McpProposalError(400, 'Provide the original MCP creation request.');
    return this.update(normalized.id, old => {
      const same = old && JSON.stringify(old.definition) === JSON.stringify(normalized);
      if (creationRequest !== undefined && old && (old.creationRequest !== creationRequest || !same)) throw new McpProposalError(409, 'This MCP connection was created or changed by another request. Its current settings were preserved.');
      return old && same ? old : { definition: normalized, revision: randomUUID(), enabled: false, allowedTools: [], ...(creationRequest ? { creationRequest } : {}) };
    }, async (next, old) => {
        if (JSON.stringify(old?.definition) !== JSON.stringify(next.definition) &&
          (next.definition.transport !== 'stdio' && next.definition.oauth || old?.definition && old.definition.transport !== 'stdio' && old.definition.oauth)) await this.oauth.clear(normalized.id);
      });
  }

  private async proposalProject(workspace: string) {
    const project = await memoryProject(workspace);
    if (!project) throw new McpProposalError(404, 'MCP proposals require an existing project workspace.');
    return project;
  }

  async proposeConnection(workspace: string, sourceTaskId: string, id: string, input: McpConnectionProposalInput) {
    const transport = input.transport ?? 'http';
    if (!/^[1-9]\d{0,19}$/.test(id) || typeof input.endpoint !== 'string' || !input.endpoint.trim() || input.endpoint.length > 2048 ||
      (transport !== 'http' && transport !== 'sse')) {
      throw new McpProposalError(400, 'Provide an original proposal ID and an HTTP endpoint.');
    }
    if (redactCredentials(input.endpoint) !== input.endpoint) throw new McpProposalError(400, 'Provide a credential-free MCP endpoint.');
    const normalized = normalize({ id: input.connectionId, transport, url: input.endpoint }) as McpUrlDefinition;
    const project = await this.proposalProject(workspace);
    return this.changes.run(async () => {
      const data = await this.readConfiguration();
      const prior = data.proposals?.find(item => item.project === project && item.sourceTaskId === sourceTaskId && item.id === id);
      if (prior) {
        if (prior.connectionId !== normalized.id || prior.endpoint !== normalized.url || (prior.transport ?? 'http') !== transport) {
          throw new McpProposalError(409, 'The MCP proposal already has different content.');
        }
        return mcpProposalView(prior);
      }
      if (data.connections.some(connection => connection.definition.id === normalized.id)) throw new McpProposalError(409, 'That MCP connection already exists.');
      const proposal: StoredMcpProposal = { id, sourceTaskId, project, connectionId: normalized.id, endpoint: normalized.url, transport,
        state: 'pending', createdAt: new Date().toISOString() };
      await this.writeConfiguration({ ...data, proposals: [...(data.proposals ?? []), proposal] });
      return mcpProposalView(proposal);
    });
  }

  async connectionProposals(workspace: string, sourceTaskId: string) {
    const project = await this.proposalProject(workspace);
    return ((await this.readConfiguration()).proposals ?? []).filter(item => item.project === project && item.sourceTaskId === sourceTaskId).map(mcpProposalView);
  }

  async decideConnectionProposal(workspace: string, sourceTaskId: string, id: string, decision: McpProposalDecision) {
    if (decision !== 'apply' && decision !== 'decline') throw new McpProposalError(400, 'Choose apply or decline.');
    const project = await this.proposalProject(workspace);
    const state = decision === 'apply' ? 'registered' : 'declined';
    return this.changes.run(async () => {
      const data = await this.readConfiguration();
      const proposal = data.proposals?.find(item => item.project === project && item.sourceTaskId === sourceTaskId && item.id === id);
      if (!proposal) throw new McpProposalError(404, 'MCP proposal not found in this conversation.');
      if (proposal.state === state) return mcpProposalView(proposal);
      if (proposal.state !== 'pending') throw new McpProposalError(409, 'The MCP proposal already has a different decision.');
      if (decision === 'apply') {
        if (data.connections.some(connection => connection.definition.id === proposal.connectionId)) throw new McpProposalError(409, 'That MCP connection already exists.');
        const definition = normalize({ id: proposal.connectionId, url: proposal.endpoint, transport: proposal.transport ?? 'http' });
        const revision = randomUUID();
        data.connections.push({ definition, revision, enabled: false, allowedTools: [] });
        proposal.connectionRevision = revision;
      }
      proposal.state = state;
      proposal.settledAt = new Date().toISOString();
      await this.writeConfiguration(data);
      return mcpProposalView(proposal);
    });
  }

  async login(id: string, redirectUrl: string,native?:{context:McpNativeOAuthContext;version:string}) {
    let session: McpAuthSession | undefined;
    let definition: McpDefinition | undefined;
    const changed = await this.update(id, old => {
      const saved = this.require(old);
      if(native&&this.nativeVersion(saved)!==native.version)throw new McpProposalError(409,'The original connection changed before sign-in.');
      if (saved.definition.transport === 'stdio' || !saved.definition.oauth) throw new McpAuthError(400, 'Enable OAuth for this HTTP MCP connection first.');
      definition = saved.definition;
      return { ...saved, revision: randomUUID(), enabled: false, allowedTools: [], test: undefined };
    }, async next => {
      const definition = next.definition as McpUrlDefinition;
      session = await this.oauth.begin(id, this.binding(definition), redirectUrl, definition.url, definition.oauth,native?.context);
    });
    const attempt = session!;
    try {
      await this.connect(definition!, 15_000, undefined, async () => undefined, { session: attempt });
      throw new Error('The MCP server did not request OAuth.');
    } catch (error) {
      if (!(error instanceof UnauthorizedError) || !attempt.authorizationUrl) {
        await this.oauth.cancel(id, this.binding(definition!), attempt.state!);
        throw new McpAuthError(502, 'MCP sign-in could not be started. Check its OAuth server configuration.');
      }
    }
    await this.changes.run(async () => { this.current(await this.read(), { id, revision: changed.revision, tools: [] }); });
    return { authorizationUrl: attempt.authorizationUrl, expiresAt: attempt.expiresAt };
  }

  async finishLogin(state: string, code: string, denied = false,native?:McpNativeOAuthContext) {
    const original=await this.oauth.nativeContext(state);if(stableJson(original??null)!==stableJson(native??null))throw new McpAuthError(400,'Keep the original authorized OAuth callback scope.');
    const match = /^([a-z0-9][a-z0-9-]{0,31})\.[A-Za-z0-9_-]{43}$/.exec(state);
    if (!match) throw new McpAuthError(400, 'Invalid MCP authorization callback.');
    const id = match[1]!, saved = this.require((await this.read()).find(connection => connection.definition.id === id));
    if (saved.definition.transport === 'stdio' || !saved.definition.oauth) throw new McpAuthError(400, 'This MCP authorization is no longer configured.');
    const binding = this.binding(saved.definition);
    if (denied) {
      await this.oauth.cancel(id, binding, state);
      throw new McpAuthError(400, 'MCP sign-in was denied. Start sign-in again.');
    }
    if (!code || code.length > 4096 || code.includes('\0')) throw new McpAuthError(400, 'Invalid MCP authorization callback.');
    const { session, needsExchange } = await this.oauth.claim(id, binding, state, saved.definition.oauth);
    if (needsExchange) {
      try { await this.connect(saved.definition, 15_000, undefined, async () => undefined, { session, code }); }
      catch { throw new McpAuthError(502, 'MCP authorization could not be completed. Start sign-in again if its result is unknown.'); }
    }
    return this.update(id, async old => {
      const current = this.require(old);
      if (this.binding(current.definition) !== binding) throw new McpAuthError(400, 'This MCP authorization is no longer configured.');
      await this.oauth.ready(id, binding, state);
      return { ...current, revision: randomUUID(), enabled: false, allowedTools: [], test: undefined };
    }, () => this.oauth.complete(id, binding, state));
  }

  async logout(id: string,version?:string) {
    return this.update(id, old => {const saved=this.require(old);if(version!==undefined&&this.nativeVersion(saved)!==version)throw new McpProposalError(409,'The original connection changed.');return { ...saved, revision: randomUUID(), enabled: false, allowedTools: [], test: undefined };}, () => this.oauth.clear(id));
  }

  async test(id: string, signal?: AbortSignal,version?:string): Promise<McpConnection> {
    signal?.throwIfAborted();
    const previous = this.require((await this.read()).find(connection => connection.definition.id === id));
    if(version!==undefined&&this.nativeVersion(previous)!==version)throw new McpProposalError(409,'The original connection changed before discovery.');
    const checkedAt = new Date().toISOString();
    let test: McpTest;
    try {
      const tools = await this.connect(previous.definition, 15_000, signal, async (client, activeSignal, credentials) => {
        const found = await discover(client, activeSignal);
        if (credentials.length && hasCredential(found, credentials)) throw new Error('Discovery echoed an MCP credential.');
        return found;
      });
      test = { status: 'ok', checkedAt, tools };
    } catch {
      signal?.throwIfAborted();
      if (this.closed) throw new Error('MCP connections have been closed.');
      test = { status: 'failed', checkedAt, message: 'MCP discovery failed. Check the server address or command and its environment settings.' };
    }
    return this.update(id, old => {
      const current = this.require(old);
      if (current.revision !== previous.revision) throw new Error('MCP connection changed during the test. Test the current revision.');
      if ((current.test?.checkedAt ?? '') > checkedAt) return current;
      const changed = current.test?.status === 'ok' && (test.status === 'failed' || JSON.stringify(test.tools) !== JSON.stringify(current.test.tools));
      return { ...current, ...(changed ? { revision: randomUUID() } : {}),
        enabled: current.enabled && !changed && test.status === 'ok',
        allowedTools: changed || test.status !== 'ok' ? [] : current.allowedTools, test };
    });
  }

  enable(id: string, allowedTools: string[], expectedRevision?: string,native?:{version:string;requireWriteApproval:true}): Promise<McpConnection> {
    if (!Array.isArray(allowedTools) || allowedTools.length === 0 || allowedTools.some(name => typeof name !== 'string')) {
      throw new Error('Select one or more discovered MCP tools to enable.');
    }
    return this.update(id, old => {
      const connection = this.require(old);
      if(native&&this.nativeVersion(connection)!==native.version)throw new McpProposalError(409,'The original connection changed before enabling tools.');
      if (expectedRevision !== undefined && expectedRevision !== connection.revision) throw new Error('MCP connection changed. Test the current revision.');
      if (connection.test?.status !== 'ok') throw new Error('Test the current MCP connection before enabling it.');
      const discovered = connection.test.tools;
      if (allowedTools.some(name => !discovered.some(tool => tool.name === name))) throw new Error('Only discovered MCP tools may be enabled.');
      return { ...connection, enabled: true, allowedTools: [...new Set(allowedTools)].sort(),...(native?{approvalTools:[...new Set([...(connection.approvalTools??[]),...allowedTools.filter(name=>!discovered.find(tool=>tool.name===name)?.readOnly)])].sort()}:{} ) };
    });
  }

  disable(id: string,version?:string): Promise<McpConnection> {
    return this.update(id, old => {const saved=this.require(old);if(version!==undefined&&this.nativeVersion(saved)!==version)throw new McpProposalError(409,'The original connection changed.');return { ...saved, enabled: false };});
  }

  setApproval(id: string, tools: string[], expectedRevision: string): Promise<McpConnection> {
    if (!Array.isArray(tools) || tools.some(tool => typeof tool !== 'string')) throw new Error('Select MCP tools requiring approval.');
    return this.update(id, old => {
      const connection = this.require(old);
      if (connection.revision !== expectedRevision) throw new Error('MCP connection changed. Review the current revision.');
      if (!connection.enabled || tools.some(tool => !connection.allowedTools.includes(tool))) throw new Error('Only enabled MCP tools can require approval.');
      return { ...connection, approvalTools: [...new Set(tools)].sort() };
    });
  }

  async requiresApproval(pin: McpPin, name: string): Promise<boolean> {
    const connection = this.current(await this.read(), pin);
    if (!connection.enabled || !connection.allowedTools.includes(name)) throw new Error('This MCP tool is no longer enabled or allowed.');
    return pin.approvalTools?.includes(name) === true || connection.approvalTools?.includes(name) === true;
  }

  async validatePrecheck(workspace: string, input: McpPrecheck): Promise<McpPin> {
    const check = normalizeMcpPrecheck(input);
    const pin = (await this.pins(workspace)).find(pin => pin.id === check.id && pin.revision === check.revision && pin.tools.includes(check.tool));
    if (!pin) throw new Error('Use a currently enabled project MCP tool and its tested revision.');
    if (!pin.discovery?.some(tool => tool.name === check.tool && tool.readOnly)) throw new Error('MCP prechecks require a tool declared read-only.');
    if (await this.requiresApproval(pin, check.tool)) throw new Error('An MCP tool requiring per-action approval cannot run as a precheck.');
    return pin;
  }

  async runReadOnly(workspace: string, check: McpPrecheck, signal?: AbortSignal, beforeDispatch?: () => Promise<void>) {
    const pin = await this.validatePrecheck(workspace, check);
    return this.call(pin, check.tool, check.arguments, signal, undefined, async () => {
      await this.validatePrecheck(workspace, check);
      await beforeDispatch?.();
    });
  }

  async samplePrecheck(workspace: string, check: McpPrecheck, signal?: AbortSignal): Promise<{ sha256: string }> {
    const result = await this.runReadOnly(workspace, check, signal);
    if (result.isError) throw new Error('The MCP precheck returned an error.');
    const value = stableJson({ content: result.content, structuredContent: result.structuredContent });
    if (Buffer.byteLength(value) > 1_000_000) throw new Error('The MCP precheck result exceeds 1 MB.');
    return { sha256: createHash('sha256').update(value).digest('hex') };
  }

  async watchCatalogue(workspace:string,offset=0) {
    const tools=[];
    for(const pin of await this.pins(workspace))for(const tool of pin.discovery??[])if(tool.readOnly&&!await this.requiresApproval(pin,tool.name))tools.push({id:pin.id,revision:pin.revision,tool:tool.name,description:tool.description,inputSchema:tool.inputSchema});
    return {tools:tools.slice(offset,offset+20),nextOffset:offset+20<tools.length?offset+20:null,version:createHash('sha256').update(stableJson(tools)).digest('hex')};
  }

  async sampleWatch(workspace:string,input:McpWatch,signal?:AbortSignal):Promise<{sha256:string}> {
    const {track,...check}=normalizeMcpWatch(input),result=await this.runReadOnly(workspace,check,signal);
    if(result.isError)throw new Error('The read-only application watch returned an error.');
    const serialized=JSON.stringify(result,(_key,item:unknown)=>{if(typeof item==='number'&&!Number.isFinite(item))throw new Error('Application JSON requires finite numbers.');return item;});
    if(Buffer.byteLength(serialized)>1_000_000)throw new Error('The application watch result exceeds 1 MB.');
    if(result.structuredContent!==undefined)return changeFingerprint(JSON.stringify(result.structuredContent),track);
    if(result.content.length===1&&result.content[0]?.type==='text')return changeFingerprint(result.content[0].text,track);
    if(track)throw new Error('Tracked application fields require a JSON response.');
    return changeFingerprint(stableJson({content:result.content}));
  }

  private async readProjectSettings(): Promise<McpProjectSettings> {
    try {
      const value = await readJson<Record<string, ProjectMcpTool[]> | McpProjectSettings>(this.projectsPath);
      if ('projects' in value && !Array.isArray(value.projects)) return value as McpProjectSettings;
      return { projects: value as Record<string, ProjectMcpTool[]> };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { projects: {} };
      throw error;
    }
  }

  private async writeProjectSettings(data: McpProjectSettings) {
    await atomicJson(this.projectsPath, data.proposals?.length||data.operations?.length ? data : data.projects);
  }

  async projectTools(workspace: string): Promise<ProjectMcpTool[] | null> {
    const project = await projectRoot(workspace);
    return (await this.readProjectSettings()).projects[project] ?? null;
  }

  async setProjectTools(workspace: string, tools: unknown): Promise<ProjectMcpTool[] | null> {
    if (tools !== null && !validProjectTools(tools)) throw new Error('Provide an array of MCP connection IDs and tool names, or null.');
    const project = await projectRoot(workspace);
    return this.changes.run(async () => {
      const data = await this.readProjectSettings(), projects = data.projects;
      if (tools === null) {
        if (Object.hasOwn(projects, project)) {
          delete projects[project];
          await this.writeProjectSettings(data);
        }
        return null;
      }
      const selection = selectProjectTools(await this.read(), tools);
      projects[project] = selection;
      await this.writeProjectSettings(data);
      return selection;
    });
  }

  async projectToolSettings(workspace:string){const project=await projectRoot(workspace);return this.changes.run(async()=>{
    const data=await this.readProjectSettings(),connections=await this.read();
    return {...projectToolState(project,data,connections),connections:connections.filter(row=>row.enabled).map(row=>({id:row.definition.id,revision:row.revision,tools:row.allowedTools.map(name=>({name,readOnly:row.test?.tools?.some(tool=>tool.name===name&&tool.readOnly===true)??false,requiresApproval:row.approvalTools?.includes(name)??false}))}))};
  });}
  async projectToolSettingsReceipt(workspace:string,raw:unknown){
    const project=await projectRoot(workspace),input=projectToolInput(raw),fingerprint=projectToolHash([project,input]);
    return this.changes.run(async()=>{const saved=(await this.readProjectSettings()).operations?.find(row=>row.project===project&&row.requestId===input.requestId);if(!saved)return;if(saved.fingerprint!==fingerprint)throw new McpProposalError(409,'This original MCP project request already has different fields.');return {version:saved.result.version,recorded:true as const};});
  }
  async saveProjectToolSettings(workspace:string,raw:unknown){
    const project=await projectRoot(workspace),input=projectToolInput(raw),fingerprint=projectToolHash([project,input]);
    return this.changes.run(async()=>{
      const data=await this.readProjectSettings(),saved=data.operations?.find(row=>row.project===project&&row.requestId===input.requestId);
      if(saved){if(saved.fingerprint!==fingerprint)throw new McpProposalError(409,'This original MCP project request already has different fields.');return structuredClone(saved.result);}
      const connections=await this.read();
      if(projectToolState(project,data,connections).version!==input.version)throw new McpProposalError(409,'The project selection or host connection/tool scope changed. Read the current version before choosing tools.');
      if((data.operations?.length??0)>=4096)throw new McpProposalError(409,'The original project MCP operation history is full; old results were preserved.');
      if(input.tools===null)delete data.projects[project];else data.projects[project]=selectProjectTools(connections,input.tools);
      const result=projectToolState(project,data,connections);data.operations??=[];data.operations.push({project,requestId:input.requestId,fingerprint,result:structuredClone(result)});await this.writeProjectSettings(data);return result;
    });
  }

  async proposeProjectTools(workspace: string, sourceTaskId: string, id: string, tools: ProjectMcpTool[] | null) {
    if (!/^[1-9]\d{0,19}$/.test(id) || tools !== null && !validProjectTools(tools)) throw new McpProposalError(400, 'Provide an original proposal ID and an MCP tool selection.');
    const project = await this.proposalProject(workspace);
    const requested = tools?.map(({ id, tool }) => ({ id, tool })) ?? null;
    return this.changes.run(async () => {
      const data = await this.readProjectSettings();
      const prior = data.proposals?.find(item => item.project === project && item.sourceTaskId === sourceTaskId && item.id === id);
      if (prior) {
        if (stableJson(prior.tools) !== stableJson(requested)) throw new McpProposalError(409, 'The MCP project proposal already has different content.');
        return toolProposalView(prior);
      }
      const connections = await this.read(), previous = data.projects[project] ?? null;
      const effective = requested === null
        ? connections.filter(connection => connection.enabled).flatMap(connection => connection.allowedTools.map(tool => ({ id: connection.definition.id, tool })))
        : selectProjectTools(connections, requested);
      const proposal: StoredToolProposal = { id, sourceTaskId, project, tools: requested, previous, effective,
        baseline: projectBaseline(connections, previous, requested), state: 'pending', createdAt: new Date().toISOString() };
      data.proposals = [...(data.proposals ?? []), proposal];
      await this.writeProjectSettings(data);
      return toolProposalView(proposal);
    });
  }

  async projectToolProposals(workspace: string, sourceTaskId: string) {
    const project = await this.proposalProject(workspace);
    return ((await this.readProjectSettings()).proposals ?? []).filter(item => item.project === project && item.sourceTaskId === sourceTaskId).map(toolProposalView);
  }

  async decideProjectToolProposal(workspace: string, sourceTaskId: string, id: string, decision: McpProposalDecision) {
    if (decision !== 'apply' && decision !== 'decline') throw new McpProposalError(400, 'Choose apply or decline.');
    const project = await this.proposalProject(workspace);
    const state = decision === 'apply' ? 'applied' : 'declined';
    return this.changes.run(async () => {
      const data = await this.readProjectSettings();
      const proposal = data.proposals?.find(item => item.project === project && item.sourceTaskId === sourceTaskId && item.id === id);
      if (!proposal) throw new McpProposalError(404, 'MCP project tool proposal not found in this conversation.');
      if (proposal.state === state) return toolProposalView(proposal);
      if (proposal.state !== 'pending') throw new McpProposalError(409, 'The MCP project proposal already has a different decision.');
      if (decision === 'apply') {
        const connections = await this.read();
        if (projectBaseline(connections, data.projects[project] ?? null, proposal.tools) !== proposal.baseline) {
          throw new McpProposalError(409, 'The MCP project scope changed. Ask for a new proposal.');
        }
        if (proposal.tools === null) delete data.projects[project];
        else data.projects[project] = selectProjectTools(connections, proposal.tools);
      }
      proposal.state = state;
      proposal.settledAt = new Date().toISOString();
      await this.writeProjectSettings(data);
      return toolProposalView(proposal);
    });
  }

  async pins(workspace?: string): Promise<McpPin[]> {
    const selection = workspace === undefined ? null : await this.projectTools(workspace);
    return (await this.read())
      .filter(connection => connection.enabled)
      .map(connection => pinOf(selection === null ? connection : {
        ...connection,
        allowedTools: connection.allowedTools.filter(tool => selection.some(item => item.id === connection.definition.id && item.tool === tool)),
      }))
      .filter(pin => pin.tools.length > 0)
      .sort((a, b) => a.id.localeCompare(b.id));
  }

  async tools(pins?: McpPin[], approval?: (pin: McpPin, name: string, args: Record<string, unknown>, api: ToolExecutionApi, context: Context) => Promise<ToolExecutionResult>, deferred = false) {
    const connections = await this.read();
    const selected = pins ?? connections.filter(connection => connection.enabled).map(pinOf);
    return selected.flatMap(pin => {
      const connection = connections.find(item => item.definition.id === pin.id && item.revision === pin.revision);
      const discovered = pin.discovery ?? connection?.test?.tools;
      return pin.tools.map(name => {
        const tool = discovered?.find(candidate => candidate.name === name);
        return defineTool({
          name: toolName(pin.id, name),
          description: tool?.description ?? `Use the ${name} tool from ${pin.id}.`,
          parameters: Type.Unsafe<Record<string, unknown>>(tool?.inputSchema ?? { type: 'object' }),
          ...(deferred ? { deferred: true as const } : {}),
          replay: pin.approvalTools?.includes(name) ? 'safe' : 'unsafe',
          executionMode: 'sequential',
          execute: async (args, api, context) => {
            if (await this.requiresApproval(pin, name)) {
              if (!approval) throw new Error('This MCP action requires approval in the main task.');
              return approval(pin, name, args, api, context);
            }
            return this.executeApproved(pin, name, args, context.abortSignal);
          },
        });
      });
    });
  }

  async executeApproved(pin: McpPin, name: string, args: Record<string, unknown>, signal?: AbortSignal, beforeApprovedDispatch?: () => Promise<void>): Promise<ToolExecutionResult> {
    const result = await this.call(pin, name, args, signal, beforeApprovedDispatch);
    return { output: result.content.map(item => {
      if (item.type === 'text') return { type: 'text' as const, text: item.text };
      if (item.type === 'image') return { type: 'image' as const, data: item.data, mimeType: item.mimeType };
      return { type: 'text' as const, text: `MCP returned a ${item.type} result. This content type is unavailable in Kada.` };
    }), isError: result.isError === true };
  }

  private current(connections: SavedConnection[], pin: McpPin): SavedConnection {
    const connection = this.require(connections.find(item => item.definition.id === pin.id));
    if (connection.revision !== pin.revision) throw new Error(`MCP connection ${pin.id} changed since this task was created.`);
    return connection;
  }

  private async call(pin: McpPin, name: string, args: Record<string, unknown>, signal: AbortSignal | undefined, beforeApprovedDispatch?: () => Promise<void>, beforeDispatch?: () => Promise<void>) {
    const authorizedConnection = async () => {
      const connection = this.current(await this.read(), pin);
      if (!connection.enabled || !connection.allowedTools.includes(name)) throw new Error('This MCP tool is no longer enabled or allowed.');
      if (!beforeApprovedDispatch && (connection.approvalTools?.includes(name) || pin.approvalTools?.includes(name))) throw new Error('This MCP action requires a current user approval.');
      return connection;
    };
    const pending = await this.changes.run(async () => {
      const connection = await authorizedConnection();
      return { result: this.connect(connection.definition, 60_000, signal, async (client, activeSignal, credentials) => {
        const { call } = await this.changes.run(async () => {
          await authorizedConnection();
          await beforeDispatch?.();
          await beforeApprovedDispatch?.();
          activeSignal.throwIfAborted();
          return { call: client.callTool({ name, arguments: args }, undefined, { signal: activeSignal, timeout: 60_000 }) };
        });
        const result = await call as CallToolResult;
        if (credentials.length && hasCredential(result, credentials)) {
          return {
            isError: true,
            content: [{ type: 'text' as const, text: 'MCP tool response contained a configured credential and was withheld.' }],
          };
        }
        return result;
      }) };
    });
    try {
      return await pending.result;
    } catch {
      signal?.throwIfAborted();
      throw new Error(`MCP tool ${name} could not complete or was cancelled. Check the connection before retrying.`);
    }
  }

  private async connect<T>(definition: McpDefinition, timeout: number, parentSignal: AbortSignal | undefined, action: (client: Client, signal: AbortSignal, credentials: string[]) => Promise<T>, oauth?: { session: McpAuthSession; code?: string }): Promise<T> {
    if (this.closed) throw new Error('MCP connections have been closed.');
    const controller = new AbortController();
    const signals = [controller.signal, AbortSignal.timeout(timeout), ...(parentSignal ? [parentSignal] : [])];
    const signal = AbortSignal.any(signals);
    signal.throwIfAborted();
    const authenticated = definition.transport !== 'stdio' && definition.oauth;
    const work = async () => {
      signal.throwIfAborted();
      const settings = resolveEnv(definition.transport === 'stdio' ? definition.env : definition.headers);
      const session = authenticated ? oauth?.session ?? await this.oauth.active(definition.id, this.binding(definition), definition.oauth) : undefined;
      signal.throwIfAborted();
      const credentials = session?.credentials ?? [];
      credentials.push(...Object.values(settings).flatMap(value => {
        const headerValue = /^(?:Bearer|Basic) (.+)$/i.exec(value)?.[1];
        return headerValue ? [value, headerValue] : [value];
      }));
      const network: typeof fetch = async (input, init) => {
        if (session) oauthUrl(input instanceof Request ? input.url : String(input), definition.transport !== 'stdio' && loopback(new URL(definition.url)));
        return fetch(input, { ...init, redirect: init?.redirect ?? 'manual', signal: AbortSignal.any([signal, ...(init?.signal ? [init.signal] : [])]) });
      };
      const httpOptions = { requestInit: { headers: authenticated ? undefined : settings, redirect: 'error' as const },
        ...(session ? { authProvider: session.provider, fetch: network } : {}) };
      const transport = definition.transport === 'stdio'
        ? new StdioClientTransport({ command: definition.command, args: definition.args, env: settings, stderr: 'ignore' })
        : definition.transport === 'sse'
          ? new SSEClientTransport(new URL(definition.url), { ...httpOptions, fetch: network })
          : new StreamableHTTPClientTransport(new URL(definition.url), httpOptions);
      const client = new Client({ name: 'kada', version: '1' });
      let closing: Promise<void> | undefined;
      const close = () => closing ??= oauth?.code !== undefined ? transport.close() : client.close();
      const closeOnAbort = () => { void close().catch(() => {}); };
      signal.addEventListener('abort', closeOnAbort, { once: true });
      try {
        signal.throwIfAborted();
        if (oauth?.code !== undefined) {
          if (!('finishAuth' in transport)) throw new McpAuthError(400, 'OAuth requires an HTTP MCP connection.');
          await transport.finishAuth(oauth.code);
        }
        else await client.connect(transport, { signal });
        signal.throwIfAborted();
        const result = await action(client, signal, credentials);
        signal.throwIfAborted();
        return result;
      } finally {
        signal.removeEventListener('abort', closeOnAbort);
        await close();
      }
    };
    let queue: SerialQueue | undefined;
    if (authenticated) {
      queue = this.oauthSessions.get(definition.id) ?? new SerialQueue();
      this.oauthSessions.set(definition.id, queue);
    }
    const done = queue ? queue.run(work) : Promise.resolve().then(work);
    const tracked = { id: definition.id, controller, done };
    this.active.add(tracked);
    try {
      return await done;
    } finally {
      this.active.delete(tracked);
    }
  }

  private cancel(id?: string): void {
    for (const operation of this.active) if (id === undefined || id === operation.id) operation.controller.abort();
  }

  async close(): Promise<void> {
    this.closed = true;
    this.cancel();
    await Promise.allSettled([...this.active].map(operation => operation.done));
  }
}
