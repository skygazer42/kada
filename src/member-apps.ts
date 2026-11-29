import { createHash } from 'node:crypto';
import type { Context } from '@earendil-works/chord';
import { defineExtension, type Extension, type JsonObject, type ToolExecutionApi, type ToolRegistration } from '@earendil-works/pi-durable';
import { createToolSearchTool } from '@earendil-works/pi-durable/tool-search';
import { projectRoot, type McpPin, type McpTools } from './mcp-tools.js';
import { gmailMutations, projectGmailExtension, projectGmailWrites, type GmailMutation, type ProjectGmail } from './project-gmail.js';
import { calendarFreeBusyTool, calendarMutations, projectCalendarExtension, projectCalendarWrites, type CalendarMutation, type ProjectCalendars } from './project-calendars.js';
import { Workspace } from './workspace.js';
import type { Approval, requestApproval } from './approvals.js';

export type MemberAppPin = { workspace: string; project: string; mcp: Pick<McpPin, 'id' | 'revision' | 'tools'>[];
  discovery?: 'deferred';
  approvalMcp?: Pick<McpPin,'id'|'revision'|'tools'>[]; gmail?: string; gmailWrites?: GmailMutation[];
  calendar?: { fingerprint: string; available: boolean }; calendarWrites?: CalendarMutation[] };
export function memberAppKey(pin: MemberAppPin, scope: readonly string[]) { return 'local_member_apps_' + createHash('sha256').update(JSON.stringify([pin, scope])).digest('hex'); }
export function readOnlyAppPin(pin:MemberAppPin):MemberAppPin {
  const {approvalMcp:_approvalMcp,gmailWrites:_gmailWrites,calendarWrites:_calendarWrites,discovery:_discovery,...reads}=pin;
  return {...reads,...(reads.mcp.reduce((count,item)=>count+item.tools.length,0)>20?{discovery:'deferred' as const}:{})};
}

export class MemberApplications {
  constructor(private readonly mcp: McpTools, private readonly gmail: ProjectGmail, private readonly calendars: ProjectCalendars) {}

  async pin(workspace: string, tools: readonly string[]): Promise<MemberAppPin | undefined> {
    const pins = await this.mcp.pins(workspace), { project } = await this.gmail.source(workspace);
    const mailbox = tools.some(tool => tool.startsWith('project_gmail_')) ? await this.gmail.assistantMailbox(project) : undefined;
    const calendar = tools.some(tool => tool.startsWith('project_calendar_')) ? await this.calendars.assistantCalendar(project) : undefined;
    const selected: MemberAppPin['mcp'] = [];
    const approved: NonNullable<MemberAppPin['approvalMcp']> = [];
    for (const pin of pins) {
      const allowed = pin.tools.filter(name => !(pin.id === mailbox?.id && /(^|_)gmail(_|$)/.test(name)) &&
        !(pin.id === calendar?.id && ['list-events', 'list-calendars', calendarFreeBusyTool].includes(name)) &&
        pin.discovery?.some(tool => tool.name === name && tool.readOnly) && !pin.approvalTools?.includes(name));
      const actions=pin.tools.filter(name=>pin.approvalTools?.includes(name) && !(pin.id===mailbox?.id && /(^|_)gmail(_|$)/.test(name)) &&
        !(pin.id===calendar?.id && calendarMutations.some(tool=>tool===name)));
      for (const [names,target] of [[allowed,selected],[actions,approved]] as const) {
        const offered=await this.mcp.tools([{...pin,tools:names}]);
        const included=names.filter((_name,index)=>tools.includes(offered[index]!.name));
        if(included.length)target.push({id:pin.id,revision:pin.revision,tools:included});
      }
    }
    const calendarPin = calendar && pins.find(pin => pin.id === calendar.id);
    const available = !!calendarPin?.tools.includes(calendarFreeBusyTool) && !!calendarPin.discovery?.some(tool => tool.name === calendarFreeBusyTool && tool.readOnly) && !calendarPin.approvalTools?.includes(calendarFreeBusyTool);
    const gmailPin=mailbox&&pins.find(pin=>pin.id===mailbox.id);
    const gmailWrites=gmailMutations.filter(tool=>gmailPin?.tools.includes(tool)&&gmailPin.approvalTools?.includes(tool));
    const calendarWrites=calendarMutations.filter(tool=>calendarPin?.tools.includes(tool)&&calendarPin.approvalTools?.includes(tool));
    if (!selected.length && !approved.length && !mailbox && !calendar) return;
    return { workspace, project, mcp: selected, ...(mailbox ? { gmail: mailbox.fingerprint } : {}),
      ...(selected.concat(approved).reduce((count,pin)=>count+pin.tools.length,0)>20?{discovery:'deferred' as const}:{}),
      ...(approved.length?{approvalMcp:approved}:{}),...(gmailWrites.length?{gmailWrites}:{}),...(calendarWrites.length?{calendarWrites}:{}),
      ...(calendar ? { calendar: { fingerprint: calendar.fingerprint, available } } : {}) };
  }

