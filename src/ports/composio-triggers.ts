// Adapted from OpenMausBot@3aec210054cdbafec0701100796335f0de1a5b8e (Apache-2.0).
// Original common.ts account/HTTP and triggers.ts type/upsert/inventory/manage functions:
// third_party/OpenMausBot/DIRECT-TRIGGER-SOURCES.json. Existing Kada records own the bindings.
import { z } from 'zod';
import type { AppEventComposioConfig } from '../config.js';
import { boundedText,BrokerError,type AppTriggerBroker,type BrokerConnections,type BrokerInventory,type BrokerTriggerType } from './app-trigger-broker.js';

const triggerId=z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),slug=z.string().regex(/^[A-Za-z0-9_]{1,128}$/);
const typeSchema=z.object({slug,name:z.string().nullish(),description:z.string().nullish(),instructions:z.string().nullish(),type:z.string().nullish(),toolkit:z.object({slug:z.string().nullish()}).nullish(),config:z.record(z.string(),z.unknown()).nullish(),payload:z.record(z.string(),z.unknown()).nullish(),requires_webhook_endpoint_setup:z.boolean().nullish()});
const accountSchema=z.object({id:z.string(),user_id:z.string().nullish(),alias:z.string().nullish(),status:z.string().optional(),toolkit:z.object({slug:z.string().optional()}).optional()});
const instanceSchema=z.object({id:triggerId,trigger_name:z.string().nullish(),connected_account_id:z.string().nullish(),user_id:z.string().nullish(),trigger_config:z.record(z.string(),z.unknown()).nullish(),disabled_at:z.union([z.string(),z.number()]).nullish()});
type Account=z.infer<typeof accountSchema>;
const pageSchema=z.object({items:z.array(z.unknown()).max(100),next_cursor:z.string().max(2048).nullish()});

function usableType(input:unknown):BrokerTriggerType|null{
  const type=typeSchema.parse(input),toolkit=type.toolkit?.slug?.toLowerCase();
  if(!toolkit||type.requires_webhook_endpoint_setup===true)return null;
  return {slug:type.slug.toUpperCase(),toolkit,name:type.name??type.slug,description:type.description??'',...(type.instructions?{instructions:type.instructions}:{}),...(type.type?{type:type.type}:{}),config:type.config??{},payload:type.payload??{}};
}

