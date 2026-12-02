import { createHash, randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { awaitWithContext, BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { createModels } from "@earendil-works/pi-ai";
import { createRegistry, defineDoc, defineDocFamily, defineExtension, defineTask, Harness, type ConversationId, type Cursor, type JsonObject, type Tx } from "@earendil-works/pi-durable";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { acceptanceChecks, type AcceptanceCheck } from "./checks.js";
import { localEnvironment, shellEnvironment } from "./execution.js";
import { latestRoutineTime, nextRoutineTime, normalizeRoutineSchedule, routineTiming, type RoutineTiming, type RoutineSchedule } from "./routine-schedule.js";
import type { LocalRuntime } from "./runtime.js";
import { normalizeMcpPrecheck,normalizeMcpWatch,type McpWatch,type McpWatchChange, type McpPrecheck, type McpTools } from "./mcp-tools.js";
import { githubIssueTarget, githubPullRequestEvents, githubPullRequestTarget, type GithubIssue, type GithubPullRequest } from "./github-routine-events.js";
import type { AccountRefusal } from './routine-account-backoff.js';
import { gmailSearchQuery, type ProjectGmail, type RoutineGmailBinding, type RoutineGmailMatch } from './project-gmail.js';
import type { CalendarReminder, ProjectCalendars } from './project-calendars.js';
import { assistantCollaboratorRef, assistantRef, type AssistantCollaboratorRef, type AssistantRef, type Assistants } from './assistants.js';
import { normalizeRoutineHttp, sampleRoutineHttp, type RoutineHttpCheck, type RoutineHttpNetwork } from './routine-http.js';
import { workflowObjectInput } from './workflow-context.js';
import { redactCredentials } from './util.js';
import { normalizeRoutineFiles,sampleRoutineFiles,routineFilesChange,type RoutineFilesCheck,type RoutineFilesSample,type RoutineFilesChange } from './routine-files.js';

export { nextRoutineTime, type RoutineSchedule } from "./routine-schedule.js";

export type RoutineBudget = {
  maxEstimatedCostUsd: number;
  maxDurationMs: number;
  maxTotalTokens?: number;
};
export type RoutineRoomTarget = { id: string; revision: number; memberId: string };
export type RoutineRoomRun = RoutineRoomTarget & { turnId: string };
export type RoutineWorkflowTarget = { id: string; revision: number; scope?: AssistantCollaboratorRef[];input?:JsonObject };
export type RoutinePreviousRun={occurrenceId:string;completedAt:number;summary:string;truncated?:true;taskId?:string;room?:RoutineRoomRun};
export type RoutineMessageWatch={taskId:string;keyword:string};
export type RoutineMessageObservation={taskId:string;submissionId:number;text:string};
export type NativeRoutineOrigin={pairingId:string;roomId:string;grantId:string;localId:string};
export type EventIdentity = { source: string; type: string; eventId: string; issue?: GithubIssue; pullRequest?: GithubPullRequest;gmail?:{messageIds:string[]};calendar?:{events:Pick<CalendarReminder,'id'|'start'>[]};files?:RoutineFilesChange;mcp?:McpWatchChange;webhook?:{id:string;deliveryId:string;data:EventData};message?:RoutineMessageObservation&{sha256:string} };
type EventData = Record<string, string | number | boolean | null>;
type RoutineEvent = { source: string; type: string; equals: EventData };

export type RoutineInput = {
  id?: string;
  action: "notify" | "task" | "room";
  objective: string;
  workspace?: string;
  assistant?: AssistantRef;
  reportTo?: string;
  room?: RoutineRoomTarget;
  workflow?: RoutineWorkflowTarget;
  originChat?: string;
  originNative?:NativeRoutineOrigin;
  acceptance?: AcceptanceCheck[];
  schedule: RoutineSchedule;
  missedPolicy?: "run_once" | "skip";
  budgetPolicy?: "pause" | "skip";
  overlapPolicy?: "skip";
  notifyOnChange?: boolean;
  budget?: RoutineBudget;
  precheck?: { command: string[] } | { mcp: McpPrecheck } | { gmail: { query: string } } | { calendar: { withinMinutes: number } } | { http: RoutineHttpCheck } | {files:RoutineFilesCheck} | {tool:McpWatch};
  activity?: { withinMinutes: number; minIntervalMinutes: number };
  accountBackoff?: true;
  continuity?:boolean;
  event?: RoutineEvent;
  message?:RoutineMessageWatch;
};

type RoutineDefinition = Omit<RoutineInput, "id" | "acceptance" | "missedPolicy" | "budgetPolicy" | "notifyOnChange"> & {
  acceptance: AcceptanceCheck[];
  missedPolicy: NonNullable<RoutineInput["missedPolicy"]>;
  budgetPolicy: NonNullable<RoutineInput["budgetPolicy"]>;
  notifyOnChange: boolean;
};
// Keep the existing receipt field names on disk for HTTP and file change watches.
type HttpPending = { id: string; taskId?: string; room?: RoutineRoomRun; action: RoutineInput['action']; scheduledAt: string; sha256: string;fileSnapshot?:RoutineFilesSample };

export type RoutineOccurrence = Omit<RoutineDefinition, "schedule" | "missedPolicy" | "overlapPolicy" | "event" | "room"> & {
  id: string;
  routineId: string;
  revision: number;
  scheduledAt: string;
  taskId?: string;
  room?: RoutineRoomRun;
  trigger?: "manual" | "event";
  event?: EventIdentity;
  timing?: RoutineTiming;
  gmailMailbox?: RoutineGmailBinding;
  gmail?: RoutineGmailMatch;
  calendarSource?: { fingerprint: string;id?:string };
  calendar?: CalendarReminder[];
  httpPending?: HttpPending[];
  fileSnapshot?:RoutineFilesSample;
  files?:RoutineFilesChange;
  toolWatch?:McpWatchChange;
  previousRun?:RoutinePreviousRun;
};

export type RoutineExecution =
  | { status?: "started"; taskId: string; startedAt?: number }
  | { status: 'started'; room: RoutineRoomRun; startedAt?: number }
  | { status: "notified" | "budget_exhausted" };

type PrecheckResult =
  | { status: "baseline" | "changed" | "unchanged" | "pending"; sha256: string }
  | { status: "failed" | "interrupted"; detail: string };
type ActivityResult = { status: "allowed" | "inactive" | "cooldown" | "failed"; checkedAt: number; lastUserAt?: number; lastStartedAt?: number };
type AccountCooldown = { failures: number; until: number; code: AccountRefusal };

type TaskOverview = Omit<Awaited<ReturnType<LocalRuntime["taskOverview"]>>, "createdAt"> & { createdAt?: number };
type TaskState = TaskOverview["status"];
type StartedOccurrence = { occurrenceId: string; taskId?: string; room?: RoutineRoomRun };
type RoutineRoomOverview = { status: TaskState; roomStatus: string; createdAt?: number; summary?: string; modelRefusal?: TaskOverview['modelRefusal'] };

type Receipt = Pick<RoutineOccurrence, "id" | "scheduledAt" | "trigger" | "event"> & {
  status: "claimed" | "notified" | "started" | "budget_exhausted" | "skipped" | "failed" | "interrupted";
  taskId?: string;
  room?: RoutineRoomRun;
  detail?: string;
  timing?: RoutineTiming;
  precheck?: PrecheckResult;
  gmail?: { messageIds: string[] };
  calendar?: CalendarReminder[];
  files?:RoutineFilesChange;
  toolWatch?:McpWatchChange;
  activity?: ActivityResult;
  startedAt?: number;
  accountCooldown?: AccountCooldown;
  blockedBy?: StartedOccurrence & { status: TaskState };
  eventFingerprint?: string;
  previousRun?:RoutinePreviousRun;
};

export type RoutineOccurrenceRecord = Receipt & {
  routineId: string;
  revision: number;
  action: RoutineInput['action'];
  objective: string;
  missedPolicy: 'run_once' | 'skip';
  budgetPolicy: 'pause' | 'skip';
  budget?: RoutineBudget;
  assistant?: AssistantRef;
  reportTo?: string;
  recordedAt: number;
  workflow?: RoutineWorkflowTarget;
  workspace?:string;
  roomTarget?:RoutineRoomTarget;
  originChat?:string;
};
export type RoutineHistoryRecord = RoutineOccurrenceRecord & {
  sequence: number;
  taskStatus?: TaskState | "missing";
  taskReason?: string;
  taskQuestion?: string;
  taskSummary?: string;
  roomStatus?: string;
  roomSummary?: string;
};
const occurrenceEntryKind='local.routine.occurrence';
type RoutineUpdate = { expectedRevision: number; requestId: string;inputFingerprint?:string;expectedStatus?:'scheduled'|'paused' };

function checkRoutineSource(binding:{gmailMailbox?:RoutineGmailBinding;calendarSource?:{fingerprint:string}},expected?:string) {
  if(expected!==undefined&&(binding.gmailMailbox??binding.calendarSource)?.fingerprint!==expected)throw new RoutineError(409,'The original application source changed. Read its current source and explicitly select it again.');
}
type UpdateReceipt = { routineId: string; requestId: string; fingerprint: string; result: Routine };

async function updateReceipt(tx: Tx, conversationId: ConversationId, routineId: string, requestId: string) {
  let cursor: Cursor | undefined;
  do {
    const page = await tx.scanEntries({ conversationId, order: 'descending' }, 200, cursor);
    for (const entry of page.items) if (entry.kind === 'local.routine.update') {
      const value = entry.data as UpdateReceipt;
      if (value.routineId === routineId && value.requestId === requestId) return value;
    }
    cursor = page.next;
  } while (cursor);
}

function validateMutation(request?: RoutineUpdate) {
  if (request && (!Number.isSafeInteger(request.expectedRevision) || request.expectedRevision < 1 ||
    typeof request.requestId !== 'string' || !/^[A-Za-z0-9_-]{1,120}$/.test(request.requestId)||request.inputFingerprint!==undefined&&!/^[a-f0-9]{64}$/.test(request.inputFingerprint)||
    request.expectedStatus!==undefined&&!['scheduled','paused'].includes(request.expectedStatus))) {
    throw new RoutineError(400, 'Provide an expected revision and valid update request ID.');
  }
}

async function replayMutation(tx: Tx, conversationId: ConversationId, routineId: string, request: RoutineUpdate | undefined, action: string) {
  if (!request) return;
  const receipt = await updateReceipt(tx, conversationId, routineId, request.requestId);
  if (receipt && receipt.fingerprint !== JSON.stringify([action, request.expectedRevision])) throw new RoutineError(409, 'This request already has different content.');
  return receipt?.result;
}

async function recordMutation(tx: Tx, conversationId: ConversationId, request: RoutineUpdate | undefined, action: string, result: Routine) {
  if (request) await tx.appendEntry(conversationId, { kind: 'local.routine.update', data: {
    routineId: result.id, requestId: request.requestId, fingerprint: JSON.stringify([action, request.expectedRevision]), result,
  } });
  return result;
}

async function recordOccurrence(tx:Tx,conversationId:ConversationId,rule:StoredRoutine,receipt:Receipt,recordedAt:number) {
  const data:RoutineOccurrenceRecord={...receipt,routineId:rule.id,revision:rule.revision,action:rule.action,objective:rule.objective,
    missedPolicy:rule.missedPolicy,budgetPolicy:rule.budgetPolicy,...(rule.budget ? {budget:rule.budget} : {}),
    ...(rule.assistant ? { assistant: { ...rule.assistant } } : {}),...(rule.reportTo ? { reportTo: rule.reportTo } : {}),
    ...(rule.workflow ? { workflow: snapshot(rule.workflow) } : {}),...(rule.workspace?{workspace:rule.workspace}:{}),...(rule.room?{roomTarget:{...rule.room}}:{}),...(rule.originChat?{originChat:rule.originChat}:{}),recordedAt};
  await tx.appendEntry(conversationId,{kind:occurrenceEntryKind,data});
  return data;
}

async function interruptManual(tx: Tx, conversationId: ConversationId, rule: StoredRoutine, now: number) {
  const manual = rule.manual;
  if (!manual || manual.budgetSettled) return;
  const claim = manual.claim;
  const precheck = claim?.precheckResult;
  const admissionPossible = claim && (!claim.precheck || precheck?.status === "changed");
  await recordOccurrence(tx, conversationId, rule, {
    id: manual.accepted.id, scheduledAt: manual.accepted.scheduledAt, trigger: manual.accepted.trigger, status: "interrupted",
    ...(manual.accepted.event ? { event: manual.accepted.event } : {}),
    ...(admissionPossible ? executionRef(manual.accepted) : {}),
    ...(precheck ? { precheck } : {}),
    ...(claim?.gmail ? { gmail: { messageIds: claim.gmail.messageIds } } : {}),
    ...(claim?.calendar ? { calendar: claim.calendar } : {}),
    ...(claim?.files?{files:claim.files}:{}),
    ...(claim?.toolWatch?{toolWatch:claim.toolWatch}:{}),
    detail: !claim ? "The rule changed before this run could begin."
      : admissionPossible ? "The run was interrupted during admission. Its task may already have started."
      : "The run was interrupted during precheck. The check may have had effects.",
  }, now);
}

async function interruptWatchClaim(tx: Tx, conversationId: ConversationId, rule: StoredRoutine, now: number) {
  const claim = rule.claim;
  if (!claim?.gmail && !claim?.calendar && !(claim?.precheck && ('http' in claim.precheck||'files' in claim.precheck||'tool' in claim.precheck))) return;
  await recordOccurrence(tx, conversationId, rule, {
    id: claim.id, scheduledAt: claim.scheduledAt, status: 'interrupted',
    ...(claim.gmail ? { gmail: { messageIds: claim.gmail.messageIds } } : {}),
    ...(claim.calendar ? { calendar: claim.calendar } : {}),
    ...(claim.files?{files:claim.files}:{}),
    ...(claim.toolWatch?{toolWatch:claim.toolWatch}:{}),
    ...(claim.precheckResult ? { precheck: claim.precheckResult } : {}),
    ...(claim.action !== 'notify' ? executionRef(claim) : {}),
    ...(claim.timing ? { timing: claim.timing } : {}),
    detail: claim.gmail ? 'The Gmail matches were saved before the rule was interrupted during delivery.'
      : claim.calendar ? 'The calendar events were saved before the rule was interrupted during delivery.'
      : 'The change check was interrupted. Inspect its original task or notification receipt.',
  }, now);
}

async function manualReceipt(tx: Tx, conversationId: ConversationId, routineId: string, requestKey: string) {
  let cursor: Cursor | undefined;
  do {
    const page = await tx.scanEntries({ conversationId, order: "descending" }, 200, cursor);
    for (const entry of page.items) {
      if (entry.kind !== occurrenceEntryKind) continue;
      const data = entry.data as RoutineOccurrenceRecord;
      if ((data.trigger === "manual" && data.status === "claimed" || data.trigger === "event" && data.eventFingerprint) &&
        data.routineId === routineId && data.id.endsWith("/" + requestKey)) return data;
    }
    cursor = page.next;
  } while (cursor);
}

async function recordedOccurrence(tx:Tx,conversationId:ConversationId,id:string) {
  let record:RoutineOccurrenceRecord|undefined,cursor:Cursor|undefined;
  do {
    const page=await tx.scanEntries({conversationId,order:'descending'},200,cursor);
    for(const entry of page.items) if(entry.kind===occurrenceEntryKind && entry.data && typeof entry.data==='object' && !Array.isArray(entry.data) && entry.data.id===id) {
      const value=entry.data as RoutineOccurrenceRecord;
      record ??= value;
      if(value.status==='budget_exhausted') return {record,budgetRecorded:true};
    }
    cursor=page.next;
  } while(cursor);
  return {record,budgetRecorded:false};
}

export type Routine = RoutineDefinition & {
  id: string;
  revision: number;
  status: "scheduled" | "paused" | "completed" | "cancelled";
  nextRunAt?: string;
  nextTiming?: RoutineTiming;
  lastOccurrence?: Receipt;
  accountCooldown?: AccountCooldown;
};

type TimerId = Parameters<Harness["abortTask"]>[0];
type Claim = RoutineOccurrence & { precheckResult?: PrecheckResult; activityResult?: ActivityResult };
type StoredRoutine = Routine & {
  timerId?: TimerId;
  claim?: Claim;
  manual?: { timerId: TimerId; accepted: Receipt; claim?: Claim; budgetSettled?: true };
  lastPrecheckSha256?: string;
  lastPrecheckScheduledAt?: string;
  gmailMailbox?: RoutineGmailBinding;
  gmailBaseline?: true;
  calendarSource?: { fingerprint: string;id?:string };
  lastStarted?: StartedOccurrence;
  lastStartedAt?: number;
  lastAccountResult?: string;
  firstSlotAfterResume?: string;
  pendingHttp?: HttpPending[];
  lastFilesSnapshot?:RoutineFilesSample;
  messageCursor?:number;
  messageProblem?:string;
};

export interface LocalRoutineOptions {
  dataDir: string;
  execute(occurrence: RoutineOccurrence, signal: AbortSignal): Promise<RoutineExecution>;
  taskOverview?(taskId: string): Promise<TaskOverview | undefined>;
  roomOverview?(run: RoutineRoomRun): Promise<RoutineRoomOverview | undefined>;
  mcp?: Pick<McpTools, "validatePrecheck" | "samplePrecheck">&Partial<Pick<McpTools,'sampleWatch'>>;
  gmail?: Pick<ProjectGmail, "watchMailbox" | "watchMessageIds">;
  calendar?: Pick<ProjectCalendars, "watchCalendar" | "upcomingReminders">;
  assistants?: Pick<Assistants, 'select'>;
  validateReportTo?(workspace: string, taskId: string,continuity?:boolean): Promise<void>;
  validateRoom?(workspace: string, room: RoutineRoomTarget, workflow?:RoutineWorkflowTarget): Promise<void>;
  validateWorkflow?(workspace: string, room: RoutineRoomTarget, workflow: RoutineWorkflowTarget, originChat?: string,binding?:Pick<RoutineInput,'schedule'|'event'|'message'>): Promise<void>;
  validateMessageSource?(workspace:string,taskId:string):Promise<number>;
  http?: RoutineHttpNetwork;
  httpApplied?(pending: HttpPending): Promise<boolean>;
  lastUserActivity?(workspace: string): Promise<number | undefined>;
  previousRun?(occurrence:RoutineOccurrence):Promise<RoutinePreviousRun|null>;
  deferExecutionUntil?(): Promise<number | undefined>;
  now?: () => number;
  setTimer?: (callback: () => void, delayMs: number, options: { readonly background: boolean }) => (() => void) | undefined;
}

export class RoutineError extends Error {
  constructor(readonly status: 400 | 404 | 409, message: string) {
    super(message);
  }
}

const routinesDoc = defineDoc({
  scope: "session",
  kind: "local.routines",
  version: 1,
  initial: (): { rules: Record<string, StoredRoutine>;retired?:Record<string,true>;creationReceipts?:Record<string,{fingerprint:string;result:Routine}> } => ({ rules: {} }),
  checkpointWhen: () => true,
});

const observedGmail = defineDocFamily<{ seen: boolean }, null>({
  scope: 'session', family: true, kind: 'local.routine.gmail-observed', version: 1,
  initial: () => ({ seen: false }), checkpointWhen: () => true,
});

const observedCalendar = defineDocFamily<{ seen: boolean }, null>({
  scope: 'session', family: true, kind: 'local.routine.calendar-observed', version: 1,
  initial: () => ({ seen: false }), checkpointWhen: () => true,
});

type TimerInput = { routineId: string; revision: number; firstAt: number; manual?: RoutineOccurrence };
type TimerCheckpoint = { phase: "wait"; at: number } | { phase: "deliver"; at: number };
type Session = { harness: Harness; conversationId: ConversationId; timer: ReturnType<typeof makeTimer> };
const completed = { status: "terminal", outcome: { status: "completed", result: null } } as const;
const context = BACKGROUND_CONTEXT;
const keyFor = (id: string) => "routine:" + id;

function snapshot<T>(value: T): T {
  return value === undefined ? value : JSON.parse(JSON.stringify(value)) as T;
}

function toRoutine({ timerId: _timer, claim: _claim, manual: _manual, lastPrecheckSha256: _baseline, lastPrecheckScheduledAt: _sample,
  gmailMailbox: _mailbox, gmailBaseline: _gmailBaseline, calendarSource: _calendar, lastStarted: _lastStarted, lastStartedAt: _lastStartedAt,
  lastAccountResult: _accountResult, firstSlotAfterResume: _resumed, pendingHttp: _pendingHttp,lastFilesSnapshot:_files,messageCursor:_messageCursor,messageProblem:_messageProblem, ...routine }: StoredRoutine): Routine {
  const nextTiming=routine.nextRunAt ? routineTiming(routine.schedule,Date.parse(routine.nextRunAt)) : undefined;
  return { ...routine, notifyOnChange: routine.notifyOnChange ?? false,...(nextTiming ? {nextTiming} : {}) };
}

function inputId(value: string | undefined): string {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,120}$/.test(value)) {
    throw new RoutineError(400, "A routine ID must contain 1 to 120 letters, digits, hyphens, or underscores.");
  }
  return value;
}

