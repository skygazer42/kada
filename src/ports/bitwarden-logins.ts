// Read-only port of OpenMausBot@3aec210054cdbafec0701100796335f0de1a5b8e (Apache-2.0):
// server/host/bitwarden-vault.ts load/fresh/item/bitwardenProblem and bitwarden-cli.ts bitwardenRunner.
// Originals: third_party/OpenMausBot/login-source/. No CLI binary, installer, login, unlock, sync or logout is included.
import { execFile } from 'node:child_process';
import { isAbsolute,win32 } from 'node:path';
import { z } from 'zod';
import { LOGIN_FIELD_MAX,loginPageCheck } from './saved-login-origin.js';

const STALE_MS=10*60_000,MAX_ITEMS=1000,CALL_TIMEOUT_MS=60_000,OUTPUT_MAX=32*1024*1024;
const identifier=z.string().min(1).max(200).regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/);
function serverUrl(raw:unknown){
  if(typeof raw!=='string'||raw.length>2048||raw.includes('\\')||/[\x00-\x20\x7f]/.test(raw))return null;
  const url=URL.parse(raw);if(!url||url.protocol!=='https:'||url.username||url.password||url.search||url.hash)return null;
  return url.origin+url.pathname.replace(/\/+$/u,'');
}
export const bitwardenLoginReferenceSchema=z.object({provider:z.literal('bitwarden'),itemId:identifier,accountId:identifier,
  server:z.string().max(2048).refine(value=>serverUrl(value)===value)}).strict();
export type BitwardenLoginReference=z.output<typeof bitwardenLoginReferenceSchema>;
const connectSchema=z.object({executable:z.string().min(1).max(4096).refine(value=>isAbsolute(value)&&!/[\x00-\x1f\x7f]/.test(value)&&
  (process.platform!=='win32'||/^(?:[A-Za-z]:[\\/]|\\\\[^\\/]+[\\/][^\\/]+[\\/])/.test(value)&&win32.extname(value).toLowerCase()==='.exe')),
  sessionKey:z.string().min(1).max(8192).regex(/^[\x21-\x7e]+$/)}).strict();
const field=z.string().max(LOGIN_FIELD_MAX).refine(value=>!/[\0\r\n]/.test(value)&&Buffer.from(value,'utf8').toString('utf8')===value);
const itemSchema=z.object({id:identifier,type:z.number().int(),name:z.string().max(4096).nullish(),login:z.object({
  username:field.nullish(),password:field.nullish(),uris:z.array(z.object({uri:z.string().max(2048).nullish()})).nullish(),
}).nullish()});
type ListedLogin={reference:BitwardenLoginReference;title:string;origins:string[]};
type Connection={executable:string;sessionKey:string;accountId?:string;server?:string;items:ListedLogin[];refreshedAt:number|null};
type BwResult={code:number;stdout:string;stderr:string;timedOut:boolean};
type Failure='cant-connect'|'unavailable'|'refused'|'unreadable'|'rate-limited';
class BitwardenLoginError extends Error{
  constructor(message:string,readonly failure:Failure){super(message);this.name='BitwardenLoginError';}
}
const unreadable=()=>new BitwardenLoginError('Bitwarden could not be read. Reconnect the explicitly unlocked session.','unreadable');
function problem(result:BwResult){
  const text=result.stderr+'\n'+result.stdout;
  if(result.timedOut)return new BitwardenLoginError('Bitwarden did not answer in time.','cant-connect');
  if(result.code===127)return new BitwardenLoginError('The explicitly configured Bitwarden executable is unavailable.','unavailable');
  if(/vault is locked|not logged in|unauthenticated/iu.test(text))return new BitwardenLoginError('The Bitwarden session is locked or signed out. Reconnect an explicitly unlocked session.','refused');
  if(/^\s*not found\.?\s*$/imu.test(text))return new BitwardenLoginError('The original login is no longer in Bitwarden.','unreadable');
  if(/too many requests|rate limit|\b429\b/iu.test(text))return new BitwardenLoginError('Bitwarden is limiting requests right now.','rate-limited');
  if(/ECONNREFUSED|ENOTFOUND|EAI_AGAIN|getaddrinfo|fetch failed|ETIMEDOUT|ECONNRESET|socket hang up|network|certificate|UNABLE_TO_VERIFY/iu.test(text))return new BitwardenLoginError('The configured Bitwarden server could not be reached.','cant-connect');
  return unreadable();
}

/** Donor execFile/environment boundary, using only the already installed CLI's existing per-user profile. */
function run(connection:Connection,args:readonly string[]):Promise<BwResult>{
  const env:NodeJS.ProcessEnv={BW_SESSION:connection.sessionKey,BW_NOINTERACTION:'true',NODE_OPTIONS:''};
  for(const name of ['PATH','SystemRoot','HOME','USERPROFILE','APPDATA','LOCALAPPDATA','BITWARDENCLI_APPDATA_DIR'])if(process.env[name]!==undefined)env[name]=process.env[name];
  return new Promise(resolve=>{
    execFile(connection.executable,[...args],{shell:false,env,timeout:CALL_TIMEOUT_MS,maxBuffer:OUTPUT_MAX,windowsHide:true,encoding:'utf8'},(error,stdout,stderr)=>{
      const failed=error as (NodeJS.ErrnoException&{killed?:boolean;code?:number|string})|null;
      if(failed?.code==='ENOENT'){resolve({code:127,stdout:'',stderr:'ENOENT',timedOut:false});return;}
      resolve({code:failed?(typeof failed.code==='number'?failed.code:1):0,stdout:String(stdout),stderr:String(stderr),timedOut:Boolean(failed?.killed)});
    });
  });
}
function originOf(value:unknown){
  if(typeof value!=='string'||value.length>2048||value.includes('\\')||/[\x00-\x20\x7f]/.test(value)||!loginPageCheck(value).ok)return null;
  const url=URL.parse(value);return url&&!url.username&&!url.password?url.origin:null;
}
function originsOf(uris:readonly {uri?:string|null}[]|null|undefined){return [...new Set((uris??[]).flatMap(value=>originOf(value.uri)??[]))];}
function parsedJson(text:string):unknown{try{return JSON.parse(text);}catch{throw unreadable();}}

