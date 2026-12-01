// Adapted from OpenMausBot@3aec210054cdbafec0701100796335f0de1a5b8e (Apache-2.0):
// server/cloud-computer-tools.ts, boat.ts isolatedRemoteCommand/panelShotCommand, cloud-computer-once.ts onceCommand.
import type { Tool,CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { BoatError } from './boat-provider.js';
import type { CloudProvider } from './cloud-provider.js';

const coordinate=z.number().int().min(0).max(32767),empty=z.object({}).strict();
const schemas={
  screenshot:empty,get_screen_size:empty,
  click:z.object({x:coordinate,y:coordinate,button:z.enum(['left','middle','right']).optional(),count:z.number().int().min(1).max(3).optional()}).strict(),
  move:z.object({x:coordinate,y:coordinate}).strict(),
  drag:z.object({x:coordinate,y:coordinate,to_x:coordinate,to_y:coordinate}).strict(),
  type_text:z.object({text:z.string().max(4000)}).strict(),
  key_press:z.object({key:z.string().regex(/^[A-Za-z0-9_+]{1,100}$/)}).strict(),
  scroll:z.object({x:coordinate,y:coordinate,direction:z.enum(['up','down','left','right']),amount:z.number().int().min(1).max(30).optional()}).strict(),
  open_url:z.object({url:z.string().max(2000).refine(value=>{const url=URL.parse(value);return !!url&&['http:','https:'].includes(url.protocol)&&!url.username&&!url.password;},'Use an HTTP or HTTPS address without embedded credentials.')}).strict(),
  exec:z.object({command:z.string().min(1).max(4000),background:z.boolean().optional()}).strict(),
  exec_status:z.object({process_id:z.string().regex(/^bg-[a-f0-9]{64}$/),wait_seconds:z.number().int().min(0).max(60).optional()}).strict(),
  copy_from_computer:z.object({path:z.string().min(1).max(4096),to:z.string().min(1).max(1000).optional()}).strict(),
  copy_to_computer:z.object({from:z.string().min(1).max(1000),path:z.string().min(1).max(4096)}).strict(),
};
type Name=keyof typeof schemas;
const descriptions:Record<Name,string>={screenshot:'See the assigned cloud desktop at native pixel resolution.',get_screen_size:'Get the assigned cloud desktop width and height.',click:'Click a point on the assigned cloud desktop.',move:'Move the assigned cloud mouse pointer.',drag:'Drag on the assigned cloud desktop.',type_text:'Type Unicode text into the focused cloud application.',key_press:'Press an X11 key or shortcut on the assigned cloud computer.',scroll:'Scroll at a point on the assigned cloud desktop.',open_url:'Request opening an HTTP or HTTPS URL in the assigned cloud browser; take a screenshot to confirm it loaded.',
  exec:'Run a shell command on the original cloud computer. Use background:true for long work; follow the returned process_id with exec_status. Running or unknown does not mean finished. Never start another copy after an interrupted answer. No automatic wake or completion notification is provided.',
  exec_status:'Read or wait up to 60 seconds for an original command from this same task/member and cloud computer. Use its exact process_id. No command is started or retried; this does not replace a fresh desktop screenshot.',
  copy_from_computer:'Stream one file of up to 2 GiB from /home/user or /tmp on the original cloud computer into a relative local workspace path. An existing different file is retained; choose another destination. Secret/state folders and transfer links are never delivered.',
  copy_to_computer:'Stream one regular file of up to 2 GiB from the original local workspace to /home/user or /tmp on the same cloud computer. A complete upload replaces that remote file. Unknown uploads are not automatically repeated. Secret/state folders and credentials cannot be transferred.'};
export const boatDesktopObservers=['screenshot','get_screen_size','exec_status'];
export const boatWorkspaceTools=['exec','exec_status','copy_from_computer','copy_to_computer'];
export const boatDesktopTools:Tool[]=Object.entries(schemas).map(([name,schema])=>({name,description:descriptions[name as Name],inputSchema:z.toJSONSchema(schema) as Tool['inputSchema'],annotations:{readOnlyHint:boatDesktopObservers.includes(name)}}));
export const boatDesktopBudgetMs=(name:string)=>name.startsWith('copy_')?9*60_000:name==='exec_status'?75_000:60_000;
const quote=(value:string)=>"'"+value.replace(/'/g,"'\\''")+"'";
const mouseButtons:Record<string,number>={left:1,middle:2,right:3},scrollButtons:Record<string,number>={up:4,down:5,left:6,right:7};
export function isolatedRemoteCommand(command:string){return ['exec env -i','HOME="$HOME"','USER="${USER:-$(id -un)}"','LOGNAME="${LOGNAME:-${USER:-$(id -un)}}"','PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"','DISPLAY="${DISPLAY:-:0}"','XAUTHORITY="${XAUTHORITY:-$HOME/.Xauthority}"','XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"','DBUS_SESSION_BUS_ADDRESS="${DBUS_SESSION_BUS_ADDRESS:-}"','/bin/bash -c',quote(command)].join(' ');}
export function panelShotCommand(path:string){return ['export DISPLAY=${DISPLAY:-:0}',`f=${quote(path)}`,'rm -f "$f"','scrot -o -p -q 85 "$f" 2>/dev/null || import -window root -quality 85 "$f" 2>/dev/null || ffmpeg -y -f x11grab -draw_mouse 1 -i "$DISPLAY" -frames:v 1 -q:v 3 "$f" >/dev/null 2>&1','test -s "$f" && echo captured'].join('; ');}
/** Unlike the donor's first-send fallback, a missing durable claim never permits an unrecorded action. */
export function onceDesktopCommand(key:string,command:string){
  if(!/^[a-f0-9]{64}$/.test(key))throw new BoatError(400,'The original Pi action identity is required.');
  return [`k=${key}; a="${'${HOME:-/tmp}'}/.cache/kada-once"`,'mkdir -p "$a" 2>/dev/null || exit 76','if ! mkdir "$a/$k" 2>/dev/null; then if [ -d "$a/$k" ]; then echo kada-once-taken; exit 75; fi; exit 76; fi',command].join('\n');
}
export function boatDesktopCommand(name:string,input:unknown):{name:Name;args:Record<string,unknown>;command?:string}{
  if(!Object.hasOwn(schemas,name))throw new BoatError(400,'Choose an advertised original cloud desktop tool.');
  const parsed=schemas[name as Name].safeParse(input);if(!parsed.success)throw new BoatError(400,'The cloud desktop arguments do not match this original tool.');
  const a=parsed.data as Record<string,unknown>,mouse=`xdotool mousemove --sync ${a.x} ${a.y}`;let command:string|undefined;
  switch(name){
    case 'get_screen_size':command='xdotool getdisplaygeometry';break;
    case 'click':command=`${mouse} click --repeat ${a.count??1} --delay 100 ${mouseButtons[String(a.button??'left')]}`;break;
    case 'move':command=mouse;break;
    case 'drag':command=`${mouse} mousedown 1 mousemove --sync ${a.to_x} ${a.to_y} mouseup 1`;break;
    case 'type_text':command=`printf %s ${quote(Buffer.from(String(a.text)).toString('base64'))} | base64 -d | xclip -selection clipboard && xdotool key --clearmodifiers ctrl+v`;break;
    case 'key_press':command=`xdotool key --clearmodifiers ${quote(String(a.key))}`;break;
    case 'scroll':command=`${mouse} click --repeat ${a.amount??3} --delay 80 ${scrollButtons[String(a.direction)]}`;break;
    case 'open_url':command=`nohup xdg-open ${quote(String(a.url))} >/dev/null 2>&1 </dev/null &`;break;
  }
  return {name:name as Name,args:a,...(command?{command}:{})};
}
const outcome=z.object({exitCode:z.number().int().nullable(),stdout:z.string().max(262144),stderr:z.string().max(262144),timedOut:z.boolean().optional()});
async function run(client:CloudProvider,id:string,command:string,signal:AbortSignal){const raw=await client.request('/sandboxes/'+id+'/commands',{method:'POST',body:JSON.stringify({command:isolatedRemoteCommand(command)})},signal),result=outcome.safeParse(raw);if(!result.success)throw new BoatError(502,'The original cloud command answer is unknown. Observe the same desktop before any new action.',true);return result.data;}
export async function runBoatDesktopTool(client:CloudProvider,id:string,name:string,input:unknown,actionId:string,signal:AbortSignal):Promise<CallToolResult>{
  if(!/^[a-f0-9]{64}$/.test(actionId))throw new BoatError(400,'The original Pi desktop action identity is required.');
  const plan=boatDesktopCommand(name,input);signal.throwIfAborted();
  if(plan.name==='screenshot'){
    const path='/tmp/kada-desktop-frame.jpg',result=await run(client,id,panelShotCommand(path),signal);
    if(result.exitCode!==0||result.timedOut||!result.stdout.includes('captured'))throw new BoatError(502,'The original cloud computer could not capture its screen.');
    const raw=await client.request('/sandboxes/'+id+'/files?path='+encodeURIComponent(path)+'&encoding=base64',{},signal,12*1024*1024),file=z.object({content:z.string().min(4).max(11184812)}).safeParse(raw);
    if(!file.success||file.data.content.length%4!==0||!/^[A-Za-z0-9+/]*={0,2}$/.test(file.data.content))throw new BoatError(502,'The original cloud screenshot is invalid.');
    const bytes=Buffer.from(file.data.content,'base64');if(bytes.length>8*1024*1024||bytes[0]!==255||bytes[1]!==216||bytes[2]!==255)throw new BoatError(502,'The original cloud screenshot is not a bounded JPEG frame.');
    return {content:[{type:'image',mimeType:'image/jpeg',data:file.data.content}]};
  }
  const observation=plan.name==='get_screen_size',result=await run(client,id,observation?plan.command!:onceDesktopCommand(actionId,plan.command!),signal);
  if(!observation&&(result.exitCode===75&&result.stdout.includes('kada-once-taken')||result.timedOut||result.exitCode===null))throw new BoatError(409,'This original desktop action may already have run. It was not repeated; take a fresh screenshot before deciding what to do next.',true);
  if(result.exitCode!==0)throw new BoatError(502,'The original cloud desktop command did not complete. Observe the desktop before continuing.',!observation);
  return {content:[{type:'text',text:plan.name==='open_url'?'Browser launch requested. Loading is not confirmed; take a fresh screenshot.':observation?result.stdout:'The original cloud desktop action returned. Observe the screen to confirm its visible effect.'}]};
}
