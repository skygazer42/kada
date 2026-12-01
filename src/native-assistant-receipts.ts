import { createHash } from 'node:crypto';
import { z } from 'zod';
import { AssistantError } from './assistants.js';

// Thin reader for original native Assistants.operations; source settings flow remains OpenMaus-derived.
// References: third_party/OpenMausBot/NATIVE-ASSISTANT-SOURCES.json. No second operation ledger.
const requestId=z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),roleId=z.string().regex(/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/);
export const nativeAssistantReceiptSchema=z.discriminatedUnion('kind',[
  z.object({kind:z.literal('create'),requestId,body:z.record(z.string(),z.unknown())}).strict(),
  z.object({kind:z.literal('update'),requestId,roleId,body:z.record(z.string(),z.unknown())}).strict(),
]).refine(value=>value.body.requestId===value.requestId,'Use the exact original raw request ID in the full original body.');

export function pairedAssistantSettingsInput(pairingId:string,project:string,input:Record<string,unknown>){
  const parsed=requestId.safeParse(input.requestId);
  if(!parsed.success)throw new AssistantError(400,'Provide the original assistant settings request ID.');
  return {...input,requestId:createHash('sha256').update(JSON.stringify([pairingId,project,parsed.data])).digest('hex')};
}