function eventData(value: unknown, nonempty = false): EventData {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new RoutineError(400, "Event fields must be a scalar object.");
  const entries = Object.entries(value);
  if (entries.length > 32 || (nonempty && !entries.length) || entries.some(([key, item]) =>
    !/^[A-Za-z0-9_-]{1,80}$/.test(key) || !(item === null || typeof item === "boolean" ||
      typeof item === "number" && Number.isFinite(item) || typeof item === "string" && item.length <= 1024))) {
    throw new RoutineError(400, "An event supports up to 32 scalar fields and 1024 characters per value.");
  }
  return Object.fromEntries(entries.sort(([a], [b]) => a.localeCompare(b)));
}

function eventName(value: unknown): string {
  if (typeof value !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,119}$/.test(value)) {
    throw new RoutineError(400, "An event source or type must be a name of at most 120 characters.");
  }
  return value;
}

function eventRule(value: RoutineEvent): RoutineEvent {
  if (!value || Object.keys(value).some(key => !["source", "type", "equals"].includes(key))) throw new RoutineError(400, "Invalid event filter.");
  return { source: eventName(value.source), type: eventName(value.type), equals: eventData(value.equals, true) };
}

function definition(input: RoutineInput): RoutineDefinition {
  if (!input || !['task', 'notify', 'room'].includes(input.action)) {
    throw new RoutineError(400, "A routine action must be task, room or notify.");
  }
  if (typeof input.objective !== "string" || !input.objective.trim()) {
    throw new RoutineError(400, "A routine objective is required.");
  }
  if (input.workspace !== undefined && (typeof input.workspace !== "string" || !input.workspace.trim())) {
    throw new RoutineError(400, "A routine workspace must be a directory path.");
  }
  const assistant = input.assistant === undefined ? undefined : assistantRef(input.assistant);
  if (assistant && (input.action !== 'task' || !input.workspace)) throw new RoutineError(400, 'Select an assistant only for a task with an explicit project workspace.');
  if (input.reportTo !== undefined && (input.action !== 'task' || !input.workspace || typeof input.reportTo !== 'string' ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(input.reportTo))) {
    throw new RoutineError(400, 'A report target must be an original local chat UUID for a project task.');
  }
  const room = input.room;
  if (room !== undefined && (input.action !== 'room' || !room || Object.keys(room).some(key => !['id', 'revision', 'memberId'].includes(key)) ||
    typeof room.id !== 'string' || !/^[a-f0-9-]{36}$/.test(room.id) || typeof room.memberId !== 'string' || !room.memberId ||
    !Number.isSafeInteger(room.revision) || room.revision < 1)) throw new RoutineError(400, 'Provide an existing room, revision and member ID.');
  if (input.action === 'room' && (!room || !input.workspace || !input.budget || input.objective.trim().length > 8000 ||
    input.acceptance?.length || input.notifyOnChange)) throw new RoutineError(400, 'A room routine requires a project, target, per-run budget and message up to 8000 characters, without task acceptance or change notifications.');
  if (input.originChat !== undefined && (input.action !== 'room' || typeof input.originChat !== 'string' ||
    !/^[a-f0-9-]{36}$/.test(input.originChat))) throw new RoutineError(400, 'Provide an original local chat for this room routine.');
  const native=input.originNative;
  if(native&&(input.action!=='room'||!room||Object.keys(native).some(key=>!['pairingId','roomId','grantId','localId'].includes(key))||!/^[a-f0-9]{64}$/.test(native.pairingId)||native.roomId!==room.id||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(native.grantId)||!/^[a-z][a-z0-9-]{0,47}$/.test(native.localId)))throw new RoutineError(400,'Keep the original native routine identity and scope.');
  const selectedWorkflow = input.workflow;
  let workflow: RoutineWorkflowTarget | undefined;
  if (selectedWorkflow !== undefined) {
    if (input.action !== 'room' || !room || !selectedWorkflow || typeof selectedWorkflow !== 'object' || Array.isArray(selectedWorkflow) ||
      Object.keys(selectedWorkflow).some(key => !['id', 'revision', 'scope','input'].includes(key)) || typeof selectedWorkflow.id !== 'string' ||
      !/^[a-z][a-z0-9-]{0,47}$/.test(selectedWorkflow.id) || !Number.isSafeInteger(selectedWorkflow.revision) || selectedWorkflow.revision < 1 ||
      selectedWorkflow.scope !== undefined && (!Array.isArray(selectedWorkflow.scope) || selectedWorkflow.scope.length < 2 || selectedWorkflow.scope.length > 8)) {
      throw new RoutineError(400, 'A workflow requires a room and an exact saved workflow ID/revision with optional complete member scope.');
    }
    const scope = selectedWorkflow.scope?.map(assistantCollaboratorRef);
    if (scope?.some(member => !member.workspace) || scope && new Set(scope.map(member => member.id)).size !== scope.length) {
      throw new RoutineError(400, 'Declare distinct workflow scope members with their original revisions and workspaces.');
    }
    workflow = { id: selectedWorkflow.id, revision: selectedWorkflow.revision, ...(scope ? { scope } : {}),
      ...(selectedWorkflow.input===undefined?{}:{input:workflowObjectInput(selectedWorkflow.input)}) };
  }
  let message:RoutineMessageWatch|undefined;
  if(input.message!==undefined){const selected=input.message;
    if(input.action!=='room'||!workflow||!input.workspace||!selected||typeof selected!=='object'||Array.isArray(selected)||Object.keys(selected).some(key=>!['taskId','keyword'].includes(key))||
      typeof selected.taskId!=='string'||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(selected.taskId)||typeof selected.keyword!=='string'||!selected.keyword.trim()||selected.keyword.length>200||/[\p{Cc}]/u.test(selected.keyword))throw new RoutineError(400,'A message trigger needs one original project chat, a bounded keyword and an exact workflow/per-run budget.');
    message={taskId:selected.taskId,keyword:selected.keyword.trim()};
  }
  const selectedEvent=message?{source:'message',type:'user.message',equals:{chatId:message.taskId,keywordMatched:true}}:input.event;
  if(message&&input.event!==undefined&&JSON.stringify(eventRule(input.event))!==JSON.stringify(eventRule(selectedEvent!)))throw new RoutineError(400,'Message trigger filters are derived from the exact source chat and keyword.');
  if(!message&&input.event?.source==='message')throw new RoutineError(400,'Only a native message watch may receive original chat input.');
  let schedule: RoutineSchedule;
  let acceptance: AcceptanceCheck[];
  try {
    schedule = normalizeRoutineSchedule(input.schedule);
    acceptance = acceptanceChecks(input.acceptance ?? []);
  } catch (error) {
    throw new RoutineError(400, error instanceof Error ? error.message : "Invalid routine schedule.");
  }
  if (schedule.kind === "event" && selectedEvent === undefined) {
    throw new RoutineError(400, "An event-only routine requires an event filter.");
  }
  if(message&&schedule.kind!=='event')throw new RoutineError(400,'A message watch uses an event-only native schedule.');
  if(input.continuity!==undefined&&(typeof input.continuity!=='boolean'||input.continuity&&(input.action==='notify'||!input.workspace||schedule.kind==='once')))throw new RoutineError(400,'Continuity requires a recurring project task or team and an explicit boolean.');
  const missedPolicy = input.missedPolicy === undefined
    ? (schedule.kind === "once" ? "run_once" : "skip")
    : input.missedPolicy;
  if (missedPolicy !== "run_once" && missedPolicy !== "skip") {
    throw new RoutineError(400, "A routine missed policy must be run_once or skip.");
  }
  const budgetPolicy = input.budgetPolicy === undefined ? "pause" : input.budgetPolicy;
  if (budgetPolicy !== "pause" && budgetPolicy !== "skip") {
    throw new RoutineError(400, "A routine budget policy must be pause or skip.");
  }
  const activity = input.activity;
  if (activity !== undefined && (!activity || typeof activity !== "object" || Array.isArray(activity) ||
    input.action === "notify" || !input.workspace || input.event !== undefined || ["once", "event"].includes(schedule.kind) ||
    Object.keys(activity).some(key => !["withinMinutes", "minIntervalMinutes"].includes(key)) ||
    ![activity.withinMinutes, activity.minIntervalMinutes].every(value => Number.isSafeInteger(value) && value >= 1 && value <= 43_200))) {
    throw new RoutineError(400, "An activity gate requires a recurring project task and minute limits from 1 to 43,200.");
  }
  if (input.accountBackoff !== undefined && (input.accountBackoff !== true || input.action === 'notify' || !input.workspace ||
    input.event !== undefined || ['once', 'event'].includes(schedule.kind))) throw new RoutineError(400, 'Account backoff requires a recurring project task and the value true.');
  let overlapPolicy = input.overlapPolicy ?? (activity || input.accountBackoff||input.continuity ? "skip" : undefined);
  if (overlapPolicy !== undefined && (overlapPolicy !== "skip" || input.action === "notify" || schedule.kind === "once")) {
    throw new RoutineError(400, "The skip overlap policy requires a recurring task.");
  }
  if (input.notifyOnChange !== undefined && typeof input.notifyOnChange !== "boolean") {
    throw new RoutineError(400, "The notifyOnChange setting must be a boolean.");
  }
  let precheck = input.precheck;
  if (precheck !== undefined) {
    if (!precheck || typeof precheck !== "object" || Array.isArray(precheck) || !input.workspace ||
      Object.keys(precheck).length !== 1) throw new RoutineError(400, "A precheck requires a workspace and exactly one check.");
    if('tool' in precheck) {
      if(schedule.kind==='once'||schedule.kind==='event'||input.event!==undefined)throw new RoutineError(400,'An application watch requires a recurring project rule without external events.');
      try{precheck={tool:normalizeMcpWatch(precheck.tool)};}catch(error){throw new RoutineError(400,(error as Error).message);}
      if(input.action!=='notify')overlapPolicy??='skip';
    } else if('files' in precheck) {
      if(schedule.kind==='once'||schedule.kind==='event'||input.event!==undefined)throw new RoutineError(400,'A file watch requires a recurring project rule without external events.');
      try{precheck={files:normalizeRoutineFiles(precheck.files)};}catch(error){throw new RoutineError(400,(error as Error).message);}
      if(input.action!=='notify')overlapPolicy??='skip';
    } else if ('http' in precheck) {
      if (schedule.kind === 'once' || schedule.kind === 'event' || input.event !== undefined) throw new RoutineError(400, 'An HTTP precheck requires a recurring project rule.');
      try { precheck = { http: normalizeRoutineHttp(precheck.http) }; }
      catch (error) { throw new RoutineError(400, (error as Error).message); }
      if (input.action !== 'notify') overlapPolicy ??= 'skip';
    } else if ("gmail" in precheck) {
      const value = precheck.gmail;
      if (schedule.kind === 'once' || schedule.kind === 'event' || input.event !== undefined ||
        !value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 1 || !Object.hasOwn(value,'query')) {
        throw new RoutineError(400, 'A Gmail precheck requires a recurring project rule and a search query.');
      }
      precheck = { gmail: { query: gmailSearchQuery(value.query) } };
    } else if ("calendar" in precheck) {
      const value = precheck.calendar;
      if (schedule.kind === 'once' || schedule.kind === 'event' || input.event !== undefined ||
          !value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 1 ||
          !Number.isSafeInteger(value.withinMinutes) || value.withinMinutes < 1 || value.withinMinutes > 1440) {
        throw new RoutineError(400, 'A calendar precheck requires a recurring project rule and a lead time of 1 to 1440 minutes.');
      }
      precheck = { calendar: { withinMinutes: value.withinMinutes } };
    } else if (input.action === 'notify') throw new RoutineError(400, 'Command and MCP prechecks require a task or room.');
    else if ("mcp" in precheck) precheck = { mcp: normalizeMcpPrecheck(precheck.mcp) };
    else if ("command" in precheck && Array.isArray(precheck.command) && precheck.command.length <= 64 &&
      typeof precheck.command[0] === "string" && precheck.command[0].trim() &&
      precheck.command.every(arg => typeof arg === "string" && !arg.includes("\0")) && precheck.command.join("").length <= 16_000) {
      precheck = { command: [...precheck.command] };
    } else throw new RoutineError(400, "A precheck requires a command argument array or a tested MCP tool.");
  }
  const budget = input.budget;
  if (budget !== undefined && (
    !budget || input.action === "notify" ||
    !Number.isFinite(budget.maxEstimatedCostUsd) || budget.maxEstimatedCostUsd <= 0 ||
    !Number.isSafeInteger(budget.maxDurationMs) || budget.maxDurationMs <= 0 ||
    (budget.maxTotalTokens !== undefined && (!Number.isSafeInteger(budget.maxTotalTokens) || budget.maxTotalTokens <= 0))
  )) {
    throw new RoutineError(400, "A task budget must have positive cost and duration limits and an optional positive token limit.");
  }
  return {
    action: input.action,
    objective: input.objective.trim(),
    ...(input.workspace ? { workspace: precheck||input.continuity ? resolve(input.workspace.trim()) : input.workspace.trim() } : {}),
    ...(assistant ? { assistant } : {}),
    ...(input.reportTo ? { reportTo: input.reportTo } : {}),
    ...(room ? { room: { id: room.id, revision: room.revision, memberId: room.memberId } } : {}),
    ...(workflow ? { workflow } : {}),
    ...(input.originChat ? { originChat: input.originChat } : {}),
    ...(native?{originNative:{...native}}:{}),
    acceptance,
    schedule,
    missedPolicy,
    budgetPolicy,
    ...(overlapPolicy ? { overlapPolicy } : {}),
    ...(activity ? { activity: { withinMinutes: activity.withinMinutes, minIntervalMinutes: activity.minIntervalMinutes } } : {}),
    ...(input.accountBackoff ? { accountBackoff: true as const } : {}),
    ...(input.continuity?{continuity:true}:{}),
    notifyOnChange: input.notifyOnChange ?? false,
    ...(selectedEvent === undefined ? {} : { event: eventRule(selectedEvent) }),...(message?{message}:{}),
    ...(precheck ? { precheck } : {}),
    ...(budget ? {
      budget: {
        maxEstimatedCostUsd: budget.maxEstimatedCostUsd,
        maxDurationMs: budget.maxDurationMs,
        ...(budget.maxTotalTokens !== undefined ? { maxTotalTokens: budget.maxTotalTokens } : {}),
      },
    } : {}),
  };
}

