import { createHash } from 'node:crypto';
import { join } from 'node:path';
import type { TaskStatus } from './client.js';
import type { RoutineOccurrence } from './routines.js';
import { atomicJson, readJson, SerialQueue } from './util.js';

export type Notification = {id:string; taskId?:string; routineId?:string;workspace?:string; revision:number; event:string; at:number; detail:string; readAt:number|null; changeGroup?:string; resultHash?:string};
type Inbox = {read:Record<string,number>; reminders:Notification[]};
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const visible = new Set(['completed','failed','waiting_user','blocked','needs_attention','clarifying','awaiting_confirmation','budget_limited']);

export function taskNotifications(status: TaskStatus): Notification[] {
  const memberQuestions=(status.roomQuestions??[]).map(question=>({id:hash([status.id,'room-question',question.turnId,question.id]),taskId:status.id,revision:question.revision,event:'waiting_user',at:question.createdAt,detail:`${question.name}: an original team work needs information.\nrooms questions ${status.id}`,readAt:null}));
  const workflowDecisions=(status.workflowApprovals??[]).map(approval=>({id:hash([status.id,'workflow-approval',approval.turnId,approval.id,approval.digest]),taskId:status.id,
    revision:approval.workflowRevision,event:'waiting_user',at:approval.createdAt,detail:`${approval.title}: ${approval.prompt}\nrooms workflow-approvals ${status.id}`,readAt:null}));
  const memberActions=(status.approvals??[]).filter(action=>action.member&&action.status==='pending').map(action=>({
    id:hash([status.id,'member-approval',action.id,action.digest]),taskId:status.id,revision:action.member!.assistantRevision,event:'waiting_user',
    at:action.createdAt,detail:`${action.member!.name}: review ${action.connection}/${action.tool} with /attach ${status.id}, then /approvals.`,readAt:null,
  }));
  if (!status.goal && status.userQuestion) return [...memberActions,{ id: hash([status.id, 'question', status.userQuestion.id]), taskId: status.id,
    revision: 1, event: 'waiting_user', at: status.userQuestion.createdAt, detail: status.userQuestion.text, readAt: null }];
  return [...memberQuestions,...workflowDecisions,...memberActions,...(status.goal?.events ?? []).filter(event => visible.has(event.type)).map(event => ({
    id:hash([status.id,event.at,event.type,event.detail,event.revision ?? 1]),taskId:status.id,revision:event.revision ?? 1,
    event:event.type,at:event.at,detail:event.detail,readAt:null,
    ...(status.routineOccurrenceId ? {routineId:status.routineOccurrenceId.split('/')[0]} : {}),
    ...(status.routineNotifyOnChange && event.type === 'completed' && event.resultHash ? {changeGroup:status.routineOccurrenceId!.split('/').slice(0,2).join('/'),resultHash:event.resultHash} : {}),
  }))];
}

/** Only read marks and due reminder receipts are custom state; task events stay in Pi. */
export class NotificationStore {
  private changes = new SerialQueue();
  private path: string;
  constructor(dataDir:string) { this.path = join(dataDir,'notifications.json'); }
  private async load(): Promise<Inbox> {
    try { return await readJson<Inbox>(this.path); }
    catch(error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {read:{},reminders:[]}; throw error; }
  }
  async list(derived:Notification[]) {
    const stored = await this.load();
    const previous = new Map<string,string>();
    const changed = derived.toSorted((a,b) => a.at-b.at).filter(event => {
      if (!event.changeGroup || !event.resultHash) return true;
      const last = previous.get(event.changeGroup);
      previous.set(event.changeGroup,event.resultHash);
      return last !== event.resultHash;
    });
    const events = new Map([...stored.reminders,...changed].map(event => [event.id,event]));
    return [...events.values()].map(event => ({...event,readAt:stored.read[event.id] ?? null})).sort((a,b) => b.at-a.at || a.id.localeCompare(b.id));
  }
  async mark(ids:string[],derived:Notification[]) {
    return this.changes.run(async () => {
      const stored = await this.load(), events = await this.list(derived);
      for (const id of ids) {
        if (!events.some(event => event.id === id)) throw new Error('Notification not found.');
        stored.read[id] ??= Date.now();
      }
      await atomicJson(this.path,stored);
      return {ok:true};
    });
  }
  async notify(occurrence:RoutineOccurrence,requireAdmission?:()=>Promise<void>) {
    return this.changes.run(async () => {
      if (requireAdmission) await requireAdmission();
      const stored = await this.load(), id = hash(['routine',occurrence.id]);
      if (!stored.reminders.some(event => event.id === id)) {
        const count = occurrence.gmail?.messageIds.length;
        let detail = occurrence.objective;
        if (occurrence.calendar?.length) {
          detail += '\n' + occurrence.calendar.map(event => event.title + ' · ' + event.start).join('\n');
        } else if (count) {
          detail += ' (' + count + ' new Gmail ' + (count === 1 ? 'match' : 'matches') + ')';
        }
        stored.reminders.push({id,routineId:occurrence.routineId,revision:occurrence.revision,event:'reminder',at:Date.parse(occurrence.scheduledAt),detail,readAt:null});
        if (requireAdmission) await requireAdmission();
        await atomicJson(this.path,stored);
      }
    });
  }
  async notified(occurrenceId: string) { return this.changes.run(async () => (await this.load()).reminders.some(item => item.id === hash(['routine', occurrenceId]))); }
  async system(key: string, detail: string, workspace?: string) {
    return this.changes.run(async () => {
      const saved = await this.load();
      const id = hash(['system', key]);
      if (saved.reminders.some(row => row.id === id)) return;

      saved.reminders.push({
        id,
        revision: 1,
        event: key.startsWith('brief:') ? 'brief' : 'budget_limited',
        at: Date.now(),
        detail,
        readAt: null,
        ...(workspace ? { workspace } : {}),
      });
      await atomicJson(this.path, saved);
    });
  }
}