export class ComposioTriggers implements AppTriggerBroker{
  constructor(private config:AppEventComposioConfig,private credentials:()=>string,private signal:AbortSignal,private fetchImpl:typeof fetch=fetch){}
  private async call(path:string,init:RequestInit={},allowed:readonly number[]=[]):Promise<Response>{
    let response:Response;
    try{response=await this.fetchImpl('https://backend.composio.dev/api/v3.1'+path,{...init,redirect:'error',headers:{accept:'application/json','x-api-key':this.credentials(),...(init.body?{'content-type':'application/json'}:{})},signal:AbortSignal.any([this.signal,AbortSignal.timeout(30_000)])});}
    catch(error){if(error instanceof BrokerError)throw error;throw new BrokerError('The direct Composio request outcome could not be confirmed.',0);}
    if(!response.ok&&!allowed.includes(response.status)){const raw=response.headers.get('retry-after'),seconds=raw?Number(raw):NaN;await response.body?.cancel();throw new BrokerError('The direct Composio request failed (HTTP '+response.status+').',response.status,Number.isFinite(seconds)&&seconds>0?seconds:undefined);}
    return response;
  }
  private async json(path:string,init?:RequestInit){return JSON.parse(await boundedText(await this.call(path,init)));}
  private async pages(path:string,query:URLSearchParams,maximum:number):Promise<unknown[]>{
    const items:unknown[]=[],seen=new Set<string>();let cursor:string|undefined;
    for(let page=0;page<maximum;page++){const params=new URLSearchParams(query);if(cursor)params.set('cursor',cursor);const result=pageSchema.parse(await this.json(path+'?'+params));items.push(...result.items);const next=result.next_cursor||undefined;if(!next)return items;if(seen.has(next))throw new BrokerError('The direct Composio inventory repeated a page cursor.',502);seen.add(next);cursor=next;}
    throw new BrokerError('The direct Composio inventory exceeds its source pagination limit.',502);
  }
  private async accounts():Promise<Account[]>{
    const rows=await this.pages('/connected_accounts',new URLSearchParams({limit:'50',user_ids:this.config.userId,order_by:'updated_at',order_direction:'desc'}),20);
    return rows.map(row=>accountSchema.parse(row)).filter(row=>(!row.user_id||row.user_id===this.config.userId)&&this.config.accountIds.includes(row.id));
  }
  async connectedAccounts(apps:string[]):Promise<BrokerConnections>{
    const accounts=await this.accounts();return Object.fromEntries(apps.map(app=>{const own=accounts.filter(row=>row.toolkit?.slug?.toLowerCase()===app),active=own.some(row=>/^active$/i.test(row.status??''));return [app,{connected:active,pending:own.some(row=>/^(initiated|initializing)$/i.test(row.status??'')),status:active?'ACTIVE':own[0]?.status??'DISCONNECTED',accounts:own.map(row=>({id:row.id,...(row.alias?{alias:row.alias}:{}),status:row.status??'UNKNOWN'}))}];}));
  }
  async triggerTypes(apps:string[]){
    const entries:([string,{types?:BrokerTriggerType[];error?:string}])[]=[];
    for(const toolkit of apps){try{const rows=await this.pages('/triggers_types',new URLSearchParams({toolkit_slugs:toolkit,limit:'50',toolkit_versions:'latest'}),4);entries.push([toolkit,{types:rows.map(usableType).filter((row):row is BrokerTriggerType=>!!row&&row.toolkit===toolkit)}]);}catch(error){if(error instanceof BrokerError&&[401,403].includes(error.status))throw error;entries.push([toolkit,{error:'The selected app event catalog could not be read completely.'}]);}}
    return Object.fromEntries(entries);
  }
  async triggerType(value:string):Promise<BrokerTriggerType|null>{
    slug.parse(value);const response=await this.call('/triggers_types/'+encodeURIComponent(value)+'?toolkit_versions=latest',{},[400,404]);if(!response.ok){await response.body?.cancel();return null;}return usableType(JSON.parse(await boundedText(response)));
  }
  async create(input:{slug:string;connectedAccountId:string;config:Record<string,unknown>}):Promise<{triggerId:string}>{
    slug.parse(input.slug);const account=(await this.accounts()).find(row=>row.id===input.connectedAccountId&&/^active$/i.test(row.status??''));if(!account)throw new BrokerError('The selected direct Composio account is outside the configured active scope.',403);
    const type=await this.triggerType(input.slug);if(!type||type.toolkit!==account.toolkit?.slug?.toLowerCase())throw new BrokerError('The selected trigger does not belong to the original connected app.',400);
    const body=JSON.stringify({connected_account_id:input.connectedAccountId,user_id:this.config.userId,trigger_config:input.config,toolkit_versions:'latest'});if(Buffer.byteLength(body)>16*1024)throw new BrokerError('The direct source trigger settings exceed 16 KiB.',400);
    const result=z.object({trigger_id:triggerId}).parse(await this.json('/trigger_instances/'+encodeURIComponent(type.slug)+'/upsert',{method:'POST',body}));return {triggerId:result.trigger_id};
  }
  private async instances(){
    const rows=await this.pages('/trigger_instances/active',new URLSearchParams({user_ids:this.config.userId,show_disabled:'true',limit:'50'}),10);
    return rows.map(row=>instanceSchema.parse(row)).filter(row=>(!row.user_id||row.user_id===this.config.userId));
  }
  private async own(id:string,active=false){
    triggerId.parse(id);const row=(await this.instances()).find(row=>row.id===id),accounts=await this.accounts();
    if(!row)throw new BrokerError('The original direct Composio trigger is missing.',404);
    if(!accounts.some(account=>account.id===row.connected_account_id&&(!active||/^active$/i.test(account.status??''))))throw new BrokerError('The direct trigger is outside the current configured account scope.',403);
  }
  async setEnabled(id:string,enabled:boolean){await this.own(id,enabled);await(await this.call('/trigger_instances/manage/'+encodeURIComponent(id),{method:'PATCH',body:JSON.stringify({status:enabled?'enable':'disable'})},[409])).body?.cancel();}
  async remove(id:string){await this.own(id);await(await this.call('/trigger_instances/manage/'+encodeURIComponent(id),{method:'DELETE'},[404])).body?.cancel();}
  async inventory():Promise<BrokerInventory>{
    const [accounts,instances]=await Promise.all([this.accounts(),this.instances()]);const triggers:BrokerInventory['triggers']=[];
    for(const row of instances){if(!row.connected_account_id)throw new BrokerError('The direct trigger inventory omitted an original connected account identity.',502);const account=accounts.find(account=>account.id===row.connected_account_id);if(!account)continue;const toolkit=account.toolkit?.slug?.toLowerCase();if(!row.trigger_name||!toolkit||!row.trigger_config)throw new BrokerError('The direct trigger inventory omitted original event or config metadata.',502);const state=row.disabled_at?'disabled':'enabled';triggers.push({triggerId:row.id,slug:row.trigger_name.toUpperCase(),toolkit,connectedAccountId:row.connected_account_id,enabled:state==='enabled',remote:{state,config:row.trigger_config},dropped:{}});}
    return {triggers,unbound:null,limits:{plan:'direct',eventsPerDay:null},usage:{eventsToday:null}};
  }
  async poll():Promise<{events:never[];cursor:number}>{throw new BrokerError('Direct Composio events arrive through the original signed callback, not a broker poll queue.',405);}
  async testEvent():Promise<void>{throw new BrokerError('This source does not expose a synthetic event sender.',405);}
}
