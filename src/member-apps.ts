import { createHash } from 'node:crypto';
import type { Context } from '@earendil-works/chord';
import { defineExtension, type Extension, type JsonObject, type ToolExecutionApi, type ToolRegistration } from '@earendil-works/pi-durable';
import { projectRoot, type McpPin, type McpTools } from './mcp-tools.js';
import { projectGmailExtension, type ProjectGmail } from './project-gmail.js';
import { calendarFreeBusyTool, projectCalendarExtension, type ProjectCalendars } from './project-calendars.js';
import { Workspace } from './workspace.js';

export type MemberAppPin = { workspace: string; project: string; mcp: Pick<McpPin, 'id' | 'revision' | 'tools'>[]; gmail?: string; calendar?: { fingerprint: string; available: boolean } };
export function memberAppKey(pin: MemberAppPin, scope: readonly string[]) { return 'local_member_apps_' + createHash('sha256').update(JSON.stringify([pin, scope])).digest('hex'); }

export class MemberApplications {
  constructor(private readonly mcp: McpTools, private readonly gmail: ProjectGmail, private readonly calendars: ProjectCalendars) {}

  async pin(workspace: string, tools: readonly string[]): Promise<MemberAppPin | undefined> {
    const pins = await this.mcp.pins(workspace), { project } = await this.gmail.source(workspace);
    const mailbox = tools.some(tool => ['project_gmail_search', 'project_gmail_read'].includes(tool)) ? await this.gmail.assistantMailbox(project) : undefined;
    const calendar = tools.some(tool => ['project_calendar_list', 'project_calendar_available'].includes(tool)) ? await this.calendars.assistantCalendar(project) : undefined;
    const selected: MemberAppPin['mcp'] = [];
    for (const pin of pins) {
      const allowed = pin.tools.filter(name => !(pin.id === mailbox?.id && /(^|_)gmail(_|$)/.test(name)) &&
        !(pin.id === calendar?.id && ['list-events', 'list-calendars', calendarFreeBusyTool].includes(name)) &&
        pin.discovery?.some(tool => tool.name === name && tool.readOnly) && !pin.approvalTools?.includes(name));
      if (!allowed.length) continue;
      const offered = await this.mcp.tools([{ ...pin, tools: allowed }]);
      const names = allowed.filter((_name, index) => tools.includes(offered[index]!.name));
      if (names.length) selected.push({ id: pin.id, revision: pin.revision, tools: names });
    }
    const calendarPin = calendar && pins.find(pin => pin.id === calendar.id);
    const available = !!calendarPin?.tools.includes(calendarFreeBusyTool) && !!calendarPin.discovery?.some(tool => tool.name === calendarFreeBusyTool && tool.readOnly) && !calendarPin.approvalTools?.includes(calendarFreeBusyTool);
    if (!selected.length && !mailbox && !calendar) return;
    return { workspace, project, mcp: selected, ...(mailbox ? { gmail: mailbox.fingerprint } : {}),
      ...(calendar ? { calendar: { fingerprint: calendar.fingerprint, available } } : {}) };
  }

  async extension(pin: MemberAppPin, scope: readonly string[], authorize: (api: ToolExecutionApi, context: Context, name: string) => Promise<void>): Promise<Extension> {
    const permit = async (api: ToolExecutionApi, context: Context, name: string) => {
      if ((await Workspace.open(pin.workspace, { create: false })).root !== pin.workspace || await projectRoot(pin.workspace) !== pin.project) {
        throw new Error('The original member application project or workspace changed.');
      }
      await authorize(api, context, name);
    };
    const tools: ToolRegistration[] = [];
    for (const selected of pin.mcp) {
      const offered = await this.mcp.tools([selected]);
      for (const [index, tool] of offered.entries()) {
        const name = selected.tools[index]!;
        tools.push({ ...tool, replay: 'safe' as const, execute: async (args: JsonObject, api: ToolExecutionApi, context: Context) => {
          await permit(api, context, tool.name);
          const current = (await this.mcp.pins(pin.workspace)).find(item => item.id === selected.id && item.revision === selected.revision && item.tools.includes(name));
          if (!current || current.approvalTools?.includes(name) || !current.discovery?.some(item => item.name === name && item.readOnly)) {
            throw new Error('The original member project application permission changed.');
          }
          const result = await this.mcp.runReadOnly(pin.workspace, { id: selected.id, revision: selected.revision, tool: name, arguments: args }, context.abortSignal,
            () => permit(api, context, tool.name));
          return { output: result.content.map(item => item.type === 'text' ? { type: 'text' as const, text: item.text }
            : item.type === 'image' ? { type: 'image' as const, data: item.data, mimeType: item.mimeType }
            : { type: 'text' as const, text: `MCP returned an unsupported ${item.type} result.` }), isError: result.isError === true };
        } });
      }
    }
    const reads: Extension[] = [...(pin.gmail ? [projectGmailExtension(this.gmail, pin.workspace, pin.gmail, undefined, permit)] : []),
      ...(pin.calendar ? [projectCalendarExtension(this.calendars, pin.workspace, pin.calendar.fingerprint, pin.calendar.available, permit)] : [])];
    for (const extension of reads) {
      for (const tool of extension.tools ?? []) tools.push({ ...tool, execute: async (args: JsonObject, api: ToolExecutionApi, context: Context) => {
        await permit(api, context, tool.name);
        return tool.execute(args, api, context);
      } });
    }
    return defineExtension({ name: memberAppKey(pin, scope), tools: tools.filter(tool => scope.includes(tool.name)) });
  }
}
