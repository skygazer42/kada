// Boat command/status and copy receipts adapted from OpenMausBot@3aec210054cdbafec0701100796335f0de1a5b8e (Apache-2.0).
import { z } from 'zod';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { cloudMachineId } from './cloud-provider.js';
const digest=z.string().regex(/^[a-f0-9]{64}$/),base={id:digest,resourceKey:digest,workspace:z.string(),provider:z.string().regex(/^[a-z][a-z0-9_-]{0,31}$/),machineId:cloudMachineId,driverKey:digest,ownerHash:digest,fingerprint:digest,revision:z.number().int().positive(),createdAt:z.number().int(),updatedAt:z.number().int()};
export const boatCommandResultSchema=z.object({running:z.boolean(),status:z.enum(['running','exited','lost']).optional(),exitCode:z.number().int().nullable().optional(),stdout:z.string().max(262144).default(''),stderr:z.string().max(262144).default(''),stdoutTruncated:z.boolean().optional(),stderrTruncated:z.boolean().optional(),signal:z.string().max(100).optional(),oomKilled:z.boolean().optional()});
const commandSchema=z.object({...base,kind:z.literal('exec'),state:z.enum(['unknown','running','finished','lost','refused']),processId:z.number().int().positive().safe().optional(),
  result:z.object({exitCode:z.number().int().nullable(),stdout:z.string().max(4000),stderr:z.string().max(2000),outputCut:z.boolean(),signal:z.string().max(100).optional(),outOfMemory:z.boolean().optional(),observedAt:z.number().int()}).strict().optional(),error:z.string().max(300).optional()}).strict();
const copySchema=z.object({...base,kind:z.enum(['copy_from_computer','copy_to_computer']),state:z.enum(['unknown','complete','refused','lost']),source:z.string().max(4096),destination:z.string().max(4096),
  file:z.object({path:z.string().max(4096),bytes:z.number().int().nonnegative().max(2*1024**3),sha256:digest}).strict().optional(),error:z.string().max(300).optional()}).strict();
export const boatWorkSchema=z.discriminatedUnion('kind',[commandSchema,copySchema]);
export type BoatWork=z.output<typeof boatWorkSchema>;
export type BoatCommand=Extract<BoatWork,{kind:'exec'}>;
export type BoatCopy=Exclude<BoatWork,BoatCommand>;
export type SaveBoatWork=()=>Promise<void>;
export const boatWorkPending=(row:BoatWork)=>row.state==='unknown'||row.state==='running';
export function boatWorkResult(row:BoatWork):CallToolResult{
  return {isError:row.state==='unknown'||row.state==='lost'||row.state==='refused'||row.kind==='exec'&&row.state==='finished'&&row.result?.exitCode!==0,content:[{type:'text',text:JSON.stringify({
    ...(row.kind==='exec'?{process_id:'bg-'+row.id,status:row.state,...(row.result?{...row.result,observedAt:new Date(row.result.observedAt).toISOString()}:{})}: {id:row.id,status:row.state,source:row.source,destination:row.destination,...(row.file?{file:row.file}:{})}),
    ...(row.error?{error:row.error}:{}),...(row.state==='running'?{next:'Use exec_status with this original process_id until finished. Do not start another copy. Completion does not automatically resume or notify this task.'}:{}),
    ...(row.state==='unknown'?{note:'The original effect is unconfirmed. Keep this receipt; do not repeat the command or upload blindly.'}:{})})}]};
}
