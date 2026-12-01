// Native E2B API, envd Connect JSON, desktop startup and VNC adapted from
// e2b-dev/E2B@409068c865cdbc38c968088f6a274d1421b712c2 (SDK packages: MIT).
// Original sources/licenses and adaptation boundaries: third_party/E2BDesktop/SOURCES.json.
import { createHash,randomBytes,randomUUID } from 'node:crypto';
import { z } from 'zod';
import { BoatError } from './boat-provider.js';
import { onceDesktopCommand } from './boat-desktop-commands.js';
import { e2bConnectEnvelope,readE2BConnect,E2BConnectError } from './e2b-connect.js';

const host=z.string().max(253).regex(/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/).refine(value=>value.split('.').every(part=>part.length>0&&part.length<=63&&!part.startsWith('-')&&!part.endsWith('-')));
export const e2bId=z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/);
export const e2bProviderSchema=z.object({id:z.string().regex(/^[a-z][a-z0-9_-]{0,31}$/),name:z.string().min(1).max(80),provider:z.literal('e2b'),tokenEnv:z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/),
  api:z.string().default('https://api.e2b.dev').refine(value=>{const url=URL.parse(value);return !!url&&!url.username&&!url.password&&!url.search&&!url.hash&&url.pathname==='/'&&(url.protocol==='https:'||url.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(url.hostname));}),
  domain:host.default('e2b.dev'),template:z.string().min(1).max(200).regex(/^[A-Za-z0-9_./:-]+$/).default('desktop')}).strict();
