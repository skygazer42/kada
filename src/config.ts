import { readFile } from "node:fs/promises";
import { gmailWatchProfilesSchema,type GmailWatchProfile } from './ports/gogcli-gmail-watch.js';
import { calendarWatchProfilesSchema,type CalendarWatchProfile } from './ports/google-calendar-watch.js';
import { validateWindowsConnection,windowsDesktopTarget,type WindowsDesktopTarget } from './ports/windows-desktop.js';
import { validatePlatformConnection,platformDesktopTarget,type PlatformDesktopTarget } from './ports/platform-desktop.js';
import { resolve } from "node:path";
import type { ModelThinkingLevel } from '@earendil-works/pi-ai';
import {cleanPayloadFilter,PAYLOAD_FILTER_MAX_FIELDS} from './webhook-payload-filter.js';
import { cloudProviderSchema,type CloudProviderConfig } from './ports/cloud-provider.js';
import { workflowImagesSchema,workflowFalSchema,type WorkflowImagesConfig,type WorkflowFalConfig } from './workflow-images.js';

export const thinkingLevels = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
export function thinkingLevel(value: unknown): ModelThinkingLevel | undefined {
  if (value === undefined) return;
  if (typeof value !== 'string' || !thinkingLevels.includes(value as ModelThinkingLevel)) throw new Error('Choose a supported thinking level.');
  return value as ModelThinkingLevel;
}

