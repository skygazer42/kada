import type { LocalRuntime } from './runtime.js';
import { createHash } from 'node:crypto';
import type { RemoteDevice } from './remote.js';
import type { PushEvent } from './remote-push.js';
import { RoomError } from './assistant-rooms.js';
import { workflowEditorScope } from './native-workflow-editors.js';

// Codync's opaque return target on the existing paired push cursor; state comes from original Pi turns.
export async function nativeWorkflowAlerts(runtime:LocalRuntime,device:RemoteDevice,since:number,cursors:Record<string,number>){
  const events:PushEvent[]=[];
  for(const grant of device.sharedWorkflowRunners??[]){
    try{
      await workflowEditorScope(runtime,device,grant.roomId,grant.grantId,'runner');
      for(const row of await runtime.workflowNativeRuns(grant.roomId,since)){
        const taskId='workflow:'+grant.grantId+':'+row.turnId;
        if(row.roomRevision!==grant.revision||!['waiting_user','answered','unanswered','interrupted','budget_limited','failed'].includes(row.status)||row.sequence<=(cursors[taskId]??0))continue;
        const pairingId=createHash('sha256').update('kada:browser-pairing:'+device.tokenHash).digest('hex');
        events.push({taskId,conversationId:'workflow:'+pairingId+':'+grant.roomId+':'+grant.grantId+':'+row.turnId,sequence:row.sequence});
      }
    }catch(error){if(error instanceof RoomError&&[403,404,409].includes(error.status)||(error as NodeJS.ErrnoException).code==='ENOENT')continue;throw error;}
  }
  return events.sort((a,b)=>a.sequence-b.sequence);
}
