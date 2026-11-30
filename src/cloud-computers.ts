// Original Boat create identity/recovery and deletion fences adapted to Kada business receipts; no VM/Agent scheduler.
import { createHash,randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { z } from 'zod';
import { BoatProvider,BoatError,boatId,boatMachineSchema,boatReady,type BoatProviderConfig,type BoatMachine } from './ports/boat-provider.js';
import { runBoatDesktopTool } from './ports/boat-desktop-commands.js';
import { createBoatDesktop } from './boat-desktop.js';
import type { ComputerBridge } from './computer.js';
import { Workspace } from './workspace.js';
import { atomicJson,readJson,SerialQueue } from './util.js';

const digest=z.string().regex(/^[a-f0-9]{64}$/),requestId=z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),providerId=z.string().regex(/^[a-z][a-z0-9_-]{0,31}$/);
const actionSchema=z.object({provider:providerId,action:z.enum(['create','start','stop','delete']),ttlSeconds:z.number().int().min(300).max(28800).optional()}).strict();
const resourceSchema=z.object({key:digest,workspace:z.string(),provider:providerId,bindingHash:digest,credentialHash:digest,revision:z.number().int().positive(),machine:boatMachineSchema,expectedName:z.string(),createdAt:z.number().int(),desktopEnabled:z.boolean().optional()}).strict();
const operationSchema=z.object({id:digest,requestId,workspace:z.string(),input:actionSchema,fingerprint:digest,bindingHash:digest,credentialHash:digest,idempotencyKey:z.string().uuid(),
  expectedName:z.string(),expectedId:boatId.optional(),boxId:boatId.optional(),originalName:z.string().nullable().optional(),phase:z.enum(['prepared','created','named','sent']),
  status:z.enum(['pending','unknown','complete','refused']),createdAt:z.number().int(),error:z.string().optional(),result:resourceSchema.nullable().optional()}).strict();
const storeSchema=z.object({version:z.literal(1),installationId:z.string().uuid(),revision:z.number().int().positive(),resources:z.array(resourceSchema).max(128),operations:z.array(operationSchema).max(256)}).strict();
type Store=z.output<typeof storeSchema>;
type Operation=z.output<typeof operationSchema>;
type Resource=z.output<typeof resourceSchema>;
const hash=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export class CloudComputerError extends Error{constructor(readonly status:number,message:string){super(message);}}

