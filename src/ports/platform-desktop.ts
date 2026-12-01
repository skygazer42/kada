import { createHash } from 'node:crypto';
import { hostname,userInfo } from 'node:os';
import { isAbsolute } from 'node:path';
import type { CallToolResult,Tool } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { stableJson } from '../routine-fingerprint.js';

// Cua Driver 0.70.6@ae482616f98007fe9d895b9bdd8a47e580bce7a2 (MIT).
// Original executable, platform handlers and exact-source attribution: third_party/CuaDriverDesktop/SOURCES.json.
export const platformDesktopServer='cua-driver';
export const platformDesktopVersion='0.70.6';
const targetSchema=z.object({driver:z.literal(platformDesktopServer),platform:z.enum(['macos','linux']),deviceId:z.string().regex(/^[A-Za-z0-9_.:-]{1,100}$/),sessionId:z.string().regex(/^[A-Za-z0-9_-]{1,80}$/)}).strict();
export type PlatformDesktopTarget=z.output<typeof targetSchema>;
type PlatformConnection={desktop?:PlatformDesktopTarget;transport?:'stdio'|'http';command?:string;args?:string[];env?:Record<string,string>;tools:string[];observationTools?:string[];leaseMs?:number};
export const platformDesktopTools=['get_desktop_state','get_window_state','list_windows','get_screen_size','get_cursor_position','click','drag','scroll','move_cursor','type_text','press_key','hotkey'] as const;
export const platformDesktopControlTools=['start_session','get_session','end_session','check_permissions'] as const;
const observations=new Set(['get_desktop_state','get_window_state']);
const readOnly=new Set(['get_desktop_state','get_window_state','list_windows','get_screen_size','get_cursor_position']);
const digest=(value:unknown)=>createHash('sha256').update(stableJson(value)).digest('hex');
const number=z.number().finite();
const positiveInteger=z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const windowId=z.union([positiveInteger,z.string().regex(/^[1-9][0-9]{0,19}$/).refine(value=>BigInt(value)<=0xffff_ffff_ffff_ffffn)]);
const pid=z.number().int().positive().max(0xffff_ffff);
const delivery=z.enum(['background','foreground']);
const button=z.enum(['left','right','middle']);
const key=z.string().min(1).max(80);
const inputs:Record<string,z.ZodType<Record<string,unknown>>>={
  get_desktop_state:z.object({max_image_dimension:z.number().int().min(0).max(16384).optional()}).strict(),
  get_window_state:z.object({pid,window_id:windowId,query:z.string().max(1000).optional(),max_elements:positiveInteger.max(10000).optional(),max_depth:positiveInteger.max(100).optional(),max_image_dimension:z.number().int().min(0).max(16384).optional(),timeout_ms:z.number().int().min(100).max(60000).optional()}).strict(),
  list_windows:z.object({pid:pid.optional(),on_screen_only:z.boolean().optional()}).strict(),
  get_screen_size:z.object({}).strict(),get_cursor_position:z.object({}).strict(),
  click:z.object({x:number.optional(),y:number.optional(),element_token:z.string().regex(/^s[0-9a-f]{8}:[0-9]+$/).optional(),delivery_mode:delivery,button:button.optional(),count:z.number().int().min(1).max(3).optional()}).strict(),
  drag:z.object({from_x:number,from_y:number,to_x:number,to_y:number,duration_ms:z.number().int().min(0).max(10000).optional(),steps:z.number().int().min(1).max(200).optional(),button:button.optional(),modifier:z.array(key).max(8).optional()}).strict(),
  scroll:z.object({x:number,y:number,direction:z.enum(['up','down','left','right']),by:z.enum(['line','page']).optional(),amount:z.number().int().min(1).max(50).optional(),delivery_mode:delivery}).strict(),
  move_cursor:z.object({x:number,y:number}).strict(),
  type_text:z.object({text:z.string().max(32768),delivery_mode:delivery.optional()}).strict(),
  press_key:z.object({key,modifiers:z.array(key).max(8).optional(),delivery_mode:delivery.optional()}).strict(),
  hotkey:z.object({keys:z.array(key).min(2).max(8),delivery_mode:delivery.optional()}).strict(),
};
type ActionTarget={kind:'desktop';display_id:'primary'}|{kind:'window';pid:number;window_id:number|string};
export type PlatformDesktopObservation={fresh:boolean;uia:boolean;target?:ActionTarget;width?:number;height?:number;captureId?:string;snapshotId?:string;elementTokens?:string[]};
export type PlatformDesktopControlPhase='start'|'observe'|'release';

