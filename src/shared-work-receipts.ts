import { z } from 'zod';

// Native shared-work replies read the existing Pi/work-item receipts; no new ledger or execution path.
const base={resourceId:z.string().uuid().regex(/^[a-f0-9-]+$/),requestId:z.string().regex(/^[A-Za-z0-9_-]{1,100}$/)},runId=z.string().uuid().regex(/^[a-f0-9-]+$/);
export const sharedWorkReceiptSchema=z.discriminatedUnion('kind',[
  z.object({kind:z.literal('item-create'),resourceId:z.string().regex(/^[a-f0-9]{64}$/),requestId:base.requestId}).strict(),
  z.object({...base,kind:z.literal('item-run'),revision:z.number().int().positive()}).strict(),
  z.object({...base,kind:z.literal('run-confirm'),runId,revision:z.number().int().positive(),digest:z.string().regex(/^[a-f0-9]{64}$/)}).strict(),
  z.object({...base,kind:z.literal('room-message')}).strict(),z.object({...base,kind:z.literal('item-edit')}).strict(),
  z.object({...base,kind:z.literal('run-answer'),runId}).strict(),
  z.object({...base,kind:z.literal('child-answer'),runId,childId:z.number().int().positive(),questionId:z.string().regex(/^\d{1,20}$/)}).strict(),
  z.object({...base,kind:z.literal('run-control'),runId}).strict(),
]);