export class CloudComputers{
  private readonly file:string;private readonly changes=new SerialQueue();private readonly abort=new AbortController();
  private readonly desktops=new Map<string,Awaited<ReturnType<typeof createBoatDesktop>>>();
  constructor(dataDir:string,private readonly providers:readonly BoatProviderConfig[],private readonly options:{fetch?:typeof fetch;busy?:(provider:string,workspace:string)=>boolean;desktopChanged?:(profile:string,bridge:ComputerBridge|undefined)=>void}={}){this.file=join(dataDir,'cloud-computers.json');}
  private async load():Promise<Store>{const raw=await readJson<unknown>(this.file).catch(error=>{if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;});if(raw===undefined){const value:Store={version:1,installationId:randomUUID(),revision:1,resources:[],operations:[]};await atomicJson(this.file,value);return value;}const parsed=storeSchema.safeParse(raw);if(!parsed.success)throw new CloudComputerError(409,'The original cloud computer records are invalid; preserve and restore them.');return parsed.data;}
  private config(id:string){const provider=this.providers.find(row=>row.id===id);if(!provider)throw new CloudComputerError(404,'Choose an explicitly configured cloud provider.');return provider;}
  private client(id:string){return new BoatProvider(this.config(id),this.options.fetch);}
  private binding(id:string){return hash(this.config(id));}
  private key(provider:string,workspace:string){return hash([provider,workspace]);}
  private desktopProfile(row:Resource){return 'cloud-'+row.key.slice(0,24);}
  private desktopKey(row:Resource){return hash(['boat-desktop-v1',row.key,row.machine.id,row.expectedName,row.bindingHash,row.credentialHash]);}
  private publicResource(row:Resource){return {provider:row.provider,workspace:row.workspace,revision:row.revision,machine:row.machine,createdAt:row.createdAt,desktop:{enabled:row.desktopEnabled===true,profile:this.desktopProfile(row)}};}
  private publicOperation(row:Operation){return {id:row.id,requestId:row.requestId,provider:row.input.provider,action:row.input.action,status:row.status,phase:row.phase,createdAt:row.createdAt,expectedId:row.expectedId??row.boxId??null,
    expectedName:row.expectedName,error:row.error??null,result:row.result?this.publicResource(row.result):null};}
  private pending(state:Store,provider:string,workspace:string){return state.operations.find(row=>row.workspace===workspace&&row.input.provider===provider&&(row.status==='pending'||row.status==='unknown'));}
  async state(workspace:string){const root=(await Workspace.open(workspace,{create:false})).root;return this.changes.run(async()=>{const state=await this.load();return {workspace:root,revision:state.revision,
    providers:this.providers.map(row=>({id:row.id,name:row.name,provider:row.provider,api:row.api,tokenEnv:row.tokenEnv,credentialAvailable:!!process.env[row.tokenEnv]})),
    resources:state.resources.filter(row=>row.workspace===root).map(row=>this.publicResource(row)),desktopConnections:state.resources.filter(row=>row.workspace===root).map(row=>({profile:this.desktopProfile(row),status:this.desktops.get(row.key)?.bridge.status()??null})),operations:state.operations.filter(row=>row.workspace===root).map(row=>this.publicOperation(row))};});}
  private async attachDesktop(row:Resource){
    const previous=this.desktops.get(row.key);if(previous?.bridge.status().connected)return;
    const key=this.desktopKey(row),handle=await createBoatDesktop({key,session:this.desktopProfile(row),workspace:row.workspace,provider:row.provider,machineId:row.machine.id},(name,input,actionId,signal)=>this.withDesktop(row.key,key,name,input,actionId,signal),previous?.bridge);
    try{this.options.desktopChanged?.(this.desktopProfile(row),handle.bridge);}catch(error){await handle.close();throw error;}this.desktops.set(row.key,handle);
  }
  private async detachDesktop(row:Resource){const handle=this.desktops.get(row.key);this.options.desktopChanged?.(this.desktopProfile(row),undefined);await handle?.close();}
  /** Restore only the locally opted-in MCP wiring; no provider probe, wake or desktop command at startup. */
  async restoreDesktops(){if(!this.providers.length)return [];return this.changes.run(async()=>{const state=await this.load(),unavailable:{profile:string;problem:string}[]=[];for(const row of state.resources.filter(row=>row.desktopEnabled)){
    try{const client=this.client(row.provider);if(row.bindingHash!==this.binding(row.provider)||row.credentialHash!==client.credentialHash)throw new CloudComputerError(409,'The original cloud computer account or configuration changed.');await this.attachDesktop(row);}
    catch(error){if(!(error instanceof BoatError||error instanceof CloudComputerError))throw error;unavailable.push({profile:this.desktopProfile(row),problem:error.message});}
  }return unavailable;});}
  async desktop(workspace:string,provider:string,raw:unknown){const input=z.object({enabled:z.boolean(),revision:z.number().int().positive(),machineId:boatId}).strict().safeParse(raw);if(!input.success)throw new CloudComputerError(400,'Provide the exact original cloud computer, resource revision and desktop choice.');const root=(await Workspace.open(workspace,{create:false})).root;
    return this.changes.run(async()=>{const state=await this.load(),row=state.resources.find(row=>row.key===this.key(provider,root));if(!row||row.machine.id!==input.data.machineId)throw new CloudComputerError(409,'The original cloud computer binding changed.');
      if(input.data.enabled){const client=this.client(provider);if(row.bindingHash!==this.binding(provider)||row.credentialHash!==client.credentialHash)throw new CloudComputerError(409,'The original cloud provider account changed.');
        if(this.pending(state,provider,root))throw new CloudComputerError(409,'Resolve the original lifecycle operation before connecting the desktop.');
        const machine=await client.get(row.machine.id,this.abort.signal);if(!machine||machine.name!==row.expectedName||!boatReady(machine.state))throw new CloudComputerError(409,'The original named cloud computer is not ready. It was not replaced or automatically started.');row.machine=machine;
      }
      if((row.desktopEnabled===true)!==input.data.enabled){if(row.revision!==input.data.revision)throw new CloudComputerError(409,'The original cloud resource changed. Read it again.');row.desktopEnabled=input.data.enabled;row.revision++;state.revision++;await atomicJson(this.file,state);}
      if(input.data.enabled)await this.attachDesktop(row);else await this.detachDesktop(row);return this.publicResource(row);
    });
  }
  private async withDesktop(resourceKey:string,driverKey:string,name:string,input:unknown,actionId:string,signal:AbortSignal){return this.changes.run(async()=>{
    const activeSignal=AbortSignal.any([signal,this.abort.signal,AbortSignal.timeout(50000)]);activeSignal.throwIfAborted();const state=await this.load(),row=state.resources.find(row=>row.key===resourceKey);
    if(!row?.desktopEnabled||this.desktopKey(row)!==driverKey||this.pending(state,row.provider,row.workspace))throw new CloudComputerError(409,'The original cloud desktop is disabled, changed or awaiting its lifecycle result.');
    if((await Workspace.open(row.workspace,{create:false})).root!==row.workspace)throw new CloudComputerError(409,'The original cloud desktop project directory changed.');
    const client=this.client(row.provider);if(row.bindingHash!==this.binding(row.provider)||row.credentialHash!==client.credentialHash)throw new CloudComputerError(409,'The original cloud computer account changed.');
    const machine=await client.get(row.machine.id,activeSignal);if(!machine||machine.name!==row.expectedName||!boatReady(machine.state))throw new CloudComputerError(409,'The original named cloud computer is not ready. No automatic wake or replacement was performed.');
    const result=await runBoatDesktopTool(client,row.machine.id,name,input,actionId,activeSignal);activeSignal.throwIfAborted();
    const after=await client.get(row.machine.id,activeSignal);if(!after||after.name!==row.expectedName||!boatReady(after.state))throw new CloudComputerError(409,'The original cloud computer identity or state changed during this call; its effect may be unknown.');return result;
  });}
  async controlTarget(workspace:string,provider:string,machineId:unknown){if(!boatId.safeParse(machineId).success)throw new CloudComputerError(400,'Choose the exact original cloud computer ID.');const root=(await Workspace.open(workspace,{create:false})).root;return this.changes.run(async()=>{const state=await this.load(),row=state.resources.find(row=>row.key===this.key(provider,root));if(!row?.desktopEnabled||row.machine.id!==machineId||!this.desktops.get(row.key)?.bridge.status().connected)throw new CloudComputerError(409,'The original cloud desktop is no longer connected.');return {profile:this.desktopProfile(row),driver:this.desktopKey(row)};});}
  private async proposal(state:Store,workspace:string,input:z.output<typeof actionSchema>){
    const client=this.client(input.provider),bindingHash=this.binding(input.provider),current=state.resources.find(row=>row.key===this.key(input.provider,workspace));
    if(input.action!=='create'&&input.ttlSeconds!==undefined)throw new CloudComputerError(400,'A runtime limit belongs only to a new cloud computer.');
    if(this.pending(state,input.provider,workspace))throw new CloudComputerError(409,'Resolve the original pending cloud operation before starting another.');
    if(input.action==='create'&&current)throw new CloudComputerError(409,'This original project/provider already has a bound cloud computer.');
    if(input.action==='create'&&state.resources.length>=128)throw new CloudComputerError(409,'The cloud computer binding history is full; existing resources were retained.');
    if(input.action!=='create'&&!current)throw new CloudComputerError(404,'There is no original bound cloud computer for this operation.');
    if(current&&(current.bindingHash!==bindingHash||current.credentialHash!==client.credentialHash))throw new CloudComputerError(409,'The original cloud provider or account credential changed. Rebinding is required before using this computer.');
    return {input:{...input,...(input.action==='create'?{ttlSeconds:input.ttlSeconds??28800}:{})},bindingHash,credentialHash:client.credentialHash,current:current??null};
  }
  async preview(workspace:string,raw:unknown){const parsed=actionSchema.safeParse(raw);if(!parsed.success)throw new CloudComputerError(400,'Choose one exact cloud provider, lifecycle action and optional create runtime limit.');const root=(await Workspace.open(workspace,{create:false})).root;
    return this.changes.run(async()=>{const state=await this.load(),plan=await this.proposal(state,root,parsed.data);return {workspace:root,revision:state.revision,previewDigest:hash(plan),input:plan.input,target:plan.current?this.publicResource(plan.current):null,
      effects:parsed.data.action==='delete'?'Disconnect the idle assistant desktop and delete the original cloud computer and its provider-side files.':parsed.data.action==='create'?'Create one billable cloud computer with no forwarded environment secrets.':parsed.data.action==='stop'?'Disconnect the idle assistant desktop and archive the original computer; provider disk data is retained.':'Resume the same original cloud computer; provider billing may resume.'};});
  }
  async apply(workspace:string,raw:unknown){const parsed=actionSchema.extend({requestId,revision:z.number().int().positive(),previewDigest:digest}).strict().safeParse(raw);if(!parsed.success)throw new CloudComputerError(400,'Provide the original reviewed cloud action, state revision and stable request.');const root=(await Workspace.open(workspace,{create:false})).root;
    return this.changes.run(async()=>{const state=await this.load(),{requestId,revision,previewDigest,...input}=parsed.data,id=hash([root,input.provider,requestId]),fingerprint=hash(parsed.data);let operation=state.operations.find(row=>row.id===id);
      if(operation){if(operation.fingerprint!==fingerprint)throw new CloudComputerError(409,'This cloud request already has different content.');return this.perform(state,operation);}
      if(state.revision!==revision)throw new CloudComputerError(409,'The original cloud computer state changed. Preview it again.');
      if(state.operations.length>=256)throw new CloudComputerError(409,'The cloud action history is full; original receipts were retained.');
      const plan=await this.proposal(state,root,input);if(hash(plan)!==previewDigest)throw new CloudComputerError(409,'The reviewed cloud binding or account changed. Preview it again.');
      operation={id,requestId,workspace:root,input:plan.input,fingerprint,bindingHash:plan.bindingHash,credentialHash:plan.credentialHash,idempotencyKey:randomUUID(),expectedName:plan.current?.expectedName??'kada-'+hash(state.installationId).slice(0,12)+'-'+hash([root,input.provider]).slice(0,12)+'-'+id.slice(0,8),...(plan.current?{expectedId:plan.current.machine.id}:{}),phase:'prepared',status:'pending',createdAt:Date.now()};
      state.operations.push(operation);state.revision++;await atomicJson(this.file,state);return this.perform(state,operation);
    });
  }
  async resume(workspace:string,id:string){const root=(await Workspace.open(workspace,{create:false})).root;return this.changes.run(async()=>{const state=await this.load(),operation=state.operations.find(row=>row.id===id&&row.workspace===root);if(!operation)throw new CloudComputerError(404,'Original cloud operation not found.');return this.perform(state,operation);});}
  private async perform(state:Store,operation:Operation){
    if(operation.status==='complete'||operation.status==='refused')return this.publicOperation(operation);
    const {provider,action}=operation.input,key=this.key(provider,operation.workspace),client=this.client(provider),current=state.resources.find(row=>row.key===key),signal=this.abort.signal;
    if(operation.bindingHash!==this.binding(provider)||operation.credentialHash!==client.credentialHash)throw new CloudComputerError(409,'The original cloud operation cannot change provider credentials or target.');
    try{
      const desktop=current?this.desktops.get(current.key)?.bridge.status():undefined;
      signal.throwIfAborted();if(this.options.busy?.(provider,operation.workspace)||desktop?.connected&&(desktop.busy||desktop.owner||desktop.takingOver||desktop.mode==='user'))throw new CloudComputerError(409,'The original cloud computer is still in use or held by the user. Release or disconnect its desktop before changing its lifecycle.');
      let machine:BoatMachine|null;
      if(action==='create'){
        if(!operation.boxId){if(Date.now()-operation.createdAt>=24*60*60_000)throw new CloudComputerError(409,'The original creation key is past its recovery window. Inspect the provider account before any new create.');
          machine=await client.create(operation.input.ttlSeconds!,operation.idempotencyKey,signal);operation.boxId=machine.id;operation.originalName=machine.name??null;operation.phase='created';await atomicJson(this.file,state);
        }else machine=await client.get(operation.boxId,signal);
        if(!machine)throw new CloudComputerError(409,'The computer from this original creation disappeared; this request will not create a replacement.');
        if(machine.name!==operation.expectedName){if((machine.name??null)!==operation.originalName)throw new CloudComputerError(409,'The created cloud computer was renamed elsewhere; its current state was preserved.');await client.rename(machine.id,operation.expectedName,signal);machine=await client.get(machine.id,signal);}
        if(!machine||machine.name!==operation.expectedName)throw new CloudComputerError(409,'The original cloud computer name has not been confirmed.');operation.phase='named';
      }else{
        if(!current||current.machine.id!==operation.expectedId)throw new CloudComputerError(409,'The original bound cloud computer identity changed.');
        machine=await client.get(operation.expectedId!,signal);
        if(!machine){if(action!=='delete')throw new CloudComputerError(409,'The original cloud computer is no longer present.');}
        else{
          if(machine.name!==operation.expectedName)throw new CloudComputerError(409,'The original cloud computer ownership name changed.');
          if(operation.phase==='prepared'){
            if(action!=='start'&&current.desktopEnabled){current.desktopEnabled=false;current.revision++;state.revision++;await atomicJson(this.file,state);await this.detachDesktop(current);}
            // Record the attempt before an asynchronous provider action; uncertain lifecycle calls are reconciled, never resent blindly.
            operation.phase='sent';await atomicJson(this.file,state);
            if(action==='start')await client.resume(machine.id,signal);else if(action==='stop')await client.stop(machine.id,signal);else await client.remove(machine.id,signal);
            machine=await client.get(machine.id,signal);
          }
        }
        if(action==='delete'&&machine)throw new CloudComputerError(409,'The provider has not yet proved the original cloud computer deleted. Continue this same operation to read its state.');
        if(action==='start'&&machine&&!['idle','ready','running'].includes(machine.state)||action==='stop'&&machine&&!['archived','archiving'].includes(machine.state))throw new CloudComputerError(409,'The original cloud power action is not yet confirmed. Continue the same operation to read its state.');
      }
      const result:Resource|null=machine?{key,workspace:operation.workspace,provider,bindingHash:operation.bindingHash,credentialHash:operation.credentialHash,revision:(current?.revision??0)+1,machine,expectedName:operation.expectedName,createdAt:current?.createdAt??operation.createdAt,...(current?.desktopEnabled===undefined?{}:{desktopEnabled:current.desktopEnabled})}:null;
      state.resources=state.resources.filter(row=>row.key!==key);if(result)state.resources.push(result);operation.result=result;operation.status='complete';delete operation.error;state.revision++;await atomicJson(this.file,state);return this.publicOperation(operation);
    }catch(error){operation.status=error instanceof BoatError&&!error.uncertain&&error.status<500?'refused':'unknown';operation.error=error instanceof BoatError||error instanceof CloudComputerError?error.message:'The original cloud action did not finish; inspect and continue the same request.';state.revision++;await atomicJson(this.file,state);return this.publicOperation(operation);}
  }
  async refresh(workspace:string,provider:string){const root=(await Workspace.open(workspace,{create:false})).root;return this.changes.run(async()=>{const state=await this.load(),row=state.resources.find(row=>row.key===this.key(provider,root));if(!row)throw new CloudComputerError(404,'No bound cloud computer in this original project.');const client=this.client(provider);if(row.bindingHash!==this.binding(provider)||row.credentialHash!==client.credentialHash)throw new CloudComputerError(409,'The original cloud account changed.');const machine=await client.get(row.machine.id,this.abort.signal);if(!machine||machine.name!==row.expectedName)throw new CloudComputerError(409,'The original cloud computer disappeared or changed ownership.');row.machine=machine;row.revision++;state.revision++;await atomicJson(this.file,state);return this.publicResource(row);});}
  async close(){this.abort.abort();await this.changes.run(async()=>{for(const handle of this.desktops.values())await handle.close();this.desktops.clear();});}
}