export function routineInputValue(input: RoutineInput): RoutineInput {
  return { ...definition(input), ...(input.id === undefined ? {} : { id: input.id }) };
}

function firstTime(schedule: RoutineSchedule, now: number): number {
  const at = schedule.kind === "once" ? Date.parse(schedule.at) : nextRoutineTime(schedule, schedule.kind === "interval" ? now - 1 : now);
  if (at === undefined) throw new RoutineError(400, "This routine has no future occurrences.");
  if (at < now) throw new RoutineError(400, "A new reminder must be scheduled at or after the current time.");
  return at;
}

function taskIdFor(id:string) {
  const bytes = createHash("sha256").update("kada/routine/" + id).digest().subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x80;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

function occurrenceFor(rule: StoredRoutine, at: number, requestKey?: string): RoutineOccurrence {
  const scheduledAt = new Date(at).toISOString();
  const id = [rule.id, rule.revision, requestKey ?? scheduledAt].join("/");
  const target = rule.action === 'room' ? { room: { ...rule.room!, turnId: 'routine-' + createHash('sha256').update(id).digest('hex') } }
    : { taskId: taskIdFor(id) };
  const { action, objective, workspace, acceptance, budget, budgetPolicy, notifyOnChange, precheck, activity } = rule;
  const timing = requestKey ? undefined : routineTiming(rule.schedule, at);
  return {
    id, routineId: rule.id, revision: rule.revision, scheduledAt, ...target, action, objective, acceptance, budgetPolicy,
    notifyOnChange: notifyOnChange ?? false,
    ...(requestKey ? { trigger: "manual" as const } : {}),
    ...(timing?.adjustment ? {timing} : {}),
    ...(workspace ? { workspace } : {}),
    ...(rule.assistant ? { assistant: { ...rule.assistant } } : {}),
    ...(rule.reportTo ? { reportTo: rule.reportTo } : {}),
    ...(rule.originChat ? { originChat: rule.originChat } : {}),
    ...(rule.originNative?{originNative:{...rule.originNative}}:{}),
    ...(rule.workflow ? { workflow: snapshot(rule.workflow) } : {}),
    ...(rule.continuity?{continuity:true}:{}),
    ...(budget ? { budget } : {}),
    ...(precheck ? { precheck } : {}),
    ...(activity ? { activity } : {}),
    ...(rule.gmailMailbox ? { gmailMailbox: rule.gmailMailbox } : {}),
    ...(rule.calendarSource ? { calendarSource: rule.calendarSource } : {}),
    ...(rule.pendingHttp?.length ? { httpPending: snapshot(rule.pendingHttp) } : {}),
  };
}

function endSchedule(rule: StoredRoutine, status: "paused" | "completed" | "cancelled"): StoredRoutine {
  const { nextRunAt: _next, timerId: _timer, claim: _claim, ...record } = rule;
  return { ...record, status };
}

function executionRef(value: { taskId?: string; room?: RoutineRoomRun }) {
  return value.room ? { room: { ...value.room } } : value.taskId ? { taskId: value.taskId } : {};
}

function recordStarted(rule: StoredRoutine, receipt: Receipt): StoredRoutine {
  const saved = { ...rule };
  if (receipt.status === "started" && receipt.startedAt !== undefined) saved.lastStartedAt = Math.max(saved.lastStartedAt ?? 0, receipt.startedAt);
  if (rule.overlapPolicy === "skip" && receipt.status === "started" && (receipt.taskId || receipt.room)) {
    saved.lastStarted = { occurrenceId: receipt.id, ...executionRef(receipt) };
  }
  if ((receipt.status === "started" || receipt.status === 'notified' && rule.precheck && ('http' in rule.precheck||'files' in rule.precheck||'tool' in rule.precheck)) && receipt.precheck?.status === "changed" &&
    (!rule.lastPrecheckScheduledAt || rule.lastPrecheckScheduledAt <= receipt.scheduledAt)) {
    saved.lastPrecheckSha256 = receipt.precheck.sha256;
    saved.lastPrecheckScheduledAt = receipt.scheduledAt;
    const claim=receipt.trigger?rule.manual?.claim:rule.claim;
    if(claim?.fileSnapshot)saved.lastFilesSnapshot=snapshot(claim.fileSnapshot);
  }
  return saved;
}

function advance(rule: StoredRoutine, receipt: Receipt, now: number) {
  const saved = { ...recordStarted(rule, receipt), lastOccurrence: receipt };
  if (receipt.status === "budget_exhausted" && rule.budgetPolicy === "pause") {
    return { rule: endSchedule(saved, "paused"), state: completed };
  }
  const next = nextRoutineTime(rule.schedule, now);
  if (next === undefined || rule.schedule.kind === "once") {
    return { rule: endSchedule(saved, "completed"), state: completed };
  }
  const { claim: _claim, ...record } = saved;
  return {
    rule: { ...record, nextRunAt: new Date(next).toISOString() },
    state: { status: "sleeping", until: next, checkpoint: { phase: "deliver", at: next } } as const,
  };
}

async function samplePrecheck(due: RoutineOccurrence, precheck: NonNullable<RoutineInput["precheck"]>, ctx: typeof context,
  options: LocalRoutineOptions, now: number): Promise<{ sha256: string; messageIds?: string[]; calendar?: CalendarReminder[]; httpApplied?: HttpPending[];fileSnapshot?:RoutineFilesSample } | { detail: string }> {
  const workspace = due.workspace!;
  const signal = () => AbortSignal.any([AbortSignal.timeout(30_000), ...(ctx.abortSignal ? [ctx.abortSignal] : [])]);
  if ('http' in precheck||'files' in precheck||'tool' in precheck) {
    const applied: HttpPending[] = [];
    try {
      for (const pending of due.httpPending ?? []) {
        if (!options.httpApplied) throw new Error('The original change delivery receipt is unavailable.');
        if (await awaitWithContext(options.httpApplied(pending), ctx)) applied.push(pending);
      }
    }
    catch { ctx.abortSignal?.throwIfAborted(); return { detail: 'Could not read the original change delivery receipt.' }; }
    try {
      if('tool' in precheck){
        try{if(!options.mcp?.sampleWatch)throw new Error('Application watches are unavailable.');return {...await options.mcp.sampleWatch(workspace,precheck.tool,signal()),...(due.httpPending?{httpApplied:applied}:{})};}
        catch{ctx.abortSignal?.throwIfAborted();return {detail:'Application watch failed. Check the original connection, read-only permission and response format.'};}
      }
      if('files' in precheck){const fileSnapshot=await sampleRoutineFiles(workspace,precheck.files,options.dataDir,signal());return {sha256:fileSnapshot.sha256,fileSnapshot,...(due.httpPending?{httpApplied:applied}:{})};}
      return {...await sampleRoutineHttp(precheck.http,signal(),options.http),...(due.httpPending?{httpApplied:applied}:{})};
    }
    catch (error) { ctx.abortSignal?.throwIfAborted(); return { detail: (error as Error).message }; }
  }
  if ("gmail" in precheck) {
    try {
      if (!options.gmail || !due.gmailMailbox) throw new Error('Gmail prechecks are unavailable.');
      const messageIds = await options.gmail.watchMessageIds(workspace, precheck.gmail.query, due.gmailMailbox.fingerprint, signal());
      return { messageIds, sha256: createHash('sha256').update(JSON.stringify(messageIds)).digest('hex') };
    } catch {
      ctx.abortSignal?.throwIfAborted();
      return { detail: 'Gmail precheck failed. Check the pinned mailbox, search range and read permission.' };
    }
  }
  if ("calendar" in precheck) {
    try {
      if (!options.calendar || !due.calendarSource) throw new Error('Calendar prechecks are unavailable.');
      const calendar = await options.calendar.upcomingReminders(workspace, due.calendarSource.fingerprint, now, precheck.calendar.withinMinutes, signal(),due.action!=='notify');
      return { calendar, sha256: createHash('sha256').update(JSON.stringify(calendar.map(({id,start}) => [id,start]))).digest('hex') };
    } catch {
      ctx.abortSignal?.throwIfAborted();
      return { detail: 'Calendar precheck failed. Check the pinned calendar and read permission.' };
    }
  }
  if ("mcp" in precheck) {
    try {
      if (!options.mcp) throw new Error("MCP prechecks are unavailable.");
      return await options.mcp.samplePrecheck(workspace, precheck.mcp, signal());
    } catch {
      ctx.abortSignal?.throwIfAborted();
      return { detail: "MCP precheck failed. Check its connection, permissions and read-only tool." };
    }
  }
  const output = createHash("sha256");
  const result = await localEnvironment(workspace).exec(precheck.command, {
    timeout: 30, inheritEnv: false, env: shellEnvironment(),
    onOutput(text, _ctx, info) { if (info.stream === "stdout") output.update(text); },
  }, ctx);
  if (!result.ok) return { detail: result.error.code === "timeout" ? "Precheck timed out." : "Precheck execution failed." };
  if (result.value.exitCode !== 0) return { detail: `Precheck exited with code ${result.value.exitCode}.` };
  return { sha256: output.digest("hex") };
}

async function observeGmail(tx: Tx, rule: StoredRoutine, ids: string[]) {
  const added: string[] = [];
  for (const id of ids) {
    const key = createHash('sha256').update(JSON.stringify([rule.id, rule.revision, id])).digest('hex');
    const observation = await tx.doc(observedGmail, key, null);
    if (observation.seen) continue;
    observation.seen = true;
    if (rule.gmailBaseline) {
      added.push(id);
      if (added.length === 100) break;
    }
  }
  return added;
}

async function observeCalendar(tx: Tx, rule: StoredRoutine, events: CalendarReminder[]) {
  const added: CalendarReminder[] = [];
  for (const event of events) {
    const key = createHash('sha256').update(JSON.stringify([rule.id, rule.revision, event.id, event.start])).digest('hex');
    const observation = await tx.doc(observedCalendar, key, null);
    if (observation.seen) continue;
    observation.seen = true;
    added.push(event);
    if (added.length === 100) break;
  }
  return added;
}

function makeTimer(options: LocalRoutineOptions, openedAt: number) {
  return defineTask<TimerInput, TimerCheckpoint, null>({
    name: "local.routine.timer",
    version: 1,
    initial: (input) => ({ phase: input.manual ? "deliver" : "wait", at: input.firstAt }),
    phases: {
      wait: (task, runtime, ctx) => {
        const at = task.state.checkpoint.at;
        return runtime.sleepUntil(at, { phase: "deliver", at }, ctx);
      },
      deliver: async (task, runtime, ctx) => {
        const { routineId, revision, manual } = task.input;
        const key = keyFor(routineId);
        if(options.deferExecutionUntil){const action=await runtime.commit(async tx=>(await tx.doc(routinesDoc)).rules[key]?.action,ctx);if(action&&action!=='notify'){const until=await options.deferExecutionUntil();if(until!==undefined&&until>runtime.now())return runtime.sleepUntil(until,{phase:'deliver',at:task.state.checkpoint.at},ctx);}}
        const current = (rule: StoredRoutine | undefined): rule is StoredRoutine => Boolean(rule && rule.revision === revision &&
          (manual ? rule.manual?.timerId === task.id : rule.timerId === task.id && rule.status === "scheduled"));
        const claimFor = (rule: StoredRoutine) => manual ? rule.manual?.claim : rule.claim;
        const storeClaim = (rule: StoredRoutine, claim: Claim): StoredRoutine => manual
          ? { ...rule, manual: { ...rule.manual!, claim } }
          : { ...rule, claim };
        const finish = (rules: Record<string, StoredRoutine>, rule: StoredRoutine, receipt: Receipt, now: number) => {
          if (manual) {
            const saved = recordStarted(rule, receipt);
            delete saved.manual;
            rules[key] = receipt.trigger === "event" && receipt.status === "budget_exhausted" &&
              saved.schedule.kind === "event" && saved.budgetPolicy === "pause" ? endSchedule(saved, "paused") : saved;
            return completed;
          }
          const advanced = advance(rule, receipt, now);
          rules[key] = advanced.rule;
          return advanced.state;
        };
        let occurrence: RoutineOccurrence | undefined;
        let precheck: PrecheckResult | undefined;
        let activity: ActivityResult | undefined;
        let newClaim = false;
        let previousRun: StartedOccurrence | undefined;
        let checked: { occurrenceId: string; status?: TaskState; createdAt?: number; modelRefusal?: { code: AccountRefusal; at: number; submissionId: number }; failed?: true } | undefined;
        let activityWorkspace: string | undefined;
        let activitySample: { workspace: string; lastUserAt?: number; failed?: true } | undefined;
        const claimDue = () => runtime.commit(async (tx) => {
          const { rules } = await tx.doc(routinesDoc);
          const rule = snapshot(rules[key]);
          if (!current(rule)) return completed;
          const claim = claimFor(rule);
          if (claim) {
            occurrence = { ...claim, notifyOnChange: claim.notifyOnChange ?? false };
            precheck = claim.precheckResult;
            activity = claim.activityResult;
            return;
          }
          const now = runtime.now();
          const at = task.state.checkpoint.at;
          const latest = manual ? undefined : latestRoutineTime(rule.schedule, now);
          const missed = at < openedAt || (latest !== undefined && latest > at);
          const due = manual ?? occurrenceFor(rule, latest === undefined ? at : Math.max(at, latest));
          const skipMissed = !manual && missed && rule.missedPolicy === "skip";
          let blockedBy: Receipt["blockedBy"];
          if (!skipMissed && rule.overlapPolicy === "skip") {
            const otherClaim = manual ? rule.claim : rule.manual?.claim;
            if (otherClaim) {
              blockedBy = { occurrenceId: otherClaim.id, ...executionRef(otherClaim), status: "pending" };
            } else if ((options.taskOverview || options.roomOverview) && rule.lastStarted) {
              if (checked?.occurrenceId !== rule.lastStarted.occurrenceId) {
                previousRun = rule.lastStarted;
                return;
              }
              if (checked.failed) {
                const failure: Receipt = {
                  id: due.id, scheduledAt: due.scheduledAt, status: "failed", detail: "Could not read the prior task status.",
                  ...(due.trigger ? { trigger: due.trigger } : {}), ...(due.event ? { event: due.event } : {}), ...(due.timing ? { timing: due.timing } : {}),
                };
                await recordOccurrence(tx, runtime.conversationId, rule, failure, now);
                return finish(rules, rule, failure, now);
              }
              if (rule.activity && checked.createdAt !== undefined) {
                rule.lastStartedAt = Math.max(rule.lastStartedAt ?? 0, checked.createdAt);
                rules[key] = rule;
              }
              if (rule.accountBackoff && rule.lastStarted.occurrenceId.startsWith(rule.id + '/' + rule.revision + '/')) {
                if (checked.status === 'completed') delete rule.accountCooldown;
                const refusal = checked.status === 'failed' ? checked.modelRefusal : undefined;
                const resultKey = refusal ? (rule.lastStarted.taskId ?? checked.occurrenceId) + ':' + refusal.submissionId : undefined;
                if (refusal && resultKey !== rule.lastAccountResult) {
                  const failures = (rule.accountCooldown?.failures ?? 0) + 1;
                  rule.accountCooldown = { failures, code: refusal.code,
                    until: refusal.at + Math.min(5 * 60_000 * 2 ** Math.min(failures - 1, 9), 86_400_000) };
                  rule.lastAccountResult = resultKey;
                }
                rules[key] = rule;
              }
              const status = checked.status;
              if (status && !["completed", "answered", "cancelled", "failed", "budget_limited"].includes(status)) {
                blockedBy = { ...rule.lastStarted, status };
              }
            }
          }
          if (skipMissed || blockedBy) {
            const skipped: Receipt = {
              id: due.id, scheduledAt: due.scheduledAt, status: "skipped",
              ...(due.trigger ? { trigger: due.trigger } : {}), ...(due.event ? { event: due.event } : {}),
              ...(due.timing ? { timing: due.timing } : {}), ...(blockedBy ? { blockedBy } : {}),
            };
            await recordOccurrence(tx, runtime.conversationId, rule, skipped, now);
            return finish(rules, rule, skipped, now);
          }
          if (rule.accountBackoff && !manual && rule.accountCooldown && now < rule.accountCooldown.until) {
            const receipt: Receipt = { id: due.id, scheduledAt: due.scheduledAt, status: 'skipped',
              accountCooldown: rule.accountCooldown, detail: 'The model account was refused. Waiting before the next automatic run.',
              ...(due.timing ? { timing: due.timing } : {}) };
            await recordOccurrence(tx, runtime.conversationId, rule, receipt, now);
            return finish(rules, rule, receipt, now);
          }
          if (rule.activity && !manual) {
            const cooling = rule.lastStartedAt !== undefined && now < rule.lastStartedAt + rule.activity.minIntervalMinutes * 60_000;
            if (!cooling && activitySample?.workspace !== rule.workspace) { activityWorkspace = rule.workspace!; return; }
            const lastUserAt = activitySample?.lastUserAt;
            const recent = lastUserAt !== undefined && Number.isFinite(lastUserAt) && lastUserAt <= now && now - lastUserAt <= rule.activity.withinMinutes * 60_000;
            activity = { status: cooling ? "cooldown" : activitySample?.failed ? "failed" : recent ? "allowed" : "inactive", checkedAt: now,
              ...(lastUserAt === undefined ? {} : { lastUserAt }), ...(rule.lastStartedAt === undefined ? {} : { lastStartedAt: rule.lastStartedAt }) };
            if (activity.status !== "allowed") {
              const receipt: Receipt = { id: due.id, scheduledAt: due.scheduledAt, status: activity.status === "failed" ? "failed" : "skipped", activity,
                detail: activity.status === "failed" ? "Could not read project user activity." : activity.status === "inactive" ? "No recent project user activity." : "The minimum run interval has not elapsed.",
                ...(due.timing ? { timing: due.timing } : {}) };
              await recordOccurrence(tx, runtime.conversationId, rule, receipt, now);
              return finish(rules, rule, receipt, now);
            }
          }
          if (!manual) await recordOccurrence(tx,runtime.conversationId,rule,{id:due.id,scheduledAt:due.scheduledAt,status:'claimed',...(due.action!=='notify' ? executionRef(due) : {}),...(due.timing ? {timing:due.timing} : {}),...(activity ? {activity} : {})},now);
          rules[key] = storeClaim(rule, { ...due, ...(activity ? { activityResult: activity } : {}) });
          occurrence = due;
          newClaim = true;
        }, ctx);
        await claimDue();
        // Budget settlement can abort this timer before its queued task lookup runs.
        while ((previousRun || activityWorkspace) && !runtime.signal.aborted) {
          if (previousRun) {
            const prior = previousRun;
            previousRun = undefined;
            try {
              const overview = await awaitWithContext<TaskOverview | RoutineRoomOverview | undefined>(prior.room ? options.roomOverview!(prior.room) : options.taskOverview!(prior.taskId!), ctx);
              checked = { occurrenceId: prior.occurrenceId, status: overview?.status, createdAt: overview?.createdAt, modelRefusal: overview?.modelRefusal };
            }
            catch { if (runtime.signal.aborted) return; checked = { occurrenceId: prior.occurrenceId, failed: true }; }
          } else if (activityWorkspace) {
            const workspace = activityWorkspace;
            activityWorkspace = undefined;
            try {
              if (!options.lastUserActivity) throw new Error("Project activity is unavailable.");
              activitySample = { workspace, lastUserAt: await awaitWithContext(options.lastUserActivity(workspace), ctx) };
            } catch { if (runtime.signal.aborted) return; activitySample = { workspace, failed: true }; }
          }
          await claimDue();
        }
        if (!occurrence || runtime.signal.aborted) return;

        const due = occurrence;
        const { id, scheduledAt } = due;
        if (due.precheck && (newClaim || (!precheck && ("gmail" in due.precheck || "calendar" in due.precheck)))) {
          const sample = await samplePrecheck(due, due.precheck, ctx, options, runtime.now());
          if (runtime.signal.aborted) return;
          await runtime.commit(async (tx) => {
            const { rules } = await tx.doc(routinesDoc);
            const rule = snapshot(rules[key]);
            if (!current(rule)) return completed;
            const claim = claimFor(rule);
            if (claim?.id !== id) return completed;
            if (!('detail' in sample) && sample.httpApplied) {
              for (const accepted of sample.httpApplied.toSorted((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))) {
                if (!rule.lastPrecheckScheduledAt || rule.lastPrecheckScheduledAt <= accepted.scheduledAt) {
                  rule.lastPrecheckSha256 = accepted.sha256; rule.lastPrecheckScheduledAt = accepted.scheduledAt;
                  if(accepted.fileSnapshot)rule.lastFilesSnapshot=snapshot(accepted.fileSnapshot);
                }
              }
              delete rule.pendingHttp;
            }
            if ("detail" in sample) {
              precheck = { status: "failed", detail: sample.detail };
            } else if (sample.messageIds) {
              const ids = await observeGmail(tx, rule, sample.messageIds);
              const status = !rule.gmailBaseline ? 'baseline' : ids.length ? 'changed' : 'unchanged';
              precheck = { status, sha256: sample.sha256 };
              rule.gmailBaseline = true;
              if (ids.length) {
                due.gmail = { ...due.gmailMailbox!, messageIds: ids };
                await recordOccurrence(tx, runtime.conversationId, rule, { id, scheduledAt, status:'claimed', precheck,
                  ...(due.trigger ? { trigger: due.trigger } : {}), ...(due.action !== 'notify' ? executionRef(due) : {}),
                  gmail: { messageIds: ids },
                }, runtime.now());
              }
            } else if (sample.calendar) {
              const events = await observeCalendar(tx, rule, sample.calendar);
              precheck = { status: events.length ? "changed" : "unchanged", sha256: sample.sha256 };
              if (events.length) due.calendar = events;
            } else if (due.precheck && ('http' in due.precheck||'files' in due.precheck||'tool' in due.precheck) && !rule.lastPrecheckSha256) {
              precheck = { status: 'baseline', sha256: sample.sha256 };
              rule.lastPrecheckSha256 = sample.sha256;
              rule.lastPrecheckScheduledAt = scheduledAt;
              if(sample.fileSnapshot)rule.lastFilesSnapshot=snapshot(sample.fileSnapshot);
            } else {
              const other = (manual ? rule.claim : rule.manual?.claim)?.precheckResult;
              const status = sample.sha256 === rule.lastPrecheckSha256 ? "unchanged"
                : other?.status === "changed" && other.sha256 === sample.sha256 ? "pending" : "changed";
              precheck = { status, sha256: sample.sha256 };
              if(due.precheck&&'tool' in due.precheck&&status==='changed')due.toolWatch={...snapshot(due.precheck.tool),sha256:sample.sha256};
              if(sample.fileSnapshot&&due.precheck&&'files' in due.precheck&&status==='changed') {
                if(!rule.lastFilesSnapshot)throw new RoutineError(409,'The original file baseline is unavailable. Re-save this watch.');
                due.files=routineFilesChange(due.precheck.files,rule.lastFilesSnapshot,sample.fileSnapshot);
              }
            }
            if(!('detail' in sample)&&sample.fileSnapshot)due.fileSnapshot=sample.fileSnapshot;
            rules[key] = storeClaim(rule, { ...claim, precheckResult: precheck,
              ...(due.gmail ? { gmail: due.gmail } : {}), ...(due.calendar ? { calendar: due.calendar } : {}),...(due.files?{files:due.files}:{}),...(due.fileSnapshot?{fileSnapshot:due.fileSnapshot}:{}),...(due.toolWatch?{toolWatch:due.toolWatch}:{}) });
          }, ctx);
          if (!precheck || runtime.signal.aborted) return;
        } else if (due.precheck && !precheck) {
          precheck = { status: "interrupted", detail: "The prior check may have run. Inspect actual state before retrying." };
        }
        const timing=occurrence.timing ? {timing:occurrence.timing} : {};
        const evidence:Omit<Receipt,'status'> = { id, scheduledAt, ...timing, ...(due.room ? { room: due.room } : {}), ...(due.trigger ? { trigger: due.trigger } : {}),
          ...(due.event ? { event: due.event } : {}), ...(precheck ? { precheck } : {}), ...(activity ? { activity } : {}),
          ...(due.gmail ? { gmail: { messageIds: due.gmail.messageIds } } : {}), ...(due.calendar ? { calendar: due.calendar } : {}),...(due.files?{files:due.files}:{}),...(due.toolWatch?{toolWatch:due.toolWatch}:{}) };
        let receipt: Receipt;
        try {
          if (precheck && precheck.status !== "changed") {
            receipt = { ...evidence, status: precheck.status === "failed" || precheck.status === "interrupted" ? "failed" : "skipped" };
          } else {
            if(due.continuity){
              let previous=await runtime.memo<RoutinePreviousRun|null>('previous-run:'+due.id,ctx);
              if(previous===undefined){if(!options.previousRun)throw new RoutineError(409,'Routine report continuity is unavailable.');previous=await runtime.memo('previous-run:'+due.id,await options.previousRun(due),ctx);}
              if(previous){due.previousRun=previous;evidence.previousRun=previous;}
            }
            const result = await awaitWithContext(options.execute(due, runtime.signal), ctx);
            receipt = { ...evidence, status: result.status ?? "started", ...("taskId" in result ? { taskId: result.taskId } : 'room' in result ? { room: result.room } : {}) };
            if (due.activity && receipt.status === "started" && (due.action !== 'room' || 'startedAt' in result && result.startedAt !== undefined)) {
              receipt.startedAt = "startedAt" in result ? result.startedAt ?? runtime.now() : runtime.now();
            }
          }
        } catch (error) {
          receipt = { ...evidence, status: "failed", detail: (error instanceof Error ? error.message : String(error)).slice(0, 2000) };
        }
        if (runtime.signal.aborted) return;

        await runtime.commit(async (tx) => {
          const { rules } = await tx.doc(routinesDoc);
          const rule = snapshot(rules[key]);
          if (!current(rule) || claimFor(rule)?.id !== id) return completed;
          if (manual) {
            if (!rule.manual?.budgetSettled) await recordOccurrence(tx, runtime.conversationId, rule, receipt, runtime.now());
            return finish(rules, rule, rule.manual?.budgetSettled ? { ...receipt, status: "budget_exhausted" } : receipt, runtime.now());
          }
          const known = rule.lastOccurrence;
          if(known?.id!==id || known.status!=='budget_exhausted') await recordOccurrence(tx,runtime.conversationId,rule,receipt,runtime.now());
          return finish(rules, rule, known?.id === id && known.status === "budget_exhausted" ? known : receipt, runtime.now());
        }, ctx);
      },
    },
    abort: async (_task, runtime, ctx) => {
      await runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), ctx);
    },
  });
}