export type E2BProviderConfig=z.output<typeof e2bProviderSchema>;
export const e2bMachineSchema=z.object({id:e2bId,state:z.enum(['running','paused']),name:z.string().max(200).nullable(),createdAt:z.string().max(100).optional(),templateId:z.string().max(200),metadata:z.record(z.string(),z.string().max(2000))});
export type E2BMachine=z.output<typeof e2bMachineSchema>;
export const e2bReady=(state:string)=>state==='running';
export class E2BError extends BoatError{constructor(status:number,message:string,uncertain=false,readonly processId?:number){super(status,message,uncertain);}}
const identity=z.object({sandboxID:e2bId,templateID:z.string().min(1).max(200),envdVersion:z.string().regex(/^\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?$/),domain:host.nullish(),envdAccessToken:z.string().min(1).max(8192).optional()});
const detail=identity.extend({state:z.enum(['running','paused']),metadata:z.record(z.string(),z.string().max(2000)).default({}),startedAt:z.string().max(100).optional()});
type Session={id:string;domain:string;version:string;token?:string};
type Transfer={session:Session;path:string;upload:boolean;expiresAt:number};
export type E2BCommandResult={processId:number;exitCode:number|null;stdout:string;stderr:string;running:boolean;status:'running'|'exited'|'lost';stdoutTruncated:boolean;stderrTruncated:boolean};
const record=(value:unknown)=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};
const quote=(value:string)=>"'"+value.replace(/'/g,"'\\''")+"'";
const atLeast=(version:string,minor:number,patch:number)=>{const parts=version.split(/[.+-]/).slice(0,3).map(Number);return parts[0]!>0||parts[1]!>minor||parts[1]===minor&&parts[2]!>=patch;};
const remoteFile=(path:string)=>{if(!path.startsWith('/')||path.length>4096||/[\x00-\x1f\x7f\\]/.test(path)||path.split('/').some(part=>part==='.'||part==='..'))throw new E2BError(400,'Choose the original absolute sandbox file path.');return path;};
async function bytes(response:Response,maxBytes:number,uncertain=false){
  const reader=response.body?.getReader(),chunks:Uint8Array[]=[];let length=0;
  if(reader)try{for(;;){const part=await reader.read();if(part.done)break;length+=part.value.length;if(length>maxBytes)throw new E2BError(502,'The E2B response exceeds its original bound.',uncertain);chunks.push(part.value);}}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  return Buffer.concat(chunks);
}

/** No SDK install, credential discovery, automatic reconnect, create replay or background scheduler. */
export class E2BProvider{
  readonly credentialHash:string;private readonly token:string;
  private readonly sessions=new Map<string,Session>();private readonly transfers=new Map<string,Transfer>();
  constructor(readonly config:E2BProviderConfig,private readonly send:typeof fetch=fetch){
    e2bProviderSchema.parse(config);const token=process.env[config.tokenEnv];
    if(!token||token.length>8192||/[^\x21-\x7e]/.test(token))throw new E2BError(503,'The explicitly configured E2B credential is unavailable.');
    this.token=token;this.credentialHash=createHash('sha256').update(token).digest('hex');
  }
  credentialCurrent(){return process.env[this.config.tokenEnv]===this.token;}
  /** E2B's public sandbox API does not attest a stable account ID or login. */
  async account(_signal?:AbortSignal){return null;}
  private async response(url:URL,init:RequestInit,signal?:AbortSignal,uncertain=false,timeoutMs=45000){
    try{return await this.send(url,{...init,redirect:'error',signal:AbortSignal.any([...(signal?[signal]:[]),AbortSignal.timeout(timeoutMs)])});}
    catch{throw new E2BError(503,'The E2B request did not return an answer; no replacement request was sent.',uncertain);}
  }
  private async api(path:string,init:RequestInit={},signal?:AbortSignal){
    const mutation=init.method!==undefined&&init.method!=='GET',url=new URL(path,this.config.api);
    if(url.origin!==new URL(this.config.api).origin||!path.startsWith('/'))throw new E2BError(400,'The original E2B API origin changed.');
    const response=await this.response(url,{...init,headers:{...Object.fromEntries(new Headers(init.headers)),'X-API-Key':this.token,'Content-Type':'application/json'}},signal,mutation);
    if(!response.ok){await response.body?.cancel().catch(()=>{});throw new E2BError(response.status,'The configured E2B API refused this request.',mutation&&(response.status>=500||[408,409].includes(response.status)));}
    const content=await bytes(response,4*1024*1024,mutation);let body:unknown={};
    try{if(content.length)body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(content));}catch{throw new E2BError(502,'The E2B API returned an unreadable answer.',mutation);}
    return {body,headers:response.headers};
  }
  private remember(raw:unknown){
    const value=identity.safeParse(raw);if(!value.success)throw new E2BError(502,'The original E2B sandbox identity is invalid.',true);
    const item=value.data,domain=item.domain??this.config.domain;if(domain!==this.config.domain)throw new E2BError(409,'The E2B sandbox domain differs from the explicitly configured domain.');
    const session:Session={id:item.sandboxID,domain,version:item.envdVersion,...(item.envdAccessToken?{token:item.envdAccessToken}:{})};this.sessions.set(session.id,session);return item;
  }
  private machine(raw:unknown){
    const value=detail.safeParse(raw);if(!value.success)throw new E2BError(502,'The E2B sandbox inventory is invalid.');const item=value.data;
    if(JSON.stringify(item.metadata).includes(this.token))throw new E2BError(502,'The E2B sandbox metadata contains a private credential.');
    return e2bMachineSchema.parse({id:item.sandboxID,state:item.state,name:item.metadata.kada_name??null,createdAt:item.startedAt,templateId:item.templateID,metadata:item.metadata});
  }
  async get(id:string,signal?:AbortSignal){
    e2bId.parse(id);let raw:unknown;try{raw=(await this.api('/sandboxes/'+id,{},signal)).body;}catch(error){if(error instanceof E2BError&&error.status===404){this.sessions.delete(id);return null;}throw error;}
    const machine=this.machine(raw);if(machine.id!==id)throw new E2BError(502,'E2B answered for another original sandbox.',true);
    if(machine.state==='running')this.remember(raw);else this.sessions.delete(id);return machine;
  }
  async list(signal?:AbortSignal){
    const rows:E2BMachine[]=[],ids=new Set<string>(),tokens=new Set<string>();let next:string|undefined;
    for(let page=0;page<10;page++){
      const result=await this.api('/v2/sandboxes?limit=100'+(next?'&nextToken='+encodeURIComponent(next):''),{},signal);
      if(!Array.isArray(result.body)||result.body.length>100)throw new E2BError(502,'The E2B sandbox inventory is invalid.');
      for(const item of result.body){const machine=this.machine(item);if(ids.has(machine.id))throw new E2BError(502,'The E2B inventory repeated an original sandbox ID.');ids.add(machine.id);rows.push(machine);}
      next=result.headers.get('x-next-token')||undefined;if(!next)return rows;if(next.length>4096||tokens.has(next))throw new E2BError(502,'The E2B inventory repeated or exceeded its original cursor.');tokens.add(next);
    }throw new E2BError(502,'The E2B sandbox inventory exceeds ten pages.');
  }
  /** The caller journals expectedName/body/key before sending and saves this returned ID before desktop setup. */
  async create(ttlSeconds:number,idempotencyKey:string,signal?:AbortSignal,expectedName?:string){
    z.number().int().min(300).max(28800).parse(ttlSeconds);z.string().uuid().parse(idempotencyKey);z.string().min(1).max(200).parse(expectedName);
    const metadata={kada_name:expectedName!},raw=(await this.api('/v2/sandboxes',{method:'POST',headers:{'Idempotency-Key':idempotencyKey},body:JSON.stringify({templateID:this.config.template,timeout:ttlSeconds,metadata,envVars:{DISPLAY:':0'},autoPause:true,autoResume:{enabled:false}})},signal)).body;
    const created=this.remember(raw);return e2bMachineSchema.parse({id:created.sandboxID,state:'running',name:expectedName,templateId:created.templateID,metadata});
  }
  /** No rename API exists: this only observes the metadata already sent by the original create. */
  async rename(id:string,name:string,signal?:AbortSignal){const item=await this.get(id,signal);if(!item||item.name!==name)throw new E2BError(409,'E2B has no sandbox rename API. Preserve its original ID and creation metadata.');}
  async resume(id:string,signal?:AbortSignal){e2bId.parse(id);const value=this.remember((await this.api('/v2/sandboxes/'+id+'/connect',{method:'POST',body:JSON.stringify({timeout:300})},signal)).body);if(value.sandboxID!==id)throw new E2BError(502,'E2B resumed another sandbox.',true);}
  async stop(id:string,signal?:AbortSignal){e2bId.parse(id);try{await this.api('/sandboxes/'+id+'/pause',{method:'POST',body:JSON.stringify({requireHealthyGuest:true})},signal);}catch(error){if(!(error instanceof E2BError&&error.status===409))throw error;}this.sessions.delete(id);}
  async remove(id:string,signal?:AbortSignal){e2bId.parse(id);try{await this.api('/sandboxes/'+id,{method:'DELETE'},signal);}catch(error){if(!(error instanceof E2BError&&error.status===404))throw error;}this.sessions.delete(id);}
  private async session(id:string,signal?:AbortSignal){
    e2bId.parse(id);if(!this.sessions.has(id))await this.get(id,signal);const session=this.sessions.get(id);
    if(!session)throw new E2BError(409,'The original E2B sandbox is not running. Resume requires its explicit lifecycle action.');
    if(!session.token)throw new E2BError(409,'The original E2B sandbox did not supply a scoped envd token; public unauthenticated access was refused.');return session;
  }
  private sandboxUrl(session:Session,path:string){return new URL(path,'https://49983-'+session.id+'.'+session.domain);}
  private envdHeaders(session:Session,init?:HeadersInit){return {...Object.fromEntries(new Headers(init)),'X-Access-Token':session.token!,'E2b-Sandbox-Id':session.id,'E2b-Sandbox-Port':'49983',Authorization:'Basic '+Buffer.from('user:').toString('base64')};}
  private async process(id:string,method:'Start'|'Connect',body:unknown,background:boolean,signal?:AbortSignal,waitMs=60000):Promise<E2BCommandResult>{
    const session=await this.session(id,signal);if(!atLeast(session.version,3,0))throw new E2BError(409,'This E2B envd version cannot explicitly close command stdin.');
    const timer=new AbortController(),timeout=setTimeout(()=>timer.abort(),waitMs),active=AbortSignal.any([...(signal?[signal]:[]),timer.signal]);
    const result:E2BCommandResult={processId:0,exitCode:null,stdout:'',stderr:'',running:true,status:'running',stdoutTruncated:false,stderrTruncated:false};
    const stdout=new TextDecoder(),stderr=new TextDecoder();let gotEnd=false;
    const append=(name:'stdout'|'stderr',text:string)=>{const limit=name==='stdout'?4000:2000,joined=result[name]+text,kept=joined.slice(-limit),first=kept.charCodeAt(0);result[name]=first>=0xdc00&&first<=0xdfff?kept.slice(1):kept;if(joined.length>limit)result[name==='stdout'?'stdoutTruncated':'stderrTruncated']=true;};
    try{
      const response=await this.response(this.sandboxUrl(session,'/process.Process/'+method),{method:'POST',headers:this.envdHeaders(session,{'Content-Type':'application/connect+json','Connect-Protocol-Version':'1','Keepalive-Ping-Interval':'5'}),body:e2bConnectEnvelope(body)},active,method==='Start',waitMs+1000);
      if(!response.ok){await response.body?.cancel().catch(()=>{});throw new E2BError(response.status,'The E2B process request was refused.',method==='Start'&&response.status>=500);}
      if(!response.body)throw new E2BError(502,'The original E2B process has no result stream.',method==='Start');
      for await(const frame of readE2BConnect(response.body)){
        const event=record(frame.event),start=record(event.start),data=record(event.data),end=record(event.end);
        if(Object.hasOwn(event,'start')){
          const pid=z.number().int().positive().max(4294967295).safeParse(start.pid);if(!pid.success||result.processId)throw new E2BConnectError('invalid_start');result.processId=pid.data;
          if(method==='Connect'&&pid.data!==record(record(body).process).pid)throw new E2BConnectError('wrong_process');
          if(background)return result;
        }else if(!result.processId)throw new E2BConnectError('missing_start');
        if(Object.hasOwn(event,'data'))for(const name of ['stdout','stderr'] as const){const value=data[name];if(value!==undefined){if(typeof value!=='string'||!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value))throw new E2BConnectError('invalid_output');append(name,(name==='stdout'?stdout:stderr).decode(Buffer.from(value,'base64'),{stream:true}));}}
        if(Object.hasOwn(event,'end')){if(gotEnd||typeof end.error==='string'&&end.error)throw new E2BConnectError('process_error');const code=z.number().int().safeParse(end.exitCode??0);if(!code.success)throw new E2BConnectError('invalid_exit');gotEnd=true;result.exitCode=code.data;result.running=false;result.status='exited';}
      }
      append('stdout',stdout.decode());append('stderr',stderr.decode());if(!gotEnd)throw new E2BConnectError('missing_exit');return result;
    }catch(error){
      if(method==='Connect'&&timer.signal.aborted&&!signal?.aborted&&result.processId&&!gotEnd){append('stdout',stdout.decode());append('stderr',stderr.decode());return result;}
      if(error instanceof E2BError)throw new E2BError(error.status,error.message,error.uncertain||method==='Start',result.processId||undefined);
      throw new E2BError(error instanceof E2BConnectError&&error.code==='not_found'?404:502,'The original E2B process result is unconfirmed; it was not started again.',method==='Start',result.processId||undefined);
    }finally{clearTimeout(timeout);}
  }
  runCommand(id:string,command:string,signal?:AbortSignal,background=false){z.string().min(1).max(65536).parse(command);return this.process(id,'Start',{process:{cmd:'/bin/bash',args:['-c',command],envs:{DISPLAY:':0'}},stdin:false},background,signal);}
  readCommand(id:string,pid:number,signal?:AbortSignal,waitSeconds=1){z.number().int().positive().max(4294967295).parse(pid);z.number().int().min(0).max(60).parse(waitSeconds);return this.process(id,'Connect',{process:{pid}},false,signal,Math.max(1,waitSeconds)*1000);}
  async readFile(id:string,path:string,signal?:AbortSignal,maxBytes=8*1024*1024){
    remoteFile(path);const session=await this.session(id,signal),url=this.sandboxUrl(session,'/files');url.searchParams.set('path',path);url.searchParams.set('username','user');
    const response=await this.response(url,{headers:this.envdHeaders(session)},signal);if(!response.ok){await response.body?.cancel().catch(()=>{});throw new E2BError(response.status,'The original E2B file could not be read.');}return bytes(response,maxBytes);
  }
  async prepareDesktop(id:string,actionId:string,signal?:AbortSignal){
    const command=['export DISPLAY=:0','if ! xdpyinfo -display :0 >/dev/null 2>&1; then Xvfb :0 -ac -screen 0 1024x768x24 -retro -dpi 96 -nolisten tcp -nolisten unix >/tmp/kada-e2b-xvfb.log 2>&1 </dev/null & fi',
      'for i in {1..20}; do xdpyinfo -display :0 >/dev/null 2>&1 && break; sleep 0.5; done','xdpyinfo -display :0 >/dev/null 2>&1 || exit 70',
      'if ! pgrep -x xfce4-session >/dev/null; then nohup startxfce4 >/tmp/kada-e2b-xfce.log 2>&1 </dev/null & fi','for i in {1..50}; do if pgrep -x xfce4-session >/dev/null && pgrep -x xfwm4 >/dev/null && pgrep -x xfdesktop >/dev/null; then exit 0; fi; sleep 0.5; done','exit 71'].join('\n');
    const result=await this.runCommand(id,onceDesktopCommand(actionId,command),signal);if(result.exitCode!==0)throw new E2BError(409,'The original E2B desktop startup is unconfirmed. Read its original process before any new startup.',true,result.processId);return result;
  }
  /** Internal Kada tool adapter; these Boat-shaped local routes are never sent to E2B. */
  async request(path:string,init:RequestInit={},signal?:AbortSignal,maxBytes=1024*1024):Promise<unknown>{
    const url=new URL(path,'https://kada.invalid'),match=/^\/sandboxes\/([^/]+)\/(commands(?:\/(\d+))?|files(?:\/(download-url|upload-url))?)$/.exec(url.pathname);
    if(!path.startsWith('/')||url.origin!=='https://kada.invalid'||!match)throw new E2BError(400,'Choose an implemented original E2B tool operation.');const id=e2bId.parse(match[1]);let body:Record<string,unknown>={};
    if(init.body!==undefined){if(typeof init.body!=='string')throw new E2BError(400,'Use the original JSON tool arguments.');try{body=record(JSON.parse(init.body));}catch{throw new E2BError(400,'Use the original JSON tool arguments.');}}
    if(match[3]){try{return await this.readCommand(id,Number(match[3]),signal);}catch(error){if(error instanceof E2BError&&error.status===404)return {known:false};throw error;}}
    if(match[2]==='commands'){if(init.method!=='POST')throw new E2BError(400,'The original E2B command requires POST.');return this.runCommand(id,z.string().min(1).max(65536).parse(body.command),signal,z.boolean().optional().parse(body.detached)===true);}
    if(match[4]){
      if(init.method!=='POST')throw new E2BError(400,'The original E2B transfer intent requires POST.');const file=remoteFile(z.string().parse(body.path)),session=await this.session(id,signal),upload=match[4]==='upload-url';
      if(upload&&!atLeast(session.version,5,7))throw new E2BError(409,'Streaming E2B uploads require envd 0.5.7 or later.');
      const key='kada-e2b-file:'+randomUUID();for(const [saved,row]of this.transfers)if(row.expiresAt<Date.now())this.transfers.delete(saved);if(this.transfers.size>=32)throw new E2BError(429,'Too many original E2B file transfers are pending.');
      this.transfers.set(key,{session,path:file,upload,expiresAt:Date.now()+300000});return {url:key,method:upload?'PUT':'GET',path:file};
    }
    if(url.searchParams.get('encoding')!=='base64'||init.method&&init.method!=='GET')throw new E2BError(400,'Choose the original bounded E2B file read.');return {content:(await this.readFile(id,remoteFile(url.searchParams.get('path')??''),signal,Math.floor(maxBytes*3/4))).toString('base64')};
  }
  /** Host-only transfer handles preserve the existing stream/publication fences; native E2B uploads use POST, not PUT. */
  async transfer(link:string,init:RequestInit,signal:AbortSignal){
    const row=this.transfers.get(link),method=init.method??'GET';if(!row||row.expiresAt<Date.now()||method!==(row.upload?'PUT':'GET'))throw new E2BError(409,'The original E2B file transfer handle expired or changed.');
    const headers=new Headers(init.headers);if(['authorization','proxy-authorization','cookie'].some(name=>headers.has(name)))throw new E2BError(400,'Account headers cannot enter an E2B file transfer.');
    if(row.upload){const length=Number(headers.get('content-length'));if(!headers.has('content-length')||!Number.isSafeInteger(length)||length<0||length>2*1024**3)throw new E2BError(413,'The original E2B upload requires its bounded content length.');headers.set('Content-Type','application/octet-stream');}
    this.transfers.delete(link);const url=this.sandboxUrl(row.session,'/files');url.searchParams.set('path',row.path);url.searchParams.set('username','user');
    return this.response(url,{...init,method:row.upload?'POST':'GET',headers:this.envdHeaders(row.session,headers)},signal,row.upload,9*60000);
  }
  async viewer(id:string,actionId:string,signal:AbortSignal){
    const session=await this.session(id,signal),passwordPath='/home/user/.cache/kada-e2b-vnc/password',password=randomBytes(6).toString('base64url');
    const observe=await this.runCommand(id,'if pgrep -x x11vnc >/dev/null; then test -f '+quote(passwordPath)+' && printf managed || printf unmanaged; else printf stopped; fi',signal);
    if(observe.exitCode!==0)throw new E2BError(409,'The original E2B VNC stream could not be observed.');
    if(observe.stdout==='unmanaged')throw new E2BError(409,'An existing E2B VNC stream has no Kada ownership marker.');
    if(observe.stdout==='stopped'){
      const command=['umask 077','mkdir -p /home/user/.cache/kada-e2b-vnc /home/user/.vnc','printf %s '+quote(password)+' > '+quote(passwordPath),'x11vnc -storepasswd '+quote(password)+' /home/user/.vnc/passwd',
        'x11vnc -bg -display :0 -forever -wait 50 -shared -rfbport 5900 -rfbauth /home/user/.vnc/passwd 2>/tmp/kada-e2b-x11vnc.log',
        'nohup /bin/bash -c '+quote('cd /opt/noVNC/utils && exec ./novnc_proxy --vnc localhost:5900 --listen 6080 --web /opt/noVNC')+' >/tmp/kada-e2b-novnc.log 2>&1 </dev/null &',
        'for i in {1..20}; do if netstat -tuln | grep -q ":6080 "; then exit 0; fi; sleep 0.5; done','exit 72'].join('\n');
      const result=await this.runCommand(id,onceDesktopCommand(actionId,command),signal);if(result.exitCode!==0)throw new E2BError(409,'The original E2B VNC startup is unconfirmed; it was not repeated.',true,result.processId);
    }else if(observe.stdout!=='managed')throw new E2BError(502,'The original E2B VNC observation is invalid.');
    const secret=(await this.readFile(id,passwordPath,signal,64)).toString('utf8');if(!/^[A-Za-z0-9_-]{8}$/.test(secret))throw new E2BError(409,'The original E2B VNC credential is unavailable.');
    const origin='https://6080-'+id+'.'+session.domain;return {socket:new URL('/websockify',origin.replace('https:','wss:')),password:secret,origin};
  }
}