export interface ModelRef { provider: string; modelId: string }
export interface RemoteComputer { name: string; origin: string; assistant?: { taskId:string; tokenEnv:string } }
export type NativeMobileConfig={name:string;discovery?:boolean;relayOrigin?:string;relayTokenEnv?:string;pushRelayOrigin?:string};
export function nativeMobileConfig(input:unknown):NativeMobileConfig{
  if(!input||typeof input!=='object'||Array.isArray(input))throw new Error('nativeMobile requires an explicit host name.');
  const value=input as Record<string,unknown>;
  if(Object.keys(value).some(key=>!['name','discovery','relayOrigin','relayTokenEnv','pushRelayOrigin'].includes(key))||typeof value.name!=='string'||!value.name.trim()||value.name.length>100||value.discovery!==undefined&&typeof value.discovery!=='boolean'||value.relayTokenEnv!==undefined&&(typeof value.relayTokenEnv!=='string'||!/^[A-Za-z_][A-Za-z0-9_]*$/.test(value.relayTokenEnv)))throw new Error('Provide nativeMobile name, optional discovery, relayOrigin, relayTokenEnv and pushRelayOrigin.');
  const relay=value.relayOrigin===undefined?undefined:typeof value.relayOrigin==='string'?URL.parse(value.relayOrigin):null;
  if(relay===null||relay&&(relay.protocol!=='https:'&&!(relay.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(relay.hostname))||relay.href!==relay.origin+'/'))throw new Error('nativeMobile relayOrigin requires an HTTPS origin or loopback HTTP.');
  const push=value.pushRelayOrigin===undefined?undefined:typeof value.pushRelayOrigin==='string'?URL.parse(value.pushRelayOrigin):null;
  if(push===null||push&&(push.protocol!=='https:'||push.href!==push.origin+'/'))throw new Error('nativeMobile.pushRelayOrigin requires its configured HTTPS origin.');
  return {name:value.name.trim(),...(value.discovery===true?{discovery:true}:{}),...(relay?{relayOrigin:relay.origin}:{}),...(typeof value.relayTokenEnv==='string'?{relayTokenEnv:value.relayTokenEnv}:{}),...(push?{pushRelayOrigin:push.origin}:{})};
}
export type GithubWebhookConfig = { routineId: string; secretEnv: string };
export type AppEventBrokerConfig = { url: string; tokenEnv: string };
export type AppEventComposioConfig={tokenEnv:string;webhookSecretEnv:string;userId:string;accountIds:string[];callbackOrigin:string};
export function appEventComposioConfig(input:unknown):AppEventComposioConfig{
  if(!input||typeof input!=='object'||Array.isArray(input))throw new Error('appEventComposio requires explicit credential references, Composio user/account IDs and callbackOrigin.');
  const value=input as Record<string,unknown>,env=/^[A-Za-z_][A-Za-z0-9_]*$/;
  if(Object.keys(value).some(key=>!['tokenEnv','webhookSecretEnv','userId','accountIds','callbackOrigin'].includes(key))||typeof value.tokenEnv!=='string'||!env.test(value.tokenEnv)||typeof value.webhookSecretEnv!=='string'||!env.test(value.webhookSecretEnv)||typeof value.userId!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_@.:-]{0,199}$/.test(value.userId)||!Array.isArray(value.accountIds)||!value.accountIds.length||value.accountIds.length>64||value.accountIds.some(id=>typeof id!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(id))||new Set(value.accountIds).size!==value.accountIds.length)throw new Error('Use credential environment names, one original Composio userId and 1–64 distinct original connected account IDs.');
  const callback=typeof value.callbackOrigin==='string'?URL.parse(value.callbackOrigin):null;
  if(!callback||callback.protocol!=='https:'||callback.username||callback.password||callback.pathname!=='/'||callback.search||callback.hash)throw new Error('appEventComposio.callbackOrigin requires the configured public HTTPS origin.');
  return {tokenEnv:value.tokenEnv,webhookSecretEnv:value.webhookSecretEnv,userId:value.userId,accountIds:([...value.accountIds] as string[]).sort(),callbackOrigin:callback.origin};
}
export type RealtimeVoiceConfig={provider:'openai'|'gemini';tokenEnv:string;model:string;voice:string;transcribeModel:string;maxDurationMinutes:number};
export function realtimeVoiceConfig(value:unknown):RealtimeVoiceConfig{
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!['provider','tokenEnv','model','voice','transcribeModel','maxDurationMinutes'].includes(key)))throw new Error('realtimeVoice requires tokenEnv, model, voice and transcribeModel.');
  const item=value as Record<string,unknown>;
  if(item.provider!==undefined&&!['openai','gemini'].includes(item.provider as string)||typeof item.tokenEnv!=='string'||!/^[A-Za-z_][A-Za-z0-9_]*$/.test(item.tokenEnv)||['model','voice','transcribeModel'].some(key=>typeof item[key]!=='string'||!/^[A-Za-z0-9._-]{1,100}$/.test(item[key] as string)))throw new Error('Use openai/gemini, an environment key reference and explicit realtime model/voice/transcription names.');
  return {provider:item.provider==='gemini'?'gemini':'openai',tokenEnv:item.tokenEnv,model:item.model as string,voice:item.voice as string,transcribeModel:item.transcribeModel as string,maxDurationMinutes:positiveInt(item.maxDurationMinutes,'realtimeVoice.maxDurationMinutes',30,120)};
}
export function appEventBrokerConfig(input: unknown): AppEventBrokerConfig {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !['url', 'tokenEnv'].includes(key))) throw new Error('appEventBroker requires an HTTPS service origin and tokenEnv reference.');
  const { url, tokenEnv } = input as Record<string, unknown>, parsed = typeof url === 'string' ? URL.parse(url) : null;
  if (!parsed || parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash || typeof tokenEnv !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(tokenEnv)) throw new Error('appEventBroker requires an HTTPS service origin and tokenEnv reference.');
  return { url: parsed.origin, tokenEnv };
}
export type EventWebhookConfig={id:string;routineId:string;revision:number;type:string;secretEnv:string;eventIdPath:string;fields:Record<string,string>;payloadFilter?:Record<string,string>};
export function eventWebhookPath(value:unknown):string[] {
  if(typeof value!=='string'||!value.startsWith('/')||value.length>200||/~(?:[^01]|$)/.test(value))throw new Error('Webhook fields require JSON Pointer paths of up to 200 characters.');
  const parts=value.slice(1).split('/').map(part=>part.replace(/~1/g,'/').replace(/~0/g,'~'));
  if(parts.length>64)throw new Error('Webhook field paths support up to 64 JSON Pointer segments.');return parts;
}
export interface TelegramConfig { userId: number; botTokenEnv: string; pairingTokenEnv: string }
export interface DiscordConfig { userId: string; botTokenEnv: string; pairingTokenEnv: string }
export interface SlackConfig { userId: string; appTokenEnv: string; botTokenEnv: string; pairingTokenEnv: string }
export interface TeamsConfig { clientId: string; tenantId: string; userId: string; clientSecretEnv: string; pairingTokenEnv: string }
export interface DomesticGroupConfig {
  chatId: string;
  allowedUserIds: string[];
  assistantChatTaskId: string;
  botOpenId?: string;
  approverUserId?: string;
  pairingTokenEnv?: string;
}
export interface DomesticPrivateConfig { userId:string; pairingTokenEnv:string; assistantChatTaskId:string }
export interface DomesticChannelConfig { appId: string; userId: string; secretEnv: string; pairingTokenEnv: string; group?: DomesticGroupConfig; groups?: DomesticGroupConfig[]; privateChats?:DomesticPrivateConfig[]; assistantChatTaskId?:string }