export class LocalRoutines {
  private session?: Promise<Session>;
  private readonly now: () => number;

  constructor(private readonly options: LocalRoutineOptions) {
    this.now = options.now ?? Date.now;
  }

  async recover(): Promise<void> {
    const {harness}=await this.open();
    harness.resume();
  }

  private open(): Promise<Session> {
    return this.session ??= this.openSession();
  }

  private async openSession(): Promise<Session> {
    const openedAt = this.now();
    const timer = makeTimer(this.options, openedAt);
    const registry = createRegistry();
    registry.install(defineExtension({ name: "local_routines", tasks: [timer] }));
    await mkdir(this.options.dataDir, { recursive: true });
    const harness = await Harness.open(await openNodeSqliteStorage(join(this.options.dataDir, "routines.sqlite")), {
      models: createModels(),
      registry,
      now: this.now,
      ...(this.options.setTimer ? { setTimer: this.options.setTimer } : {}),
    }, context);
    try {
      const root = await harness.root(context);
      // Recovered rule changes can precede their old timer's abort mark on disk.
      const current = await harness.commit(async tx => {
        const { rules } = await tx.doc(routinesDoc);
        return new Set(Object.values(rules).flatMap(rule => [rule.timerId, rule.manual?.timerId]));
      }, context);
      for (const { record } of (await harness.inspect(context)).tasks) {
        if (record.kind === timer.definition.name && record.conversationId === root.id && !current.has(record.id)) {
          await harness.abortTask(record.id, context);
        }
      }
      return { harness, conversationId: root.id, timer };
    } catch (error) {
      await harness.close(context);
      throw error;
    }
  }