export function platformDesktopTarget(raw:unknown){return targetSchema.parse(raw);}
export function validatePlatformConnection(config:PlatformConnection){
  if(!config.desktop)return;
  targetSchema.parse(config.desktop);
  if(config.transport==='http'||!config.command||!isAbsolute(config.command)||config.args?.length!==1||config.args[0]!=='mcp')throw new Error('Select the absolute path of an existing Cua Driver executable with args ["mcp"]. This profile uses its original local stdio transport.');
  if(config.tools.some(name=>!(platformDesktopTools as readonly string[]).includes(name))||new Set(config.tools).size!==config.tools.length||!config.tools.some(name=>observations.has(name))||config.observationTools?.some(name=>!observations.has(name)))throw new Error('Select only Cua Driver UI tools and include get_desktop_state or get_window_state. File, shell, process, clipboard, browser-script, policy and permission-grant tools are separate capabilities.');
  const permissionMode=config.env?.CUA_DRIVER_PERMISSION_MODE??process.env.CUA_DRIVER_PERMISSION_MODE;
  if(permissionMode!==undefined&&!['standard','bounded'].includes(permissionMode))throw new Error('Keep the original Cua Driver standard or bounded permission mode; this profile cannot bypass its approvals.');
}
export function platformDesktopIdentity(config:PlatformConnection,server:{name:string;version:string},tools:Tool[]){
  if(!config.desktop||server.name!==platformDesktopServer||server.version!==platformDesktopVersion)throw new Error('Reconnect the explicitly selected original Cua Driver 0.70.6.');
  const session=platformDesktopLocalSession(config);
  return {session,key:digest(['kada/platform-desktop/v1',config.desktop,session,{command:config.command,args:config.args,env:config.env??{}},server,tools.map(tool=>({name:tool.name,inputSchema:tool.inputSchema})),config.observationTools??null,config.leaseMs??120000])};
}
export function platformDesktopLocalSession(config:PlatformConnection){if(!config.desktop)throw new Error('Choose the original platform desktop.');return 'cua-'+digest(['local-desktop',config.desktop.platform,hostname().toLowerCase(),userInfo().username,config.env?.DISPLAY??process.env.DISPLAY??null,config.env?.WAYLAND_DISPLAY??process.env.WAYLAND_DISPLAY??null,config.env?.XDG_SESSION_ID??process.env.XDG_SESSION_ID??null]);}
export const platformDesktopReadOnly=(name:string)=>readOnly.has(name);
export function platformDesktopTool(tool:Tool):Tool{
  if(!inputs[tool.name])throw new Error('The selected Cua Driver tool is outside this UI profile.');
  const schema=structuredClone(tool.inputSchema),allowed=new Set(Object.keys(z.toJSONSchema(inputs[tool.name]!).properties??{}));
  if(schema.properties)for(const field of Object.keys(schema.properties))if(!allowed.has(field))delete schema.properties[field];
  if(Array.isArray(schema.required))schema.required=schema.required.filter(field=>allowed.has(field));
  schema.additionalProperties=false;
  return {...tool,inputSchema:schema,annotations:{...tool.annotations,readOnlyHint:readOnly.has(tool.name)}};
}
export function platformDesktopArguments(name:string,input:Record<string,unknown>,target:PlatformDesktopTarget,observation?:PlatformDesktopObservation){
  const schema=inputs[name];if(!schema)throw new Error('The selected Cua Driver tool is outside this UI profile.');
  const args=schema.parse(input);
  if(name==='list_windows')return args;
  args.session=target.sessionId;
  if(name==='get_window_state')return {...args,include_screenshot:true,include_accessibility_tree:true,tree_format:'elements'};
  if(readOnly.has(name))return args;
  if(!observation?.fresh||!observation.target)throw new Error('Read a fresh screenshot of the original desktop or exact window before acting.');
  const point=(x:unknown,y:unknown)=>{
    if(typeof x!=='number'||typeof y!=='number'||!observation.width||!observation.height||x<0||y<0||x>=observation.width||y>=observation.height)throw new Error('Use coordinates inside the current original screenshot; the driver owns scale and display conversion.');
  };
  if(name==='click'){
    if(args.element_token!==undefined){
      if(args.x!==undefined||args.y!==undefined||!observation.uia||!observation.elementTokens?.includes(args.element_token as string))throw new Error('Use one element token from the current exact-window observation, or its screenshot coordinates.');
    }else{point(args.x,args.y);if(!observation.captureId)throw new Error('The original capture ID is unavailable; take a fresh PNG screenshot.');args.capture_id=observation.captureId;}
  }
  if(name==='scroll'||name==='move_cursor')point(args.x,args.y);
  if(name==='drag'){point(args.from_x,args.from_y);point(args.to_x,args.to_y);}
  if(observation.target.kind==='desktop'&&['click','scroll'].includes(name)&&args.delivery_mode!=='foreground')throw new Error('Original desktop pointer input requires explicit delivery_mode "foreground".');
  return {...args,target:observation.target};
}
function structured(result:CallToolResult):Record<string,unknown>{
  const raw=result.structuredContent;
  if(result.isError||!raw||typeof raw!=='object'||Array.isArray(raw)||raw.status==='refused'||raw.refusal!==undefined)throw new Error('The original Cua Driver reply is unconfirmed or refused.');
  return raw;
}
export function platformDesktopObservation(name:string,result:CallToolResult,input:Record<string,unknown>,target:PlatformDesktopTarget):PlatformDesktopObservation{
  if(result.isError||!observations.has(name))return {fresh:false,uia:false};
  const data=structured(result),width=positiveInteger.safeParse(data.screenshot_width),height=positiveInteger.safeParse(data.screenshot_height);
  const image=result.content.some(part=>part.type==='image'&&part.mimeType==='image/png');
  if(!image||!width.success||!height.success||typeof data.capture_id!=='string'||!data.capture_id||data.screenshot_file_path!==undefined)return {fresh:false,uia:false};
  const frame={fresh:true,uia:false,width:width.data,height:height.data,captureId:data.capture_id};
  if(name==='get_desktop_state')return data.platform===target.platform&&data.display==='primary'?{...frame,target:{kind:'desktop',display_id:'primary'}}:{fresh:false,uia:false};
  const parsedPid=pid.safeParse(data.pid),parsedWindow=windowId.safeParse(data.window_id);
  if(!parsedPid.success||!parsedWindow.success||parsedPid.data!==input.pid||String(parsedWindow.data)!==String(input.window_id))return {fresh:false,uia:false};
  const snapshotId=typeof data.snapshot_id==='string'&&/^s[0-9a-f]{8}$/.test(data.snapshot_id)?data.snapshot_id:undefined;
  const elementTokens=snapshotId&&Array.isArray(data.elements)?data.elements.flatMap(element=>element&&typeof element==='object'&&typeof element.element_token==='string'&&element.element_token.startsWith(snapshotId+':')&&/^s[0-9a-f]{8}:[0-9]+$/.test(element.element_token)?[element.element_token]:[]):[];
  return {...frame,target:{kind:'window',pid:parsedPid.data,window_id:parsedWindow.data},uia:elementTokens.length>0,snapshotId,elementTokens};
}
export function platformDesktopAction(result:CallToolResult){
  const data=structured(result),effect=z.enum(['confirmed','partial','unverifiable','suspected_noop','refused']).parse(data.effect);
  if(effect==='refused')throw new Error('The original Cua Driver refused this input.');
  return {effect,confirmed:effect==='confirmed',needsObservation:effect!=='confirmed'};
}
export function platformDesktopPermissionRequest(target:PlatformDesktopTarget){return {name:'check_permissions',arguments:target.platform==='macos'?{prompt:false,probe_direct_capture:false}:{prompt:false}};}
export function platformDesktopPermissions(result:CallToolResult,target:PlatformDesktopTarget){
  const data=structured(result);
  if(target.platform==='macos'){
    const source=data.source as Record<string,unknown>|undefined;
    if(data.accessibility!==true||data.screen_recording!==true||source?.attribution!=='driver-daemon')throw new Error('Restore Accessibility and Screen Recording for the original Cua Driver app identity. This profile cannot request or transfer OS grants.');
    return {platform:target.platform,accessibility:true,screenRecording:true,attribution:'driver-daemon' as const};
  }
  if(data.x11!==true&&!(data.wayland===true&&data.wayland_enabled===true))throw new Error('The original Cua Driver has no available graphical session. Keep its original X11 or explicitly enabled Wayland permissions.');
  return {platform:target.platform,x11:data.x11===true,wayland:data.wayland===true&&data.wayland_enabled===true,accessibility:data.atspi===true};
}
export function platformDesktopControlRequest(target:PlatformDesktopTarget,phase:PlatformDesktopControlPhase){return {name:phase==='start'?'start_session':phase==='release'?'end_session':'get_session',arguments:{session:target.sessionId}};}
export function platformDesktopControl(result:CallToolResult,target:PlatformDesktopTarget,phase:PlatformDesktopControlPhase){
  const data=structured(result);
  if(data.session!==target.sessionId)throw new Error('The original Cua Driver session changed.');
  if(phase==='release'){
    if(data.active!==false)throw new Error('Original Cua Driver cleanup has not confirmed session release.');
    return {session:target.sessionId,active:false as const};
  }
  if(phase==='start'){
    if(data.active!==true)throw new Error('The original Cua Driver session did not start.');
    return {session:target.sessionId,active:true as const,revived:data.revived===true};
  }
  if(data.state!=='active'||data.client_kind!=='mcp'||data.transport!=='mcp_stdio'||typeof data.expires_in_seconds!=='number'||!Number.isFinite(data.expires_in_seconds)||data.expires_in_seconds<=0)throw new Error('The original Cua Driver stdio session is no longer active.');
  return {session:target.sessionId,state:'active' as const,clientKind:'mcp' as const,transport:'mcp_stdio' as const,expiresInSeconds:data.expires_in_seconds,cursorVisible:data.cursor_visible===true,recordingActive:data.recording_active===true};
}