export function discordSnowflake(value: unknown): value is string {
  return typeof value === "string" && /^[1-9]\d{0,19}$/.test(value) && BigInt(value) <= 0xffff_ffff_ffff_ffffn;
}
export type DesktopTarget=WindowsDesktopTarget|PlatformDesktopTarget;
export type ComputerConfig = {
  desktop?:DesktopTarget;
  transport?: 'stdio';
  command: string;
  args?: string[];
  env?: Record<string, string>;
  url?:never;
  tokenEnv?:never;
  tools: string[];
  observationTools?: string[];
  leaseMs?: number;
} | {
  desktop?:DesktopTarget;
  transport:'http';
  url:string;
  tokenEnv?:string;
  command?:never;
  args?:never;
  env?:never;
  tools: string[];
  observationTools?: string[];
  leaseMs?: number;
}
export const browserProfilePattern = /^[a-z][a-z0-9_-]{0,39}$/;
export interface Config {
  dataDir: string;
  port: number;
  model?: ModelRef;
  subagentModel?: ModelRef;
  maxSubagents: number;
  maxDurationMs: number;
  maxTotalTokens?: number;
  maxEstimatedCostUsd?: number;
  compactAtTokens?: number;
  review?: boolean;
  web?: boolean;
  workspaceSnapshots?: boolean;
  deferOptionalTools?: boolean;
  /** Experimental method learning; snapshotted only for newly created tasks. */
  learning?: boolean;
  /** First-run local Agent/Skill metadata discovery; no plugins are executed by discovery. */
  discovery?: boolean;
  maxReworks?: number;
  maxStalls?: number;
  computer?: ComputerConfig;
  browserProfiles?: Record<string, ComputerConfig>;
  /** Canonical origin of an already configured HTTPS reverse proxy. */
  remoteOrigin?: string;
  remoteComputers?: RemoteComputer[];
  cloudComputers?:CloudProviderConfig[];
  remotePush?: boolean;
  telegram?: TelegramConfig;
  discord?: DiscordConfig;
  slack?: SlackConfig;
  teams?: TeamsConfig;
  feishu?: DomesticChannelConfig;
  dingtalk?: DomesticChannelConfig;
  wecom?: DomesticChannelConfig;
  githubIssuePolling?: string[];
  githubIssueTokenEnv?: string;
  githubWebhooks?: GithubWebhookConfig[];
  eventWebhooks?:EventWebhookConfig[];
  appEventBroker?: AppEventBrokerConfig;
  appEventComposio?:AppEventComposioConfig;
  gmailWatches?:GmailWatchProfile[];
  calendarWatches?:CalendarWatchProfile[];
  workflowImages?:WorkflowImagesConfig;
  workflowFal?:WorkflowFalConfig;
  realtimeVoice?:RealtimeVoiceConfig;
  nativeMobile?:NativeMobileConfig;
}

export function positiveInt(value: unknown, name: string, fallback: number, max = Number.MAX_SAFE_INTEGER): number {
  if (value === undefined) return fallback;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1 || value > max) {
    throw new Error(`${name} must be an integer between 1 and ${max}`);
  }
  return value;
}

function optionalBoolean(value: unknown, name: string, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  if (typeof value !== "boolean") throw new Error(`${name} must be a boolean`);
  return value;
}

export function modelRef(value: unknown, name: string): ModelRef | undefined {
  if (value === undefined) return;
  if (!value || typeof value !== "object") throw new Error(`${name} must contain provider and modelId`);
  const m = value as Record<string, unknown>;
  if (typeof m.provider !== "string" || !m.provider.trim() || typeof m.modelId !== "string" || !m.modelId.trim()) {
    throw new Error(`${name} must contain provider and modelId`);
  }
  return { provider: m.provider, modelId: m.modelId };
}

