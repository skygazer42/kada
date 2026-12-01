import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { LocalRuntime } from './runtime.js';
import { ModelProposalError } from './provider-settings.js';
import { redactCredentials } from './util.js';

// OpenMaus model/permissions/MCP selections on original Pi settings, with original native CAS receipts.
// Fixed source and license: third_party/OpenMausBot/NATIVE-PROJECT-SETTINGS-SOURCES.json.
const request=z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),version=z.string().regex(/^[a-f0-9]{64}$/);
const model=z.object({provider:z.string().min(1).max(128),modelId:z.string().min(1).max(256)}).strict().nullable();
const tool=z.object({id:z.string().regex(/^[a-z0-9][a-z0-9-]{0,31}$/),tool:z.string().min(1).max(256).refine(value=>!/[\p{Cc}]/u.test(value))}).strict();
export const projectModelInput=z.object({requestId:request,version,model}).strict();
export const projectToolsInput=z.object({requestId:request,version,tools:z.array(tool).max(512).refine(rows=>new Set(rows.map(row=>JSON.stringify([row.id,row.tool]))).size===rows.length).nullable()}).strict();
export const projectSettingsReceipt=z.discriminatedUnion('kind',[
  z.object({kind:z.literal('model'),requestId:request,body:projectModelInput}).strict(),
  z.object({kind:z.literal('mcp-tools'),requestId:request,body:projectToolsInput}).strict(),
]).refine(value=>value.requestId===value.body.requestId);
export function pairedProjectInput(pairingId:string,project:string,raw:unknown,kind:'model'|'mcp-tools'){
  const parsed=(kind==='model'?projectModelInput:projectToolsInput).safeParse(raw);
  if(!parsed.success||!version.safeParse(pairingId).success)throw new ModelProposalError(400,'Provide only the original project setting, version and request identity.');
  return {...parsed.data,requestId:'phone-project-'+createHash('sha256').update(JSON.stringify([pairingId,project,parsed.data.requestId])).digest('hex')};
}
export async function nativeProjectSettingsState(runtime:LocalRuntime,project:string,projectId:string){
  const [settings,catalog,mcp]=await Promise.all([runtime.providers.projectModelSettings(project,runtime.config.model),runtime.providers.list(runtime.config.model,project),runtime.mcp.projectToolSettings(project)]);
  const result={projectId,model:{...settings,catalog:catalog.flatMap(provider=>provider.models.map(row=>({provider:provider.id,modelId:row.id,name:redactCredentials(row.name),priceKnown:row.priceKnown,checkStatus:row.check?.status??'unchecked',...(row.check?.checkedAt?{checkedAt:row.check.checkedAt}:{})})))},mcp};
  return JSON.parse(JSON.stringify(result,(_key,value)=>typeof value==='string'?redactCredentials(value):value)) as typeof result;
}