  private async validatePrecheck(details: RoutineDefinition): Promise<Pick<StoredRoutine, "gmailMailbox" | "calendarSource">> {
    const check = details.precheck;
    if (!check || "command" in check || 'http' in check) return {};
    if('files' in check) {
      try{await sampleRoutineFiles(details.workspace!,check.files,this.options.dataDir,AbortSignal.timeout(30000));}
      catch(error){throw new RoutineError(400,(error as Error).message);}
      return {};
    }
    try {
      if ("gmail" in check) {
        if (!this.options.gmail) throw new Error("Gmail prechecks are unavailable.");
        return { gmailMailbox: await this.options.gmail.watchMailbox(details.workspace!, details.action !== 'notify') };
      }
      if ("calendar" in check) {
        if (!this.options.calendar) throw new Error("Calendar prechecks are unavailable.");
        return { calendarSource: await this.options.calendar.watchCalendar(details.workspace!,details.action!=='notify') };
      }
      if (!this.options.mcp) throw new Error("MCP prechecks are unavailable.");
      if('tool' in check){if(!this.options.mcp.sampleWatch)throw new Error('Application watches are unavailable for this host.');const {track:_track,...query}=check.tool;await this.options.mcp.validatePrecheck(details.workspace!,query);}
      else await this.options.mcp.validatePrecheck(details.workspace!, check.mcp);
      return {};
    }
    catch (error) { throw new RoutineError(400, (error as Error).message); }
  }

