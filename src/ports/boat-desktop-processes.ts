// Original detached command/status protocol, bounded UTF-16 tails and original-machine handles:
// OpenMausBot@3aec210054cdbafec0701100796335f0de1a5b8e server/cloud-computer-background.ts and boat-command.ts (Apache-2.0).
import { setTimeout as delay } from 'node:timers/promises';
import { BoatError } from './boat-provider.js';
import type { CloudProvider } from './cloud-provider.js';
import { E2BError } from './e2b-provider.js';
import { isolatedRemoteCommand,onceDesktopCommand } from './boat-desktop-commands.js';
import { boatCommandResultSchema,type BoatCommand,type SaveBoatWork } from './boat-desktop-work.js';
import { redactCredentials } from '../util.js';

function tail(value:string,chars:number){const clean=redactCredentials(value),kept=clean.slice(-chars),first=kept.charCodeAt(0);return {text:first>=0xdc00&&first<=0xdfff?kept.slice(1):kept,cut:value.length>chars||clean.length>chars};}
function observed(row:BoatCommand,raw:unknown){const parsed=boatCommandResultSchema.safeParse(raw);if(!parsed.success)throw new BoatError(502,'The original command status is unreadable; its result remains unconfirmed.');const body=parsed.data;
  if(!body.running&&body.status!=='lost'&&!Number.isInteger(body.exitCode))throw new BoatError(502,'The original command did not provide its exit code.');
  const stdout=tail(body.stdout,4000),stderr=tail(body.stderr,2000);row.state=body.running?'running':body.status==='lost'?'lost':'finished';row.updatedAt=Date.now();row.result={exitCode:body.running?null:body.exitCode??null,stdout:stdout.text,stderr:stderr.text,outputCut:stdout.cut||stderr.cut||body.stdoutTruncated===true||body.stderrTruncated===true,observedAt:row.updatedAt,...(body.signal?{signal:body.signal}:{}),...(body.oomKilled===true?{outOfMemory:true}:{})};delete row.error;
}
export async function startBoatCommand(client:CloudProvider,id:string,row:BoatCommand,command:string,signal:AbortSignal,save:SaveBoatWork){
  try{const raw=await client.request('/sandboxes/'+id+'/commands',{method:'POST',body:JSON.stringify({command:isolatedRemoteCommand(onceDesktopCommand(row.id,command)),detached:true})},signal),value=raw&&typeof raw==='object'?raw as Record<string,unknown>:{};
    if(Number.isSafeInteger(value.processId)&&Number(value.processId)>0){row.processId=Number(value.processId);row.state='running';row.updatedAt=Date.now();delete row.error;await save();return;}
    if(value.exitCode===75&&typeof value.stdout==='string'&&value.stdout.includes('kada-once-taken'))throw new BoatError(409,'This original command was already claimed; no duplicate was run. Its original result remains unconfirmed.',true);
    if(Number.isInteger(value.exitCode)&&value.timedOut!==true){observed(row,{...value,running:false});await save();return;}
    throw new BoatError(502,'The command may have started but its original process identity was not returned.',true);
  }catch(error){if(error instanceof E2BError&&error.processId)row.processId=error.processId;row.state=error instanceof BoatError&&!error.uncertain&&error.status<500?'refused':'unknown';row.updatedAt=Date.now();row.error=error instanceof BoatError?error.message:'The original command start answer is unknown; it was not repeated.';await save();}
}
export async function readBoatCommand(client:CloudProvider,id:string,row:BoatCommand,waitSeconds:number,signal:AbortSignal,save:SaveBoatWork){
  if(!row.processId||row.state==='finished'||row.state==='lost'||row.state==='refused')return;
  const until=Date.now()+Math.min(waitSeconds,60)*1000;
  for(;;){
    signal.throwIfAborted();
    try{const raw=await client.request('/sandboxes/'+id+'/commands/'+row.processId+'?tailBytes=12000',{},signal),body=raw&&typeof raw==='object'?raw as Record<string,unknown>:{};
      if(body.known===false){row.state='lost';row.updatedAt=Date.now();row.error='The original cloud computer lost this process; no replacement command was started.';await save();return;}
      observed(row,raw);await save();
    }catch(error){row.updatedAt=Date.now();if(error instanceof BoatError&&error.status===404){row.state='lost';row.error='The original cloud computer no longer knows this process; its exit code is unknown.';}else{row.state='unknown';row.error='No newer command result was confirmed. Any saved output is only the last observed result; read this same process again.';}await save();return;}
    if(row.state!=='running'||Date.now()>=until)return;
    await delay(Math.min(2000,Math.max(1,until-Date.now())),undefined,{signal});
  }
}
