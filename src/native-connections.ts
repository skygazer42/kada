import { createHash } from 'node:crypto';
import { z } from 'zod';
import { McpProposalError,type McpTools } from './mcp-tools.js';
import type { RemoteDevice } from './remote.js';
import type { McpNativeOAuthContext } from './mcp-oauth.js';

// OpenMaus McpServersPanel connect/discover/enable flows on the existing paired Kada/Pi MCP service.
// Source/license: third_party/OpenMausBot/NATIVE-CONNECTION-SOURCES.json.
const id=z.string().regex(/^[a-z0-9][a-z0-9-]{0,31}$/),hash=z.string().regex(/^[a-f0-9]{64}$/);
const tools=z.array(z.string().min(1).max(256).refine(value=>!/[\p{Cc}]/u.test(value))).max(512).refine(rows=>new Set(rows).size===rows.length);
export const nativeConnectionGrantSchema=z.object({connectionId:id,grantId:z.string().uuid(),binding:hash,tools}).strict();
export type NativeConnectionGrant=z.output<typeof nativeConnectionGrantSchema>;
export const nativeConnectionSaveSchema=z.discriminatedUnion('operation',[
  z.object({operation:z.enum(['login','logout','discover','disable']),requestId:z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),version:hash,binding:hash}).strict(),
  z.object({operation:z.literal('enable'),requestId:z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),version:hash,binding:hash,tools:tools.min(1)}).strict(),
]);
export type NativeConnectionSave=z.output<typeof nativeConnectionSaveSchema>;
export const nativeConnectionActionSchema=z.discriminatedUnion('action',[
  z.object({action:z.literal('state')}).strict(),
  z.object({action:z.enum(['save','receipt','authorization']),body:nativeConnectionSaveSchema}).strict(),
]);
export function nativeConnectionContext(pairingId:string,grant:Pick<NativeConnectionGrant,'connectionId'|'grantId'|'binding'>,requestId:string):McpNativeOAuthContext{
  return {pairingId,grantId:grant.grantId,connectionId:grant.connectionId,binding:grant.binding,requestId};
}
export function nativeConnectionRequest(context:McpNativeOAuthContext){return 'phone-connection-'+createHash('sha256').update(JSON.stringify(context)).digest('hex');}
export async function nativeConnectionScope(mcp:McpTools,device:RemoteDevice,connectionId:string,grantId:string){
  const grant=device.sharedConnections?.find(row=>row.connectionId===connectionId&&row.grantId===grantId);
  if(!grant)throw new McpProposalError(403,'The original application connection grant was withdrawn.');
  nativeConnectionGrantSchema.parse(grant);const current=await mcp.nativeConnectionIdentity(connectionId);
  if(!current||current.binding!==grant.binding)throw new McpProposalError(409,'The original connection definition changed. Obtain a fresh owner grant.');
  return grant;
}