export function computerConfig(input: unknown, label: string): ComputerConfig {
  const c = input as ComputerConfig;
  if (!c || !Array.isArray(c.tools) ||
    c.tools.length === 0 || !c.tools.every(t => typeof t === "string" && t.length > 0) ||
    (c.args !== undefined && (!Array.isArray(c.args) || !c.args.every(a => typeof a === "string"))) ||
    (c.env !== undefined && (typeof c.env !== "object" || !c.env || !Object.values(c.env).every(v => typeof v === "string")))) {
    throw new Error(label + " requires an explicit tools allowlist and valid transport settings");
  }
  if(c.transport==='http'){
    const url=typeof c.url==='string'?URL.parse(c.url):null;
    if(!url||(url.protocol!=='https:'&&!(url.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(url.hostname)))||url.username||url.password||url.hash||
      c.command!==undefined||c.args!==undefined||c.env!==undefined||c.tokenEnv!==undefined&&!/^[A-Za-z_][A-Za-z0-9_]*$/.test(c.tokenEnv))throw new Error(label+' HTTP transport needs an HTTPS MCP URL (or loopback HTTP) and optional tokenEnv reference.');
  }else if(c.transport!==undefined&&c.transport!=='stdio'||typeof c.command!=='string'||!c.command.trim()||c.url!==undefined||c.tokenEnv!==undefined)throw new Error(label+' stdio transport needs a command and optional args/env.');
  if (c.observationTools !== undefined && (!Array.isArray(c.observationTools) || !c.observationTools.every(t => typeof t === "string" && c.tools.includes(t)))) {
    throw new Error(label + ".observationTools must be selected from its tools");
  }
  if (c.leaseMs !== undefined) positiveInt(c.leaseMs, label + ".leaseMs", 120_000, 3_600_000);
  if(c.desktop!==undefined){if(c.desktop.driver==='cua-driver'){const desktop=platformDesktopTarget(c.desktop);validatePlatformConnection({...c,desktop});return {...c,desktop};}const desktop=windowsDesktopTarget(c.desktop);validateWindowsConnection({...c,desktop});return {...c,desktop};}
  return c;
}