  private async validateTarget(details: RoutineDefinition) {
    if (details.room) {
      if (!this.options.validateRoom || !this.options.roomOverview) throw new RoutineError(400, 'Room routines are unavailable for this host.');
      await this.options.validateRoom(details.workspace!, details.room,details.workflow);
    }
    if (details.originChat) {
      if (!this.options.validateReportTo) throw new RoutineError(400, 'Chat routine origins are unavailable for this host.');
      await this.options.validateReportTo(details.workspace!, details.originChat,details.continuity);
    }
    if (details.reportTo) {
      if (!this.options.validateReportTo) throw new RoutineError(400, 'Chat report targets are unavailable for this routine host.');
      await this.options.validateReportTo(details.workspace!, details.reportTo,details.continuity);
    }
    if (!details.assistant) return;
    if (!this.options.assistants) throw new RoutineError(400, 'Named assistants are unavailable for this routine host.');
    await this.options.assistants.select(details.workspace, details.assistant);
  }

  private async validateWorkflow(details: RoutineDefinition) {
    if (!details.workflow) return;
    if (!this.options.validateWorkflow) throw new RoutineError(400, 'Saved workflow routines are unavailable for this host.');
    await this.options.validateWorkflow(details.workspace!, details.room!, details.workflow, details.originChat,details);
  }
  private async messageBaseline(details:RoutineDefinition){
    if(!details.message)return undefined;
    if(!this.options.validateMessageSource)throw new RoutineError(400,'Native message sources are unavailable on this host.');
    const cursor=await this.options.validateMessageSource(details.workspace!,details.message.taskId);
    if(!Number.isSafeInteger(cursor)||cursor<0)throw new RoutineError(409,'The original message source cursor is invalid.');return cursor;
  }

  async create(input: RoutineInput,sourceFingerprint?:string,initialStatus: 'scheduled' | 'paused' = 'scheduled',retainCreationReceipt=false): Promise<Routine> {
    const details = definition(input);
    const id = input.id === undefined ? randomUUID() : inputId(input.id);
    const creationFingerprint=retainCreationReceipt?createHash('sha256').update(JSON.stringify([details,sourceFingerprint??null,initialStatus])).digest('hex'):undefined;
    const { harness, conversationId, timer } = await this.open();
    {
      const replay=await harness.commit(async tx=>{const state=await tx.doc(routinesDoc),saved=snapshot(state.rules[keyFor(id)]);if(creationFingerprint){const receipt=state.creationReceipts?.[keyFor(id)];if(receipt){if(receipt.fingerprint!==creationFingerprint)throw new RoutineError(409,'This original routine creation request already has different fields.');return snapshot(receipt.result);}if(saved)throw new RoutineError(409,'The original immutable creation receipt is unavailable; keep the original rule.');}if(!saved){if(state.retired?.[keyFor(id)])throw new RoutineError(409,'This original creation request was retired.');return;}
        if(JSON.stringify(definition(saved))!==JSON.stringify(details))throw new RoutineError(409,'This routine ID already belongs to a different request.');checkRoutineSource(saved,sourceFingerprint);return toRoutine(saved);},context);
      if(replay)return replay;
    }
    const binding = await this.validatePrecheck(details),messageCursor=await this.messageBaseline(details);
    // Cross-session reads stay outside this transaction; room admission checks this rule inside its own transaction.
    if (details.workflow && !(await harness.commit(async tx => Boolean((await tx.doc(routinesDoc)).rules[keyFor(id)]), context))) {
      await this.validateWorkflow(details);
    }
    const routine = await harness.commit(async (tx) => {
      const state=await tx.doc(routinesDoc),{rules}=state;
      const key = keyFor(id);
      const previous = snapshot(rules[key]);
      if(creationFingerprint){const receipt=state.creationReceipts?.[key];if(receipt){if(receipt.fingerprint!==creationFingerprint)throw new RoutineError(409,'This original routine creation request already has different fields.');return snapshot(receipt.result);}if(previous)throw new RoutineError(409,'The original immutable creation receipt is unavailable; keep the original rule.');}
      if (previous) {
        if (JSON.stringify(definition(previous)) !== JSON.stringify(details)) {
          throw new RoutineError(409, "This routine ID already belongs to a different request.");
        }
        checkRoutineSource(previous,sourceFingerprint);return toRoutine(previous);
      }
      if(state.retired?.[key])throw new RoutineError(409,'This original creation request was retired; no rule was registered.');
      checkRoutineSource(binding,sourceFingerprint);
      await this.validateTarget(details);
      const next: StoredRoutine = { ...details, ...binding, id, revision: 1, status: initialStatus,...(messageCursor===undefined?{}:{messageCursor}) };
      if (initialStatus === 'scheduled' && details.schedule.kind !== "event") {
        const firstAt = firstTime(details.schedule, this.now());
        next.nextRunAt = new Date(firstAt).toISOString();
        next.timerId = await tx.createTask(timer, { routineId: id, revision: 1, firstAt }, {
          ownership: { kind: "conversation" }, conversationId,
        });
      }
      rules[key] = next;
      if(creationFingerprint){state.creationReceipts??={};state.creationReceipts[key]={fingerprint:creationFingerprint,result:toRoutine(snapshot(next))};}
      return toRoutine(next);
    }, context);
    harness.resume();
    return routine;
  }

  async list(): Promise<Routine[]> {
    const { harness } = await this.open();
    return harness.commit(async (tx) => {
      const { rules } = await tx.doc(routinesDoc);
      return Object.values(snapshot(rules)).map(toRoutine);
    }, context);
  }
  async createReceipt(id:string,input:RoutineInput,sourceFingerprint?:string,initialStatus:'scheduled'|'paused'='scheduled'){
    inputId(id);if(input.id!==undefined&&input.id!==id)throw new RoutineError(400,'Choose the original rule creation identity.');
    const fingerprint=createHash('sha256').update(JSON.stringify([definition(input),sourceFingerprint??null,initialStatus])).digest('hex'),{harness}=await this.open();
    return harness.commit(async tx=>{const receipt=(await tx.doc(routinesDoc)).creationReceipts?.[keyFor(id)];if(!receipt)return;if(receipt.fingerprint!==fingerprint)throw new RoutineError(409,'This original rule creation request already has different fields.');return snapshot(receipt.result);},context);
  }
  async messageWatches(){const {harness}=await this.open();return harness.commit(async tx=>Object.values(snapshot((await tx.doc(routinesDoc)).rules)).filter(rule=>rule.message&&rule.status==='scheduled').map(rule=>({id:rule.id,revision:rule.revision,workspace:rule.workspace!,message:rule.message!,cursor:rule.messageCursor??0,...(rule.originNative?{originNative:rule.originNative,roomRevision:rule.room!.revision}:{})})),context);}
  async manualOperation(id:string,requestId:string,revision:number){inputId(id);inputId(requestId);const {harness,conversationId}=await this.open();return harness.commit(async tx=>{const row=await manualReceipt(tx,conversationId,id,'manual-'+createHash('sha256').update(requestId).digest('hex'));if(row&&row.revision!==revision)throw new RoutineError(409,'The original immediate-run request has a different rule revision.');return row;},context);}
  async updateOperation(id:string,requestId:string){inputId(id);inputId(requestId);const {harness,conversationId}=await this.open();return harness.commit(tx=>updateReceipt(tx,conversationId,id,requestId),context);}
  async retireOperation(id:string,requestId:string,creation=false){inputId(id);inputId(requestId);const {harness,conversationId}=await this.open();
    return harness.commit(async tx=>{const state=await tx.doc(routinesDoc),key=creation?keyFor(id):'update:'+id+':'+requestId;
      state.retired??={};state.retired[key]=true;
      const saved=state.rules[keyFor(id)];return {routine:saved?toRoutine(snapshot(saved)):null,operation:creation?null:await updateReceipt(tx,conversationId,id,requestId)??null};
    },context);
  }
  async messageSource(id:string){const {harness}=await this.open();return harness.commit(async tx=>{const rule=(await tx.doc(routinesDoc)).rules[keyFor(inputId(id))];if(!rule)throw new RoutineError(404,'Routine not found.');return rule.message?{revision:rule.revision,status:rule.status,...rule.message,cursor:rule.messageCursor??0,problem:rule.messageProblem??null}:null;},context);}
  async advanceMessage(id:string,revision:number,after:number,next:number,problem?:string){
    if(!Number.isSafeInteger(next)||next<after)throw new RoutineError(400,'Keep the original message source cursor.');
    const {harness}=await this.open();await harness.commit(async tx=>{const state=await tx.doc(routinesDoc),rule=state.rules[keyFor(inputId(id))];
      if(!rule?.message||rule.revision!==revision||rule.status!=='scheduled'||(rule.messageCursor??0)!==after)throw new RoutineError(409,'The original message trigger changed.');
      rule.messageCursor=next;if(problem)rule.messageProblem=problem;else delete rule.messageProblem;
    },context);
  }
  previewSchedule(schedule: RoutineSchedule, status: 'scheduled' | 'paused'): RoutineSchedule {
    const normalized = normalizeRoutineSchedule(schedule);
    if (status === 'scheduled' && normalized.kind !== 'event') firstTime(normalized, this.now());
    return normalized;
  }

