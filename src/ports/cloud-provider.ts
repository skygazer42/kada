// One provider surface for the original Boat port and native E2B port; no separate runtime or store.
import { z } from 'zod';
import { BoatProvider,boatProviderSchema,boatId,boatMachineSchema,boatReady,type BoatAccount } from './boat-provider.js';
import { E2BProvider,e2bProviderSchema,e2bId,e2bMachineSchema,e2bReady } from './e2b-provider.js';

export const cloudProviderSchema=z.discriminatedUnion('provider',[boatProviderSchema,e2bProviderSchema]);
export type CloudProviderConfig=z.output<typeof cloudProviderSchema>;
export const cloudMachineId=z.union([boatId,e2bId]);
export const cloudMachineSchema=z.union([boatMachineSchema,e2bMachineSchema.extend({access:boatMachineSchema.shape.access})]);
export type CloudMachine=z.output<typeof cloudMachineSchema>;
export const cloudMachineReady=(state:string)=>boatReady(state)||e2bReady(state);
export const cloudMachineStopped=(state:string)=>['archived','archiving','paused'].includes(state);

export interface CloudProvider{
  readonly config:CloudProviderConfig;
  readonly credentialHash:string;
  credentialCurrent():boolean;
  account(signal?:AbortSignal):Promise<BoatAccount|null>;
  get(id:string,signal?:AbortSignal):Promise<CloudMachine|null>;
  list(signal?:AbortSignal):Promise<CloudMachine[]>;
  create(ttlSeconds:number,idempotencyKey:string,signal?:AbortSignal,expectedName?:string):Promise<CloudMachine>;
  rename(id:string,name:string,signal?:AbortSignal):Promise<void>;
  resume(id:string,signal?:AbortSignal):Promise<void>;
  stop(id:string,signal?:AbortSignal):Promise<void>;
  remove(id:string,signal?:AbortSignal):Promise<void>;
  request(path:string,init?:RequestInit,signal?:AbortSignal,maxBytes?:number):Promise<unknown>;
  transfer(link:string,init:RequestInit,signal:AbortSignal):Promise<Response>;
  prepareDesktop?(id:string,actionId:string,signal?:AbortSignal):Promise<{processId:number}>;
  viewer?(id:string,actionId:string,signal:AbortSignal):Promise<{socket:URL;password:string;origin:string}>;
}

export function createCloudProvider(config:CloudProviderConfig,send?:typeof fetch):CloudProvider{
  return config.provider==='boat'?new BoatProvider(config,send):new E2BProvider(config,send);
}
