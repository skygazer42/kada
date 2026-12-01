import { createHash } from 'node:crypto';
import { z } from 'zod';
import { mediaProviderSchema,RakazoMediaProvider,MediaGenerationError,type MediaProviderConfig } from './ports/rakazo-media-provider.js';
import { falMediaProviderSchema,RakazoFalMediaProvider,type FalMediaJob } from './ports/rakazo-fal-media-provider.js';

// Rakazo actual image provider adapted to the existing Pi workflow approval/budget boundary.
// Source/license: third_party/Rakazo/MEDIA-SOURCES.json. No independent execution or accounting store.
export const workflowImagesSchema=mediaProviderSchema.extend({estimatedCostUsd:z.number().finite().positive().max(1000)}).strict();
export type WorkflowImagesConfig=z.output<typeof workflowImagesSchema>;
export type WorkflowImageQuote={fingerprint:string;provider:'openai-compatible-images'|'fal';model:string;baseUrl:string;estimatedCostUsd:number;kind?:'image'|'video'};
export const workflowFalSchema=falMediaProviderSchema.safeExtend({estimatedImageCostUsd:z.number().finite().positive().max(1000).optional(),estimatedVideoCostUsd:z.number().finite().positive().max(1000).optional()}).refine(value=>(!value.imageModel||value.estimatedImageCostUsd!==undefined)&&(!value.videoModel||value.estimatedVideoCostUsd!==undefined),'Every enabled Fal model needs its explicit per-request estimate.');
export type WorkflowFalConfig=z.output<typeof workflowFalSchema>;
export function workflowImageQuote(raw:WorkflowImagesConfig):WorkflowImageQuote{
  const config=workflowImagesSchema.parse(raw),token=process.env[config.tokenEnv];
  if(!token||!/^[\x21-\x7e]{1,8192}$/.test(token))throw new Error('The configured workflow image credential is unavailable.');
  return {fingerprint:createHash('sha256').update(JSON.stringify([config,token])).digest('hex'),provider:'openai-compatible-images',model:config.imageModel,baseUrl:config.baseUrl,estimatedCostUsd:config.estimatedCostUsd};
}
export async function generateWorkflowImage(raw:WorkflowImagesConfig,quote:WorkflowImageQuote,prompt:string,signal:AbortSignal){
  let current:WorkflowImageQuote;try{current=workflowImageQuote(raw);}catch{throw new MediaGenerationError('authentication');}
  if(current.fingerprint!==quote.fingerprint)throw new MediaGenerationError('authentication');
  const {estimatedCostUsd:_estimate,...provider}=workflowImagesSchema.parse(raw);
  return new RakazoMediaProvider(provider as MediaProviderConfig).generateImage(prompt,signal);
}
export function workflowFalQuote(raw:WorkflowFalConfig,kind:'image'|'video'):WorkflowImageQuote{
  const config=workflowFalSchema.parse(raw),model=kind==='image'?config.imageModel:config.videoModel,estimatedCostUsd=kind==='image'?config.estimatedImageCostUsd:config.estimatedVideoCostUsd,token=process.env[config.tokenEnv];
  if(!model||estimatedCostUsd===undefined)throw new MediaGenerationError('unsupported');
  if(!token||!/^[\x21-\x7e]{1,8192}$/.test(token))throw new MediaGenerationError('authentication');
  return {kind,fingerprint:createHash('sha256').update(JSON.stringify([config,token,kind])).digest('hex'),provider:'fal',model,baseUrl:config.baseUrl,estimatedCostUsd};
}
function falProvider(raw:WorkflowFalConfig,quote:WorkflowImageQuote){
  if(quote.provider!=='fal'||!quote.kind||workflowFalQuote(raw,quote.kind).fingerprint!==quote.fingerprint)throw new MediaGenerationError('authentication');
  const {estimatedImageCostUsd:_image,estimatedVideoCostUsd:_video,...config}=workflowFalSchema.parse(raw);return new RakazoFalMediaProvider(config);
}
export function submitWorkflowFal(raw:WorkflowFalConfig,quote:WorkflowImageQuote,prompt:string,signal:AbortSignal){return falProvider(raw,quote).submit(quote.kind!,prompt,signal);}
export function pollWorkflowFal(raw:WorkflowFalConfig,quote:WorkflowImageQuote,job:FalMediaJob,signal:AbortSignal){return falProvider(raw,quote).poll(job,signal);}
