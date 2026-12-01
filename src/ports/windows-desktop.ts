import { createHash } from 'node:crypto';
import { hostname,userInfo } from 'node:os';
import { isAbsolute } from 'node:path';
import type { CallToolResult,Tool } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { stableJson } from '../routine-fingerprint.js';

// Windows-MCP@10c2564cc8c3f27e0f753050839c165c036f1667 (MIT), real Snapshot/App/input/ControlStatus.
// Original modules and necessary Pi/lease adaptations: third_party/WindowsMCP/SOURCES.json.
export const windowsDesktopServer='windows-mcp';
const targetSchema=z.object({driver:z.literal(windowsDesktopServer),deviceId:z.string().regex(/^[A-Za-z0-9_.:-]{1,100}$/),sessionId:z.string().regex(/^[A-Za-z0-9_.:-]{1,80}$/)}).strict();
export type WindowsDesktopTarget=z.output<typeof targetSchema>;
type WindowsConnection={desktop?:WindowsDesktopTarget;transport?:'stdio'|'http';command?:string;args?:string[];env?:Record<string,string>;url?:string;tokenEnv?:string;tools:string[];observationTools?:string[];leaseMs?:number};
export const windowsDesktopTools=['Screenshot','Snapshot','App','Click','Type','Scroll','Move','Shortcut','Wait','WaitFor'] as const;
const readOnly=new Set(['Snapshot','Screenshot','Wait','WaitFor']);
const observations=new Set(['Snapshot','Screenshot']);
const digest=(value:unknown)=>createHash('sha256').update(stableJson(value)).digest('hex');
export function windowsDesktopTarget(raw:unknown){return targetSchema.parse(raw);}
export function validateWindowsConnection(config:WindowsConnection){
  if(!config.desktop)return;
  targetSchema.parse(config.desktop);
  if(config.tools.some(name=>!(windowsDesktopTools as readonly string[]).includes(name))||new Set(config.tools).size!==config.tools.length||!config.tools.some(name=>observations.has(name))||config.observationTools?.some(name=>!observations.has(name)))throw new Error('Select only Windows-MCP UI tools, including Screenshot or Snapshot. Shell, process, file, registry, clipboard and policy tools are separate capabilities.');
  if(config.transport!=='http'&&(!config.command||!isAbsolute(config.command)))throw new Error('Use the absolute path of an existing Windows-MCP launcher; this connection does not install a driver.');
  if(config.transport==='http'){const url=new URL(config.url!);if(!['127.0.0.1','localhost','[::1]'].includes(url.hostname)&&!config.tokenEnv)throw new Error('A remote Windows-MCP endpoint requires its original token environment reference.');}
}
export function windowsDesktopLocalSession(config:Pick<WindowsConnection,'desktop'|'transport'|'url'>){
  if(!config.desktop||config.transport==='http'&&!['127.0.0.1','localhost','[::1]'].includes(new URL(config.url!).hostname))return;
  return 'win-'+digest(['local-windows-desktop',hostname().toLowerCase(),userInfo().username,process.env.SESSIONNAME??null]);
}
export function windowsDesktopIdentity(config:WindowsConnection,server:{name:string;version:string},tools:Tool[],token?:string){
  if(!config.desktop||server.name!==windowsDesktopServer)throw new Error('Reconnect the explicitly selected original Windows-MCP server.');
  if(config.tokenEnv&&(!token||!/^[\x21-\x7e]{1,8192}$/.test(token)))throw new Error('The original Windows desktop transport credential is unavailable.');
  const local=config.transport!=='http',session=windowsDesktopLocalSession(config)??'win-'+digest(['configured-remote-windows-desktop',config.desktop.deviceId,config.desktop.sessionId]);
  const source=local?{command:config.command,args:config.args??[],env:config.env??{}}:{url:config.url,tokenEnv:config.tokenEnv??null,credential:token?digest(token):null};
  return {session,key:digest(['kada/windows-desktop/v1',config.desktop,session,source,server,tools.map(tool=>({name:tool.name,inputSchema:tool.inputSchema})),config.observationTools??null,config.leaseMs??120000])};
}
export function windowsDesktopTool(tool:Tool):Tool{
  const schema=structuredClone(tool.inputSchema);
  if(observations.has(tool.name)){if(schema.properties)delete schema.properties.save_path;if(Array.isArray(schema.required))schema.required=schema.required.filter(name=>name!=='save_path');}
  if(tool.name==='App'&&schema.properties){delete schema.properties.executable;delete schema.properties.args;delete schema.properties.cwd;schema.properties.mode={type:'string',enum:['launch','switch','resize'],default:'launch'};}
  return {...tool,inputSchema:schema,annotations:{...tool.annotations,readOnlyHint:readOnly.has(tool.name)}};
}
export const windowsDesktopReadOnly=(name:string)=>readOnly.has(name);
const fields:Record<string,readonly string[]>={
  Snapshot:['use_vision','use_dom','use_annotation','use_ui_tree','width_reference_line','height_reference_line','display','region'],
  Screenshot:['use_annotation','width_reference_line','height_reference_line','display','region'],
  App:['mode','name','window_loc','window_size'],Click:['loc','label','button','clicks'],Type:['text','loc','label','clear','caret_position','press_enter'],Scroll:['loc','label','type','direction','wheel_times'],Move:['loc','label','drag','from_loc','duration'],Shortcut:['shortcut'],Wait:['duration'],WaitFor:['condition','text','window_name','timeout','interval','use_dom'],
};
export function windowsDesktopArguments(name:string,input:Record<string,unknown>,uia=false){
  if(!fields[name]||Object.keys(input).some(key=>!fields[name]!.includes(key)))throw new Error('Provide only the selected original Windows UI tool fields. Screenshot paths, executable launch and driver policy are not granted by this profile.');
  if(name==='App'&&input.mode!==undefined&&!['launch','switch','resize'].includes(input.mode as string))throw new Error('Use the selected Windows app or window mode.');
  if(input.label!==undefined&&input.label!==null&&!uia)throw new Error('Read a fresh Snapshot UI tree before using an element label; screenshots do not grant old labels.');
  if(name==='Wait'&&(typeof input.duration!=='number'||!Number.isFinite(input.duration)||input.duration<0||input.duration>60)||name==='WaitFor'&&input.timeout!==undefined&&(typeof input.timeout!=='number'||!Number.isFinite(input.timeout)||input.timeout<0||input.timeout>60))throw new Error('Use a bounded Windows UI wait of at most 60 seconds.');
  return input;
}
export function windowsDesktopObservation(name:string,result:CallToolResult,input:Record<string,unknown>){
  if(result.isError||!observations.has(name))return {fresh:false,uia:false};
  const text=result.content.filter(part=>part.type==='text').map(part=>part.text).join('\n');
  const metadata=text.includes('Cursor Position:')&&text.includes('Focused Window:')&&text.includes('Opened Windows:');
  const image=result.content.some(part=>part.type==='image');
  const uia=name==='Snapshot'&&input.use_ui_tree!==false&&input.use_ui_tree!=='false'&&text.includes('UI Tree:');
  return {fresh:metadata&&(name==='Screenshot'?image:uia||image),uia:metadata&&uia};
}
const controlSchema=z.object({state:z.string().min(1).max(64),generation:z.number().int().nonnegative(),enabled:z.boolean(),policy:z.enum(['relaxed','balanced','strict']),ui_busy:z.boolean()});
export function windowsDesktopControl(result:CallToolResult,release=false,acting=false){
  if(result.isError)throw new Error('The original Windows desktop control reply is unconfirmed.');
  let raw:unknown=result.structuredContent;
  if(raw===undefined){const part=result.content.find(part=>part.type==='text');if(part?.type==='text'){try{raw=JSON.parse(part.text);}catch{throw new Error('The original Windows desktop control response is invalid.');}}}
  const parsed=controlSchema.safeParse(raw);if(!parsed.success||parsed.data.ui_busy)throw new Error('The original Windows UI worker is busy or its control status is unconfirmed.');
  const status=parsed.data;
  if(release){if(!['ready','user','disabled'].includes(status.state))throw new Error('Windows desktop input ownership has not been confirmed released.');}
  else if(!status.enabled||status.policy==='relaxed'||status.state==='unavailable'||acting&&!['ready','ai'].includes(status.state))throw new Error('The selected Windows-MCP driver must retain balanced/strict physical user control. Restore its original control before acting.');
  return status;
}