export async function loadConfig(filename = "harness.config.json"): Promise<Config> {
  let raw: Record<string, unknown> = {};
  try { raw = JSON.parse(await readFile(filename, "utf8")); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  const cloudComputers=raw.cloudComputers===undefined?undefined:cloudProviderSchema.array().max(16).parse(raw.cloudComputers);
  if(cloudComputers&&new Set(cloudComputers.map(row=>row.id)).size!==cloudComputers.length)throw new Error('Cloud computer provider IDs must be distinct.');
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Configuration must be a JSON object");
  const model = process.env.MODEL_PROVIDER && process.env.MODEL_ID
    ? { provider: process.env.MODEL_PROVIDER, modelId: process.env.MODEL_ID }
    : modelRef(raw.model, "model");
  const computer = raw.computer === undefined ? undefined : computerConfig(raw.computer, 'computer');
  let browserProfiles: Config['browserProfiles'];
  if (raw.browserProfiles !== undefined) {
    if (!raw.browserProfiles || typeof raw.browserProfiles !== 'object' || Array.isArray(raw.browserProfiles)) throw new Error('browserProfiles must be an object.');
    browserProfiles = Object.fromEntries(Object.entries(raw.browserProfiles).map(([name, input]) => {
      if (!browserProfilePattern.test(name)) throw new Error('Use lowercase names for browser profiles.');
      return [name, computerConfig(input, 'browserProfiles.' + name)];
    }));
  }
  if (raw.dataDir !== undefined && typeof raw.dataDir !== "string") throw new Error("dataDir must be a string");
  const githubIssuePolling = raw.githubIssuePolling;
  if (githubIssuePolling !== undefined && (!Array.isArray(githubIssuePolling) ||
      githubIssuePolling.some(id => typeof id !== "string" || !/^[A-Za-z0-9_-]{1,120}$/.test(id)))) {
    throw new Error("githubIssuePolling must be an array of routine IDs.");
  }
  const githubIssueTokenEnv = raw.githubIssueTokenEnv;
  if (githubIssueTokenEnv !== undefined && (typeof githubIssueTokenEnv !== "string" || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(githubIssueTokenEnv))) {
    throw new Error("githubIssueTokenEnv must name an environment variable.");
  }
  const githubWebhooks = raw.githubWebhooks;
  if (githubWebhooks !== undefined && (!Array.isArray(githubWebhooks) || githubWebhooks.length > 64 ||
    githubWebhooks.some(entry => !entry || typeof entry !== 'object' || Array.isArray(entry) ||
      Object.keys(entry).some(key => !['routineId', 'secretEnv'].includes(key)) ||
      typeof entry.routineId !== 'string' || !/^[A-Za-z0-9_-]{1,120}$/.test(entry.routineId) ||
      typeof entry.secretEnv !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(entry.secretEnv)) ||
    new Set(githubWebhooks.map(entry => entry.routineId)).size !== githubWebhooks.length)) {
    throw new Error('githubWebhooks requires up to 64 unique routine IDs with secretEnv references.');
  }
  const eventWebhooks=raw.eventWebhooks;
  if(eventWebhooks!==undefined){
    if(!Array.isArray(eventWebhooks)||eventWebhooks.length>64)throw new Error('eventWebhooks requires up to 64 webhook configurations.');
    for(const entry of eventWebhooks){
      if(!entry||typeof entry!=='object'||Array.isArray(entry)||Object.keys(entry).some(key=>!['id','routineId','revision','type','secretEnv','eventIdPath','fields','payloadFilter'].includes(key))||
        ![entry.id,entry.routineId].every(id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(id))||!Number.isSafeInteger(entry.revision)||entry.revision<1||
        typeof entry.type!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,119}$/.test(entry.type)||typeof entry.secretEnv!=='string'||!/^[A-Za-z_][A-Za-z0-9_]*$/.test(entry.secretEnv)||
        !entry.fields||typeof entry.fields!=='object'||Array.isArray(entry.fields)||Object.keys(entry.fields).length<1||Object.keys(entry.fields).length>32||
        Object.keys(entry.fields).some(key=>!/^[A-Za-z0-9_-]{1,80}$/.test(key)||['__proto__','prototype','constructor'].includes(key)))throw new Error('A webhook requires an ID, original routine/revision/type, secret environment reference and 1 to 32 selected fields.');
      eventWebhookPath(entry.eventIdPath);for(const path of Object.values(entry.fields))eventWebhookPath(path);
      const filter=entry.payloadFilter;
      if(filter!==undefined&&filter!==null&&(!filter||typeof filter!=='object'||Array.isArray(filter)||Object.keys(filter).length>PAYLOAD_FILTER_MAX_FIELDS||Object.entries(filter).some(([field,value])=>field.length>200||typeof value!=='string'||value.length>200)))throw new Error('A webhook payload filter requires at most 10 dotted fields and string values of up to 200 characters.');
    }
    if(new Set(eventWebhooks.map(entry=>entry.id)).size!==eventWebhooks.length)throw new Error('Webhook endpoint IDs must be unique.');
  }
  if (raw.remoteOrigin !== undefined) {
    if (typeof raw.remoteOrigin !== 'string') throw new Error('remoteOrigin must be an HTTPS origin.');
    const origin = new URL(raw.remoteOrigin);
    if (origin.protocol !== 'https:' || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) throw new Error('remoteOrigin must be an HTTPS origin.');
  }
  let remoteComputers: RemoteComputer[] | undefined;
  if (raw.remoteComputers !== undefined) {
    if (!Array.isArray(raw.remoteComputers)) throw new Error("remoteComputers must be an array.");
    remoteComputers = raw.remoteComputers.map(entry => {
      const origin = typeof entry?.origin === "string" ? URL.parse(entry.origin) : null;
      if (typeof entry?.name !== "string" || !entry.name.trim() ||
        origin?.protocol !== "https:" || origin.href !== origin.origin + "/") {
        throw new Error("remoteComputers entries need a name and an HTTPS origin.");
      }
      let assistant:RemoteComputer['assistant'];
      if(entry.assistant!==undefined){
        const binding=entry.assistant;
        if(!binding||typeof binding!=='object'||Array.isArray(binding)||Object.keys(binding).some(key=>!['taskId','tokenEnv'].includes(key))||typeof binding.taskId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(binding.taskId)||typeof binding.tokenEnv!=='string'||!/^[A-Za-z_][A-Za-z0-9_]*$/.test(binding.tokenEnv))throw new Error('remoteComputers assistant needs the original named-chat taskId and pairing tokenEnv.');
        assistant={taskId:binding.taskId,tokenEnv:binding.tokenEnv};
      }
      return { name: entry.name.trim(), origin: origin.origin,...(assistant?{assistant}:{}) };
    });
    if (new Set(remoteComputers.map(computer => computer.origin)).size !== remoteComputers.length) {
      throw new Error("remoteComputers must contain unique origins.");
    }
  }
  const envName = /^[A-Za-z_][A-Za-z0-9_]*$/;
  let telegram: TelegramConfig | undefined;
  if (raw.telegram !== undefined) {
    const input = raw.telegram as Partial<TelegramConfig> | null;
    if (!input || typeof input !== "object" || Array.isArray(input) ||
      Object.keys(input).some(key => !["userId", "botTokenEnv", "pairingTokenEnv"].includes(key)) ||
      typeof input.userId !== "number" || !Number.isSafeInteger(input.userId) || input.userId < 1 ||
      typeof input.botTokenEnv !== "string" || !envName.test(input.botTokenEnv) ||
      typeof input.pairingTokenEnv !== "string" || !envName.test(input.pairingTokenEnv)) {
      throw new Error("telegram requires a private userId and botTokenEnv and pairingTokenEnv variable names.");
    }
    telegram = { userId: input.userId, botTokenEnv: input.botTokenEnv, pairingTokenEnv: input.pairingTokenEnv };
  }
  let discord: DiscordConfig | undefined;
  if (raw.discord !== undefined) {
    const input = raw.discord as Partial<DiscordConfig> | null;
    if (!input || typeof input !== "object" || Array.isArray(input) ||
      Object.keys(input).some(key => !["userId", "botTokenEnv", "pairingTokenEnv"].includes(key)) ||
      !discordSnowflake(input.userId) || typeof input.botTokenEnv !== "string" || !envName.test(input.botTokenEnv) ||
      typeof input.pairingTokenEnv !== "string" || !envName.test(input.pairingTokenEnv)) {
      throw new Error("discord requires a userId string and botTokenEnv and pairingTokenEnv variable names.");
    }
    discord = { userId: input.userId, botTokenEnv: input.botTokenEnv, pairingTokenEnv: input.pairingTokenEnv };
  }
  let slack: SlackConfig | undefined;
  if (raw.slack !== undefined) {
    const input = raw.slack as Partial<SlackConfig> | null;
    if (!input || typeof input !== "object" || Array.isArray(input) ||
      Object.keys(input).some(key => !["userId", "appTokenEnv", "botTokenEnv", "pairingTokenEnv"].includes(key)) ||
      typeof input.userId !== "string" || !/^[UW][A-Z0-9]{2,31}$/.test(input.userId) ||
      typeof input.appTokenEnv !== "string" || !envName.test(input.appTokenEnv) ||
      typeof input.botTokenEnv !== "string" || !envName.test(input.botTokenEnv) ||
      typeof input.pairingTokenEnv !== "string" || !envName.test(input.pairingTokenEnv)) {
      throw new Error("slack requires a private userId and appTokenEnv, botTokenEnv and pairingTokenEnv variable names.");
    }
    slack = { userId: input.userId, appTokenEnv: input.appTokenEnv, botTokenEnv: input.botTokenEnv, pairingTokenEnv: input.pairingTokenEnv };
  }
  let teams: TeamsConfig | undefined;
  if (raw.teams !== undefined) {
    const input = raw.teams as Partial<TeamsConfig> | null;
    const uuid = (value: unknown): value is string =>
      typeof value === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
    if (!input || typeof input !== "object" || Array.isArray(input) ||
      Object.keys(input).some(key => !["clientId", "tenantId", "userId", "clientSecretEnv", "pairingTokenEnv"].includes(key)) ||
      !uuid(input.clientId) || !uuid(input.tenantId) || !uuid(input.userId) ||
      typeof input.clientSecretEnv !== "string" || !envName.test(input.clientSecretEnv) ||
      typeof input.pairingTokenEnv !== "string" || !envName.test(input.pairingTokenEnv)) {
      throw new Error("teams requires clientId, tenantId and userId GUIDs and two token environment variable names.");
    }
    teams = { clientId: input.clientId.toLowerCase(), tenantId: input.tenantId.toLowerCase(), userId: input.userId.toLowerCase(),
      clientSecretEnv: input.clientSecretEnv, pairingTokenEnv: input.pairingTokenEnv };
  }
  const maxEstimatedCostUsd = raw.maxEstimatedCostUsd ?? 1;
  const appEventBroker = raw.appEventBroker === undefined ? undefined : appEventBrokerConfig(raw.appEventBroker);
  const appEventComposio=raw.appEventComposio===undefined?undefined:appEventComposioConfig(raw.appEventComposio);
  const gmailWatches=raw.gmailWatches===undefined?undefined:gmailWatchProfilesSchema.parse(raw.gmailWatches);
  const calendarWatches=raw.calendarWatches===undefined?undefined:calendarWatchProfilesSchema.parse(raw.calendarWatches);
  const workflowImages=raw.workflowImages===undefined?undefined:workflowImagesSchema.parse(raw.workflowImages);
  const workflowFal=raw.workflowFal===undefined?undefined:workflowFalSchema.parse(raw.workflowFal);
  if(workflowImages&&workflowFal?.imageModel)throw new Error('Choose workflowImages or workflowFal.imageModel for images; workflowFal.videoModel may coexist with workflowImages.');
  if(appEventBroker&&appEventComposio)throw new Error('Choose appEventBroker or appEventComposio for this host; keep previous subscription history under its original source scope.');
  const realtimeVoice=raw.realtimeVoice===undefined?undefined:realtimeVoiceConfig(raw.realtimeVoice);
  const nativeMobile=raw.nativeMobile===undefined?undefined:nativeMobileConfig(raw.nativeMobile);
  const domestic: Partial<Record<'feishu' | 'dingtalk' | 'wecom', DomesticChannelConfig>> = {};
  for (const channel of ['feishu', 'dingtalk', 'wecom'] as const) {
    if (raw[channel] === undefined) continue;
    const input = raw[channel] as Partial<DomesticChannelConfig> | null;
    if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).some(key => !['appId', 'userId', 'secretEnv', 'pairingTokenEnv', 'group', 'groups', 'privateChats', 'assistantChatTaskId'].includes(key)) ||
      typeof input.appId !== 'string' || !/^[A-Za-z0-9_-]{1,160}$/.test(input.appId) ||
      typeof input.userId !== 'string' || !/^[A-Za-z0-9_@.-]{1,160}$/.test(input.userId) ||
      typeof input.secretEnv !== 'string' || !envName.test(input.secretEnv) ||
      typeof input.pairingTokenEnv !== 'string' || !envName.test(input.pairingTokenEnv)) {
      throw new Error(channel + ' requires appId, the private user or group approver userId, secretEnv and pairingTokenEnv variable names.');
    }
    if(input.group!==undefined&&input.groups!==undefined||input.groups!==undefined&&(!Array.isArray(input.groups)||!input.groups.length||input.groups.length>32))throw new Error(channel+' requires either one group or 1–32 explicit groups.');
    if(input.assistantChatTaskId!==undefined&&(typeof input.assistantChatTaskId!=='string'||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(input.assistantChatTaskId)||input.group!==undefined||input.groups!==undefined||input.privateChats!==undefined))throw new Error(channel+' top-level assistantChatTaskId only pins its original single private route. Use per-route bindings for explicit groups/privateChats.');
    if(input.privateChats!==undefined&&(!Array.isArray(input.privateChats)||!input.privateChats.length||input.privateChats.length>32))throw new Error(channel+' privateChats requires 1–32 explicitly paired private users.');
    for(const chat of input.privateChats??[])if(!chat||typeof chat!=='object'||Array.isArray(chat)||Object.keys(chat).some(key=>!['userId','pairingTokenEnv','assistantChatTaskId'].includes(key))||typeof chat.userId!=='string'||!/^[A-Za-z0-9_@.-]{1,160}$/.test(chat.userId)||typeof chat.pairingTokenEnv!=='string'||!envName.test(chat.pairingTokenEnv)||typeof chat.assistantChatTaskId!=='string'||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(chat.assistantChatTaskId))throw new Error(channel+' private routes require one exact userId, pairing token environment name and original paired assistantChatTaskId.');
    if(new Set((input.privateChats??[]).map(chat=>chat.userId)).size!==(input.privateChats?.length??0))throw new Error(channel+' private user IDs must be distinct.');
    const groups=input.groups??(input.group===undefined?[]:[input.group]);
    for(const group of groups)if (!group || typeof group !== 'object' || Array.isArray(group) ||
      Object.keys(group).some(key => !['chatId', 'allowedUserIds', 'assistantChatTaskId', 'botOpenId', 'approverUserId', 'pairingTokenEnv'].includes(key)) ||
      typeof group.chatId !== 'string' || !/^[A-Za-z0-9_@.+=/-]{1,256}$/.test(group.chatId) ||
      typeof group.assistantChatTaskId !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(group.assistantChatTaskId) ||
      !Array.isArray(group.allowedUserIds) || !group.allowedUserIds.length || group.allowedUserIds.length > 200 ||
      group.allowedUserIds.some(id => typeof id !== 'string' || !/^[A-Za-z0-9_@.-]{1,160}$/.test(id)) ||
      group.approverUserId!==undefined&&(typeof group.approverUserId!=='string'||!/^[A-Za-z0-9_@.-]{1,160}$/.test(group.approverUserId)) ||
      group.pairingTokenEnv!==undefined&&(typeof group.pairingTokenEnv!=='string'||!envName.test(group.pairingTokenEnv)) ||
      new Set(group.allowedUserIds).size !== group.allowedUserIds.length || !group.allowedUserIds.includes(group.approverUserId??input.userId) ||
      (channel === 'feishu' ? !group.chatId.startsWith('oc_') || typeof group.botOpenId !== 'string' || !/^ou_[A-Za-z0-9_-]{1,157}$/.test(group.botOpenId) : group.botOpenId !== undefined)) {
      throw new Error(channel + ' group requires one chatId, a member allowlist containing its approver, the exact paired assistantChatTaskId and valid environment references; Feishu also requires botOpenId.');
    }
    if(new Set(groups.map(group=>group.chatId)).size!==groups.length)throw new Error(channel+' group chat IDs must be distinct.');
    const normalized=groups.map(group=>({chatId:group.chatId,allowedUserIds:[...group.allowedUserIds],assistantChatTaskId:group.assistantChatTaskId,
      ...(group.botOpenId?{botOpenId:group.botOpenId}:{}),...(group.approverUserId?{approverUserId:group.approverUserId}:{}),...(group.pairingTokenEnv?{pairingTokenEnv:group.pairingTokenEnv}:{})}));
    domestic[channel] = { appId: input.appId, userId: input.userId, secretEnv: input.secretEnv, pairingTokenEnv: input.pairingTokenEnv,
      ...(input.groups?{groups:normalized}:input.group?{group:normalized[0]}:{}),
      ...(input.privateChats?{privateChats:input.privateChats.map(chat=>({userId:chat.userId,pairingTokenEnv:chat.pairingTokenEnv,assistantChatTaskId:chat.assistantChatTaskId}))}:{}),
      ...(input.assistantChatTaskId?{assistantChatTaskId:input.assistantChatTaskId}:{}),
    };
  }
  if (typeof maxEstimatedCostUsd !== "number" || !Number.isFinite(maxEstimatedCostUsd) || maxEstimatedCostUsd <= 0) throw new Error("maxEstimatedCostUsd must be a positive number");
  return {
    dataDir: resolve(process.env.HARNESS_DATA_DIR ?? raw.dataDir as string ?? ".harness"),
    ...(appEventBroker ? { appEventBroker } : {}),
    ...(appEventComposio?{appEventComposio}:{}),
    ...(gmailWatches?{gmailWatches}:{}),
    ...(calendarWatches?{calendarWatches}:{}),
    ...(workflowImages?{workflowImages}:{}),
    ...(workflowFal?{workflowFal}:{}),
    ...(realtimeVoice?{realtimeVoice}:{}),
    ...(nativeMobile?{nativeMobile}:{}),
    ...domestic,
    port: positiveInt(process.env.HARNESS_PORT ? Number(process.env.HARNESS_PORT) : raw.port, "port", 4317, 65535),
    model, subagentModel: modelRef(raw.subagentModel, "subagentModel"),
    maxSubagents: positiveInt(raw.maxSubagents, "maxSubagents", 3, 16),
    maxDurationMs: positiveInt(raw.maxDurationMs, "maxDurationMs", 3_600_000),
    ...(raw.maxTotalTokens === undefined ? {} : { maxTotalTokens: positiveInt(raw.maxTotalTokens, "maxTotalTokens", 500_000) }),
    maxEstimatedCostUsd,
    compactAtTokens: positiveInt(raw.compactAtTokens, "compactAtTokens", 48_000),
    review: optionalBoolean(raw.review, "review", false),
    web: optionalBoolean(raw.web, "web", true),
    ...(optionalBoolean(raw.workspaceSnapshots, 'workspaceSnapshots', false) ? { workspaceSnapshots: true } : {}),
    ...(optionalBoolean(raw.deferOptionalTools, 'deferOptionalTools', false) ? { deferOptionalTools: true } : {}),
    learning: optionalBoolean(raw.learning, "learning", false),
    discovery: optionalBoolean(raw.discovery, "discovery", true),
    ...(optionalBoolean(raw.remotePush, "remotePush", false) ? { remotePush: true } : {}),
    ...(remoteComputers?.length ? { remoteComputers } : {}),
    ...(cloudComputers?.length?{cloudComputers}:{}),
    ...(telegram ? { telegram } : {}),
    ...(discord ? { discord } : {}),
    ...(slack ? { slack } : {}),
    ...(teams ? { teams } : {}),
    ...(githubIssuePolling ? { githubIssuePolling: [...new Set(githubIssuePolling)] } : {}),
    ...(githubIssueTokenEnv ? { githubIssueTokenEnv } : {}),
    ...(githubWebhooks ? { githubWebhooks: githubWebhooks.map(({ routineId, secretEnv }) => ({ routineId, secretEnv })) } : {}),
    ...(eventWebhooks?{eventWebhooks:eventWebhooks.map(({payloadFilter,...entry})=>{const filter=cleanPayloadFilter(payloadFilter);return {...entry,fields:{...entry.fields},...(filter?{payloadFilter:filter}:{})};})}:{}),
    maxReworks: raw.maxReworks === 0 ? 0 : positiveInt(raw.maxReworks, "maxReworks", 3, 20),
    maxStalls: positiveInt(raw.maxStalls, "maxStalls", 2, 20),
    computer,
    ...(browserProfiles ? { browserProfiles } : {}),
    ...(typeof raw.remoteOrigin === 'string' ? {remoteOrigin:new URL(raw.remoteOrigin).origin} : {}),
  };
}