  private async requireProject(pin:MemberAppPin) {
    if ((await Workspace.open(pin.workspace,{create:false})).root!==pin.workspace || await projectRoot(pin.workspace)!==pin.project) throw new Error('The original member application project or workspace changed.');
  }

  async validateApproval(pin:MemberAppPin,scope:readonly string[],request:Approval) {
    await this.requireProject(pin);
    if(!request.member || !scope.includes(request.member.modelTool))throw new Error('This action is outside the original member tool scope.');
    if(request.gmail) {
      if(request.gmail.workspace!==pin.workspace || request.gmail.fingerprint!==pin.gmail || !pin.gmailWrites?.some(tool=>tool===request.tool))throw new Error('The original member mailbox action changed.');
      await this.gmail.mutationTarget(request.gmail,request.tool);return;
    }
    if(request.calendar) {
      if(request.calendar.workspace!==pin.workspace || request.calendar.fingerprint!==pin.calendar?.fingerprint || !pin.calendarWrites?.some(tool=>tool===request.tool))throw new Error('The original member calendar action changed.');
      await this.calendars.mutationTarget(request.calendar,request.tool);return;
    }
    const saved=pin.approvalMcp?.find(item=>item.id===request.pin.id && item.revision===request.pin.revision && item.tools.includes(request.tool));
    const current=(await this.mcp.pins(pin.workspace)).find(item=>item.id===request.pin.id && item.revision===request.pin.revision && item.tools.includes(request.tool));
    if(!saved || !current || !(await this.mcp.tools([{...saved,tools:[request.tool]}])).some(tool=>tool.name===request.member!.modelTool))throw new Error('The original member project action permission changed.');
  }

  async extension(pin: MemberAppPin, scope: readonly string[], authorize: (api: ToolExecutionApi, context: Context, name: string) => Promise<void>, request?:typeof requestApproval, hostId?:string): Promise<Extension> {
    const permit = async (api: ToolExecutionApi, context: Context, name: string) => {
      await this.requireProject(pin);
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
    if(request)for(const selected of pin.approvalMcp??[]) {
      for(const tool of await this.mcp.tools([{...selected,approvalTools:selected.tools}],request))tools.push({...tool,execute:async(args:JsonObject,api:ToolExecutionApi,context:Context)=>{
        await permit(api,context,tool.name);return tool.execute(args,api,context);
      }});
    }
    const reads: Extension[] = [...(pin.gmail ? [projectGmailExtension(this.gmail, pin.workspace, pin.gmail, undefined, permit)] : []),
      ...(pin.calendar ? [projectCalendarExtension(this.calendars, pin.workspace, pin.calendar.fingerprint, pin.calendar.available, permit)] : []),
      ...(request&&pin.gmail&&pin.gmailWrites?.length?[projectGmailWrites(this.gmail,{workspace:pin.workspace,fingerprint:pin.gmail},pin.gmailWrites,request)]:[]),
      ...(request&&hostId&&pin.calendar&&pin.calendarWrites?.length?[projectCalendarWrites(this.calendars,{workspace:pin.workspace,fingerprint:pin.calendar.fingerprint},hostId,pin.calendarWrites,request)]:[])];
    for (const extension of reads) {
      for (const tool of extension.tools ?? []) tools.push({ ...tool, execute: async (args: JsonObject, api: ToolExecutionApi, context: Context) => {
        await permit(api, context, tool.name);
        return tool.execute(args, api, context);
      } });
    }
    const selected:ToolRegistration[]=tools.filter(tool=>scope.includes(tool.name)).map(tool=>pin.discovery==='deferred'&&tool.name.startsWith('mcp_')?{...tool,deferred:true as const}:tool);
    if(pin.discovery==='deferred') {
      const search:ToolRegistration=createToolSearchTool();
      selected.push({...search,execute:async(args,api,context)=>{
        await permit(api,context,search.name);
        return search.execute(args,api,context);
      }});
    }
    return defineExtension({ name: memberAppKey(pin, scope), tools: selected });
  }
}