  async watchSource(id:string) {
    const key=keyFor(inputId(id)),{harness}=await this.open();
    return harness.commit(async tx=>{const rule=(await tx.doc(routinesDoc)).rules[key];if(!rule)throw new RoutineError(404,'Routine not found.');
      return rule.gmailMailbox?{kind:'gmail' as const,revision:rule.revision,fingerprint:rule.gmailMailbox.fingerprint}:rule.calendarSource?{kind:'calendar' as const,revision:rule.revision,fingerprint:rule.calendarSource.fingerprint}:null;},context);
  }

  async requireAdmission(occurrence: RoutineOccurrence): Promise<void> {
    const { harness } = await this.open();
    await harness.commit(async tx => {
      const rule = (await tx.doc(routinesDoc)).rules[keyFor(occurrence.routineId)];
      const claim = occurrence.trigger ? rule?.manual?.claim : rule?.claim;
      const active = occurrence.trigger ? rule?.status !== 'cancelled' : rule?.status === 'scheduled';
      if (!rule || rule.revision !== occurrence.revision || !active || claim?.id !== occurrence.id ||
        (occurrence.trigger && rule.manual?.budgetSettled)) {
        throw new RoutineError(409, 'The routine no longer admits this occurrence.');
      }
    }, context);
  }

  async runNow(id: string, requestId: string, expectedRevision?: number): Promise<RoutineOccurrenceRecord> {
    if (expectedRevision !== undefined) validateMutation({ expectedRevision, requestId });
    const key = keyFor(inputId(id));
    if (typeof requestId !== "string" || !/^[A-Za-z0-9_-]{1,120}$/.test(requestId)) {
      throw new RoutineError(400, "A request ID must contain 1 to 120 letters, digits, hyphens, or underscores.");
    }
    const requestKey = "manual-" + createHash("sha256").update(requestId).digest("hex");
    const { harness, conversationId, timer } = await this.open();
    const accepted = await harness.commit(async tx => {
      const { rules } = await tx.doc(routinesDoc);
      const rule = snapshot(rules[key]);
      if (!rule) throw new RoutineError(404, "Routine not found.");
      const previous = await manualReceipt(tx, conversationId, id, requestKey);
      if (previous) return previous;
      if (expectedRevision !== undefined && rule.revision !== expectedRevision) throw new RoutineError(409, 'The routine changed. Read it again before running it.');
      if (rule.status !== "scheduled") throw new RoutineError(409, "Only a scheduled rule can run immediately.");
      if (rule.manual) throw new RoutineError(409, "An immediate run for this rule is still being admitted.");
      const firstAt = this.now();
      const manual = occurrenceFor(rule, firstAt, requestKey);
      const timerId = await tx.createTask(timer, { routineId: id, revision: rule.revision, firstAt, manual }, {
        ownership: { kind: "conversation" }, conversationId,
      });
      const receipt: Receipt = {
        id: manual.id, scheduledAt: manual.scheduledAt, status: "claimed", trigger: "manual",
        ...(manual.action !== "notify" ? executionRef(manual) : {}),
      };
      rules[key] = { ...rule, manual: { timerId, accepted: receipt } };
      return recordOccurrence(tx, conversationId, rule, receipt, firstAt);
    }, context);
    harness.resume();
    return accepted;
  }

