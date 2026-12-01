import type { IncomingMessage } from 'node:http';
import type { CalendarWatchProfile } from './ports/google-calendar-watch.js';
import { CalendarWatchError } from './ports/google-calendar-watch.js';
import { calendarNotificationSchema,type CalendarWatches } from './calendar-watches.js';

// Google Calendar Channel.token/resourceId notification contract, not Gmail Pub/Sub OIDC.
// Official fixed Channel/events.watch methods: third_party/GoogleApis/CALENDAR-WATCH-SOURCES.json.
export async function calendarWatchWebhook(request:IncomingMessage,path:string,profiles:readonly CalendarWatchProfile[],registry:Pick<CalendarWatches,'receive'>):Promise<{status:number;data:Record<string,unknown>}|undefined>{
  if(!path.startsWith('/hooks/calendar/'))return;
  try{
    const match=/^\/hooks\/calendar\/([a-z][a-z0-9-]{0,47})$/.exec(path),profile=match?profiles.find(row=>row.id===match[1]):undefined;
    if(!profile||request.headers.host!==new URL(profile.callbackOrigin).host)throw new CalendarWatchError(404,'The original calendar callback is unavailable.');
    if(request.method!=='POST')throw new CalendarWatchError(400,'Use POST for the original calendar notification.');
    if(request.headers['content-encoding']&&request.headers['content-encoding']!=='identity'||Number(request.headers['content-length'])>16384)throw new CalendarWatchError(400,'Calendar notifications require an uncompressed bounded body.');
    const notification=calendarNotificationSchema.safeParse({channelId:request.headers['x-goog-channel-id'],resourceId:request.headers['x-goog-resource-id'],token:request.headers['x-goog-channel-token'],number:request.headers['x-goog-message-number'],state:request.headers['x-goog-resource-state']});
    if(!notification.success)throw new CalendarWatchError(400,'Provide the original calendar channel notification headers.');
    let bytes=0;for await(const part of request.iterator({destroyOnReturn:false}) as AsyncIterable<Buffer>){bytes+=part.length;if(bytes>16384){request.resume();throw new CalendarWatchError(400,'The calendar notification body exceeds its limit.');}}
    const accepted=await registry.receive(profile.id,notification.data);return {status:200,data:{received:true,accepted:accepted.accepted}};
  }catch(error){request.resume();if(error instanceof CalendarWatchError&&[400,401,404,409].includes(error.status))return {status:error.status,data:{error:error.message}};return {status:503,data:{error:'The original calendar delta admission is not confirmed. Retry the same channel notification.'}};}
}