/** Session and metadata live only in memory; a login value is read solely for the exact current origin. */
export class BitwardenLoginProvider{
  private connection:Connection|null=null;
  private current(connection?:Connection){
    if(!this.connection||connection&&this.connection!==connection)throw new BitwardenLoginError('The original Bitwarden connection is no longer active.','refused');
    return this.connection;
  }
  private async call(connection:Connection,args:readonly string[]){
    this.current(connection);let result:BwResult;
    try{result=await run(connection,args);}catch{throw new BitwardenLoginError('The configured Bitwarden executable could not be read.','unavailable');}
    this.current(connection);if(result.code!==0||result.timedOut)throw problem(result);return result.stdout;
  }
  private async account(connection:Connection){
    const status=z.object({status:z.string(),userId:identifier,serverUrl:z.string().max(2048)}).safeParse(parsedJson(await this.call(connection,['status'])));
    if(!status.success||status.data.status!=='unlocked'){
      if(this.connection===connection)this.disconnect();
      throw new BitwardenLoginError('Bitwarden must report an unlocked session and its actual account and server.','refused');
    }
    const server=serverUrl(status.data.serverUrl);
    if(!server||connection.accountId&&connection.accountId!==status.data.userId||connection.server&&connection.server!==server){
      if(this.connection===connection)this.disconnect();
      throw new BitwardenLoginError('The original Bitwarden account or server changed. Reconnect explicitly.','refused');
    }
    return {accountId:status.data.userId,server};
  }
  private async refresh(connection:Connection){
    const listed=parsedJson(await this.call(connection,['list','items']));if(!Array.isArray(listed))throw unreadable();
    const items:ListedLogin[]=[],ids=new Set<string>();let count=0;
    for(const raw of listed){
      const parsed=itemSchema.safeParse(raw);if(!parsed.success||parsed.data.type!==1)continue;
      if(count++>=MAX_ITEMS)break;const item=parsed.data;if(!item.login?.password)continue;
      const origins=originsOf(item.login.uris);if(!origins.length)continue;if(ids.has(item.id))throw unreadable();ids.add(item.id);
      items.push({reference:{provider:'bitwarden',itemId:item.id,accountId:connection.accountId!,server:connection.server!},title:item.name?.trim()||'Untitled',origins});
    }
    await this.account(connection);this.current(connection);connection.items=items.sort((a,b)=>a.title.localeCompare(b.title));connection.refreshedAt=Date.now();
  }
  async connect(input:unknown){
    const parsed=connectSchema.safeParse(input);if(!parsed.success)throw new BitwardenLoginError('Provide only an absolute installed Bitwarden executable path and its explicit session key. Windows requires the native .exe.','refused');
    this.disconnect();const connection:Connection={...parsed.data,items:[],refreshedAt:null};this.connection=connection;
    try{Object.assign(connection,await this.account(connection));await this.refresh(connection);this.current(connection);return this.state();}
    catch(error){if(this.connection===connection)this.disconnect();throw error instanceof BitwardenLoginError?error:unreadable();}
  }
  disconnect(){this.connection=null;}
  state():{connected:boolean;accountId?:string;server?:string;items?:number}{
    const connection=this.connection;return connection?.accountId&&connection.server?{connected:true,accountId:connection.accountId,server:connection.server,items:connection.items.length}:{connected:false};
  }
  async list():Promise<ListedLogin[]>{
    const connection=this.current();await this.account(connection);
    if(connection.refreshedAt===null||Date.now()-connection.refreshedAt>STALE_MS)await this.refresh(connection);
    this.current(connection);return connection.items.map(item=>({reference:{...item.reference},title:item.title,origins:[...item.origins]}));
  }
  async read(reference:BitwardenLoginReference,origin:string):Promise<{username:string;password:string}>{
    const selected=bitwardenLoginReferenceSchema.safeParse(reference);if(!selected.success||originOf(origin)!==origin)throw new BitwardenLoginError('Choose the exact original Bitwarden login reference and HTTPS or loopback origin.','refused');
    const connection=this.current();await this.account(connection);
    if(selected.data.accountId!==connection.accountId||selected.data.server!==connection.server)throw new BitwardenLoginError('This login reference belongs to another Bitwarden account or server.','refused');
    const item=itemSchema.safeParse(parsedJson(await this.call(connection,['get','item',selected.data.itemId])));
    if(!item.success||item.data.id!==selected.data.itemId||item.data.type!==1||!item.data.login?.password||!originsOf(item.data.login.uris).includes(origin))throw new BitwardenLoginError('The current Bitwarden login no longer matches this original item and exact origin.','refused');
    await this.account(connection);this.current(connection);return {username:item.data.login.username??'',password:item.data.login.password};
  }
}