  async receiveEvent(id: string, input: unknown, expectedRevision?: number,webhook?:{id:string;deliveryId:string},message?:RoutineMessageObservation): Promise<{ outcome: "filtered" | "accepted"; receipt?: RoutineOccurrenceRecord }> {
    const key = keyFor(inputId(id));
    if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).some(field =>
      !["source", "type", "eventId", "data"].includes(field))) throw new RoutineError(400, "Invalid event delivery.");
    const value = input as Record<string, unknown>;
    if (expectedRevision !== undefined && (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1)) {
      throw new RoutineError(400, "Provide a valid expected routine revision.");
    }
    const event = { source: eventName(value.source), type: eventName(value.type), eventId: inputId(value.eventId as string) };
    const data = eventData(value.data);
    if(event.source==='message'&&(!message||expectedRevision===undefined)||message&&(event.source!=='message'||event.type!=='user.message'||!Number.isSafeInteger(message.submissionId)||message.submissionId<1||typeof message.text!=='string'||message.text.length>32000||event.eventId!=='message-'+createHash('sha256').update(JSON.stringify([message.taskId,message.submissionId])).digest('hex')||data.chatId!==message.taskId))throw new RoutineError(400,'Only original native chat input may deliver a message event.');
    if(webhook&&(event.source!=='webhook'||expectedRevision===undefined||event.eventId!=='webhook-'+createHash('sha256').update(JSON.stringify([inputId(webhook.id),inputId(webhook.deliveryId)])).digest('hex')))throw new RoutineError(400,'Invalid original webhook identity.');
    const fingerprint = createHash("sha256").update(JSON.stringify({ ...event, data,...(webhook?{webhook}:{}),...(message?{message}:{}) })).digest("hex");
    const requestKey = "event-" + createHash("sha256").update(JSON.stringify([event.source, event.eventId])).digest("hex");
    const { harness, conversationId, timer } = await this.open();
    const result = await harness.commit(async tx => {
      const { rules } = await tx.doc(routinesDoc);
      const rule = snapshot(rules[key]);
      if (!rule) throw new RoutineError(404, "Routine not found.");
      const previous = await manualReceipt(tx, conversationId, id, requestKey);
      if (previous) {
        if (previous.eventFingerprint !== fingerprint) throw new RoutineError(409, "This event ID already has different content.");
        return { outcome: previous.status === "claimed" ? "accepted" as const : "filtered" as const, receipt: previous };
      }
      if (expectedRevision !== undefined && rule.revision !== expectedRevision) {
        throw new RoutineError(409, "The routine changed during event sync. Run the sync again.");
      }
      if (!rule.event) throw new RoutineError(409, "This routine has no event filter.");
      if(webhook&&(rule.event.source!=='webhook'||rule.event.type!==event.type))throw new RoutineError(409,'The original webhook rule changed.');
      if (rule.event.source !== event.source || rule.event.type !== event.type) return { outcome: "filtered" as const };
      if (rule.status !== "scheduled") throw new RoutineError(409, "Only a scheduled rule can receive a new event.");
      if(message){if(!rule.message||rule.message.taskId!==message.taskId)throw new RoutineError(409,'The original message source changed.');
        if(message.submissionId<=(rule.messageCursor??0))return {outcome:'filtered' as const};
        if(data.keywordMatched!==message.text.toLowerCase().includes(rule.message.keyword.toLowerCase()))throw new RoutineError(400,'The original message keyword result changed.');
      }
      const matches = Object.entries(rule.event.equals).every(([field, expected]) => Object.hasOwn(data, field) && data[field] === expected);
      if (matches && rule.manual) throw new RoutineError(409, "An immediate run for this rule is still being admitted.");
      const now = this.now();
      const issue = event.source === "github" && event.type === "issues.opened" ? githubIssueTarget(data.repository, data.number) : undefined;
      const pullRequest = event.source === 'github' && githubPullRequestEvents.has(event.type) ? githubPullRequestTarget(data) : undefined;
      if (event.source === 'github' && githubPullRequestEvents.has(event.type) && !pullRequest) throw new RoutineError(400, 'Invalid GitHub pull request metadata.');
      const identity = { ...event, ...(issue ? { issue } : {}), ...(pullRequest ? { pullRequest } : {}),...(webhook?{webhook:{...webhook,data}}:{}),...(message?{message:{...message,text:redactCredentials(message.text),sha256:createHash('sha256').update(message.text).digest('hex')}}:{}) };
      const occurrence = { ...occurrenceFor(rule, now, requestKey), trigger: "event" as const, event: identity };
      const receipt: Receipt = { id: occurrence.id, scheduledAt: occurrence.scheduledAt, trigger: "event", event: identity,
        eventFingerprint: fingerprint, status: matches ? "claimed" : "skipped",
        ...(matches && occurrence.action !== "notify" ? executionRef(occurrence) : {}) };
      if (matches) {
        const timerId = await tx.createTask(timer, { routineId: id, revision: rule.revision, firstAt: now, manual: occurrence }, {
          ownership: { kind: "conversation" }, conversationId,
        });
        rules[key] = { ...rule, manual: { timerId, accepted: receipt } };
      }
      if(message){rules[key]!.messageCursor=message.submissionId;delete rules[key]!.messageProblem;}
      return { outcome: matches ? "accepted" as const : "filtered" as const,
        receipt: await recordOccurrence(tx, conversationId, rule, receipt, now) };
    }, context);
    harness.resume();
    return result;
  }

  async history(id: string, includeTaskStatus = false): Promise<RoutineHistoryRecord[]> {
    const key=keyFor(inputId(id));
    const {harness,conversationId}=await this.open();
    await harness.commit(async tx=>{if(!(await tx.doc(routinesDoc)).rules[key]) throw new RoutineError(404,'Routine not found.');},context);
    const root=(await harness.conversation(conversationId,context))!;
    const records: RoutineHistoryRecord[] = [];
    let cursor:Cursor|undefined;
    do {
      const page=await root.entries({order:'ascending'},200,cursor,context);
      for(const entry of page.items) if(entry.kind===occurrenceEntryKind && entry.data && typeof entry.data==='object' && !Array.isArray(entry.data) && entry.data.routineId===id) {
        records.push({...entry.data as RoutineOccurrenceRecord,sequence:Number(entry.id)});
      }
      cursor=page.next;
    } while(cursor);
    if (includeTaskStatus) {
      const overviews = new Map<string, TaskOverview | undefined>();
      for (const record of records) {
        if (record.room && this.options.roomOverview) {
          const overview = await this.options.roomOverview(record.room);
          record.roomStatus = overview?.roomStatus ?? 'missing';
          if (overview?.summary) record.roomSummary = overview.summary.slice(0, 2000);
        }
        if (!record.taskId || !this.options.taskOverview) continue;
        if (!overviews.has(record.taskId)) overviews.set(record.taskId, await this.options.taskOverview(record.taskId));
        const overview = overviews.get(record.taskId);
        record.taskStatus = overview?.status ?? "missing";
        if (overview?.reason) record.taskReason = overview.reason.slice(0, 2000);
        if (overview?.question) record.taskQuestion = overview.question;
        if (overview?.summary) record.taskSummary = overview.summary.slice(0, 2000);
      }
    }
    return records;
  }

  async update(id: string, input: RoutineInput, request?: RoutineUpdate,sourceFingerprint?:string): Promise<Routine> {
    const key = keyFor(inputId(id));
    if (input?.id !== undefined && input.id !== id) throw new RoutineError(400, "A routine update cannot change its ID.");
    validateMutation(request);
    const { harness, conversationId, timer } = await this.open();
    // Scoped forms hash the original body before inheriting settings that later edits may change.
    const inputFingerprint=request?.inputFingerprint&&request.expectedStatus?createHash('sha256').update(JSON.stringify([request.inputFingerprint,request.expectedStatus])).digest('hex'):request?.inputFingerprint;
    if(inputFingerprint&&request) {
      const replay=await harness.commit(tx=>updateReceipt(tx,conversationId,id,request.requestId),context);
      if(replay){if(replay.fingerprint!==inputFingerprint)throw new RoutineError(409,'This update request already has different content.');return replay.result;}
    }
    const details = definition(input);
    const fingerprint = request ? inputFingerprint??createHash('sha256').update(JSON.stringify([request.expectedRevision, details,...(sourceFingerprint?[sourceFingerprint]:[]),...(request.expectedStatus?[{status:request.expectedStatus}]:[])])).digest('hex') : undefined;
    if(sourceFingerprint!==undefined&&request&&!inputFingerprint) {
      const replay=await harness.commit(tx=>updateReceipt(tx,conversationId,id,request.requestId),context);
      if(replay){if(replay.fingerprint!==fingerprint)throw new RoutineError(409,'This update request already has different content.');return replay.result;}
    }
    const binding = await this.validatePrecheck(details),messageCursor=await this.messageBaseline(details);
    if (details.workflow && (!request || !(await harness.commit(tx => updateReceipt(tx, conversationId, id, request.requestId), context)))) {
      await this.validateWorkflow(details);
    }
    const result = await harness.commit(async (tx) => {
      const state=await tx.doc(routinesDoc),{rules}=state;
      const previous = snapshot(rules[key]);
      if (request) {
        const receipt = await updateReceipt(tx, conversationId, id, request.requestId);
        if (receipt) {
          if (receipt.fingerprint !== fingerprint) throw new RoutineError(409, 'This update request already has different content.');
          return { routine: receipt.result };
        }
        if(state.retired?.['update:'+id+':'+request.requestId])throw new RoutineError(409,'This original update request was retired; the existing rule and admitted work remain.');
      }
      if (!previous) throw new RoutineError(404, "Routine not found.");
      if (request && previous.revision !== request.expectedRevision) throw new RoutineError(409, 'The reminder changed. Read the current reminder before editing it.');
      if (request?.expectedStatus && previous.status !== request.expectedStatus) throw new RoutineError(409, 'The original routine pause or run state changed after review.');
      if (previous.status === "cancelled") throw new RoutineError(409, "This routine was cancelled.");
      checkRoutineSource(binding,sourceFingerprint);
      await this.validateTarget(details);
      const keepPaused = request !== undefined && previous.status === 'paused';
      const receipt = async (routine: Routine) => {
        if (request) await tx.appendEntry(conversationId, { kind: 'local.routine.update', data: {
          routineId: id, requestId: request.requestId, fingerprint: fingerprint!, result: routine,
        } });
        return routine;
      };
      if (previous.status === "scheduled" && previous.gmailMailbox?.fingerprint === binding.gmailMailbox?.fingerprint &&
        previous.calendarSource?.fingerprint === binding.calendarSource?.fingerprint &&
        JSON.stringify(definition(previous)) === JSON.stringify(details)) {
        return { routine: await receipt(toRoutine(previous)) };
      }
      const revision = previous.revision + 1;
      const priorClaim = previous.claim ?? previous.manual?.claim;
      const next: StoredRoutine = {
        ...details, id, revision, status: keepPaused ? 'paused' : 'scheduled',
        ...binding,
        ...(messageCursor===undefined?{}:{messageCursor:JSON.stringify(previous.message)===JSON.stringify(details.message)?previous.messageCursor??messageCursor:messageCursor}),
        ...(previous.lastOccurrence ? { lastOccurrence: previous.lastOccurrence } : {}),
        ...(previous.lastStartedAt === undefined ? {} : { lastStartedAt: previous.lastStartedAt }),
        ...(previous.accountCooldown ? { accountCooldown: previous.accountCooldown } : {}),
        ...(previous.lastAccountResult ? { lastAccountResult: previous.lastAccountResult } : {}),
        ...((details.activity || details.accountBackoff) && (priorClaim || previous.lastStarted) ? {
          lastStarted: priorClaim ? { occurrenceId: priorClaim.id, ...executionRef(priorClaim) } : previous.lastStarted,
        } : {}),
      };
      if (!keepPaused && details.schedule.kind !== "event") {
        const firstAt = firstTime(details.schedule, this.now());
        next.nextRunAt = new Date(firstAt).toISOString();
        next.timerId = await tx.createTask(timer, { routineId: id, revision, firstAt }, {
          ownership: { kind: "conversation" }, conversationId,
        });
      }
      await interruptManual(tx, conversationId, previous, this.now());
      await interruptWatchClaim(tx, conversationId, previous, this.now());
      rules[key] = next;
      return { routine: await receipt(toRoutine(next)), previousTimer: previous.timerId, manualTimer: previous.manual?.timerId };
    }, context);
    if (result.manualTimer) await harness.abortTask(result.manualTimer, context);
    if (result.previousTimer) await harness.abortTask(result.previousTimer, context);
    harness.resume();
    return result.routine;
  }

  async cancel(id: string, expectedRevision?: number, requestId?: string): Promise<Routine> {
    const request = requestId === undefined ? undefined : { expectedRevision: expectedRevision!, requestId };
    validateMutation(request);
    const key = keyFor(inputId(id));
    const { harness, conversationId } = await this.open();
    const result = await harness.commit(async (tx) => {
      const replay = await replayMutation(tx, conversationId, id, request, 'cancel');
      if (replay) return { routine: replay };
      const receipt = (result: Routine) => recordMutation(tx, conversationId, request, 'cancel', result);
      const { rules } = await tx.doc(routinesDoc);
      const previous = snapshot(rules[key]);
      if (!previous) throw new RoutineError(404, "Routine not found.");
      if (expectedRevision !== undefined && previous.revision !== expectedRevision) throw new RoutineError(409, 'The reminder changed. Read the current reminder before cancelling it.');
      if (previous.status === "cancelled") return { routine: await receipt(toRoutine(previous)) };
      const next = endSchedule(previous, "cancelled");
      await interruptManual(tx, conversationId, previous, this.now());
      await interruptWatchClaim(tx, conversationId, previous, this.now());
      delete next.manual;
      rules[key] = next;
      return { routine: await receipt(toRoutine(next)), previousTimer: previous.timerId, manualTimer: previous.manual?.timerId };
    }, context);
    if (result.manualTimer) await harness.abortTask(result.manualTimer, context);
    if (result.previousTimer) await harness.abortTask(result.previousTimer, context);
    harness.resume();
    return result.routine;
  }

  async pause(id: string, request?: RoutineUpdate): Promise<Routine> {
    return this.setPaused(id, true, request);
  }

  async resume(id: string, request?: RoutineUpdate): Promise<Routine> {
    return this.setPaused(id, false, request);
  }

  private async setPaused(id: string, paused: boolean, request?: RoutineUpdate): Promise<Routine> {
    validateMutation(request);
    const key = keyFor(inputId(id));
    const { harness, conversationId, timer } = await this.open();
    if (!paused) {
      const target = await harness.commit(async tx => {
        if (await replayMutation(tx, conversationId, id, request, 'resume')) return;
        return snapshot((await tx.doc(routinesDoc)).rules[key]);
      }, context);
      if (target?.status === 'paused') await this.validateWorkflow(target);
    }
    const result = await harness.commit(async tx => {
      const action = paused ? 'pause' : 'resume';
      const replay = await replayMutation(tx, conversationId, id, request, action);
      if (replay) return { routine: replay };
      const receipt = (result: Routine) => recordMutation(tx, conversationId, request, action, result);
      const { rules } = await tx.doc(routinesDoc);
      const rule = snapshot(rules[key]);
      if (!rule) throw new RoutineError(404, "Routine not found.");
      if (request && rule.revision !== request.expectedRevision) throw new RoutineError(409, 'The routine changed. Read it again before changing its status.');
      if (rule.schedule.kind === "once" && (paused || rule.status !== 'paused') || (rule.status !== "scheduled" && rule.status !== "paused")) {
        throw new RoutineError(409, "Only a scheduled recurring rule or a paused imported rule can change its pause status.");
      }
      if (paused) {
        if (rule.status === "paused") return { routine: await receipt(toRoutine(rule)) };
        const next = endSchedule(rule, "paused");
        // A claimed task may have been admitted before the timer could record its result.
        const claim = rule.claim ?? rule.manual?.claim;
        const pending = [rule.claim, rule.manual?.claim].flatMap(value => value?.precheck && ('http' in value.precheck||'files' in value.precheck||'tool' in value.precheck) && value.precheckResult?.status === 'changed'
          ? [{ id: value.id, ...executionRef(value), action: value.action, scheduledAt: value.scheduledAt, sha256: value.precheckResult.sha256,...(value.fileSnapshot?{fileSnapshot:snapshot(value.fileSnapshot)}:{}) }] : []);
        if (pending.length) next.pendingHttp = [...new Map([...(rule.pendingHttp ?? []), ...pending].map(value => [value.id, value])).values()];
        if (rule.overlapPolicy === "skip" && claim) {
          next.lastStarted = { occurrenceId: claim.id, ...executionRef(claim) };
        }
        await interruptManual(tx, conversationId, rule, this.now());
        await interruptWatchClaim(tx, conversationId, rule, this.now());
        delete next.manual;
        rules[key] = next;
        return { routine: await receipt(toRoutine(next)), previousTimer: rule.timerId, manualTimer: rule.manual?.timerId };
      }
      if (rule.status === "scheduled") return { routine: await receipt(toRoutine(rule)) };
      await this.validateTarget(rule);
      if (rule.schedule.kind === "event") {
        const next = { ...rule, status: "scheduled", firstSlotAfterResume: new Date(this.now()).toISOString() } as const;
        rules[key] = next;
        return { routine: await receipt(toRoutine(next)) };
      }
      const firstAt = nextRoutineTime(rule.schedule, this.now());
      if (firstAt === undefined) throw new RoutineError(409, "This routine has no future occurrence.");
      const timerId = await tx.createTask(timer, { routineId: id, revision: rule.revision, firstAt }, {
        ownership: { kind: "conversation" }, conversationId,
      });
      const nextRunAt = new Date(firstAt).toISOString();
      const next: StoredRoutine = { ...rule, status: "scheduled", nextRunAt, timerId, firstSlotAfterResume: nextRunAt };
      rules[key] = next;
      return { routine: await receipt(toRoutine(next)) };
    }, context);
    if (result.manualTimer) await harness.abortTask(result.manualTimer, context);
    if (result.previousTimer) await harness.abortTask(result.previousTimer, context);
    harness.resume();
    return result.routine;
  }

  async settleBudget(occurrenceId: string): Promise<void> {
    const [id, revision, keyPart, extra] = occurrenceId.split("/");
    if (!id || !revision || !keyPart || extra !== undefined) return;
    const manual = /^(?:manual|event)-[a-f0-9]{64}$/.test(keyPart);
    if (!manual && !Number.isFinite(Date.parse(keyPart))) return;
    const key = keyFor(id);
    const { harness,conversationId } = await this.open();
    const previousTimer = await harness.commit(async (tx) => {
      const { rules } = await tx.doc(routinesDoc);
      const rule = snapshot(rules[key]);
      const known=await recordedOccurrence(tx,conversationId,occurrenceId);
      if(known.budgetRecorded) return;
      let origin=known.record;
      if(!manual && !origin && rule && String(rule.revision)===revision && rule.action!=='notify' && (rule.claim?.id===occurrenceId || rule.lastOccurrence?.id===occurrenceId)) {
        const occurrence=occurrenceFor(rule,Date.parse(keyPart));
        origin={id:occurrenceId,scheduledAt:keyPart,status:'claimed',...executionRef(occurrence),...(occurrence.timing ? {timing:occurrence.timing} : {}),routineId:rule.id,revision:rule.revision,action:rule.action,objective:rule.objective,missedPolicy:rule.missedPolicy,budgetPolicy:rule.budgetPolicy,...(rule.budget ? {budget:rule.budget} : {}),recordedAt:this.now()};
      }
      if(!origin || origin.action==='notify') return;
      const { scheduledAt } = origin;
      const claim = manual ? rule?.manual?.claim : rule?.claim;
      const precheck = origin.precheck ?? (claim?.id === occurrenceId ? claim.precheckResult : undefined);
      const lastOccurrence:Receipt={id:occurrenceId,scheduledAt,status:'budget_exhausted',...(origin.room ? { room: origin.room } : {taskId:origin.taskId ?? taskIdFor(occurrenceId)}),
        ...(origin.timing ? {timing:origin.timing} : {}),...(precheck ? {precheck} : {}),...(origin.gmail ? {gmail:origin.gmail} : {})};
      await tx.appendEntry(conversationId,{kind:occurrenceEntryKind,data:{...origin,...lastOccurrence,recordedAt:this.now()}});
      if (manual) {
        if (rule?.manual && claim?.id === occurrenceId) {
          rules[key] = { ...rule, manual: { ...rule.manual, budgetSettled: true } };
        }
        if (origin.trigger === "event" && rule?.schedule.kind === "event" && rule.status === "scheduled" &&
          String(rule.revision) === revision && rule.budgetPolicy === "pause" &&
          (!rule.firstSlotAfterResume || scheduledAt >= rule.firstSlotAfterResume)) {
          rules[key] = endSchedule(rules[key]!, "paused");
        }
        return;
      }
      if(!rule || String(rule.revision)!==revision || rule.action==='notify' || rule.status==='cancelled') return;
      if (rule.firstSlotAfterResume && scheduledAt < rule.firstSlotAfterResume) return;
      const previous=rule.lastOccurrence;
      const next = !previous || previous.scheduledAt <= scheduledAt ? { ...rule, lastOccurrence } : rule;
      if (rule.budgetPolicy === "pause") {
        rules[key] = endSchedule(next, "paused");
        return rule.timerId;
      }
      rules[key] = next;
      return undefined;
    }, context);
    if (previousTimer) await harness.abortTask(previousTimer, context);
  }

  async close(): Promise<void> {
    const session = await this.session;
    if (session) await session.harness.close(context);
  }
}
