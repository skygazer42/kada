import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { z } from 'zod';
import type { ComputerConfig } from './config.js';
import type { ComputerBridge } from './computer.js';
import { atomicJson,readJson,SerialQueue } from './util.js';

// Preserve the original Pi bridge's manual hold; Windows-MCP still owns actual input consent/control.
// Source/lifecycle mapping: third_party/WindowsMCP/SOURCES.json.
const holdSchema=z.object({version:z.literal(1),driver:z.string().regex(/^[a-f0-9]{64}$/),mode:z.enum(['agent','user']),owner:z.string().max(8192).optional()}).strict();
export async function attachWindowsDesktopHold(dataDir:string,config:ComputerConfig,bridge:ComputerBridge){
  if(!config.desktop)return;
  const driver=bridge.browserKey(),session=bridge.browserSession();if(!driver||!session)throw new Error('The original Windows desktop must identify its fixed driver and session before saving manual control.');
  const id=createHash('sha256').update(session).digest('hex'),path=join(dataDir,'desktop-holds',id+'.json'),changes=new SerialQueue();
  async function read(){const raw=await readJson<unknown>(path).catch(error=>{if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;});if(raw===undefined)return;const result=holdSchema.safeParse(raw);if(!result.success)throw new Error('The original desktop manual-control record is invalid; preserve and restore it.');return result.data;}
  const original=await read();
  if(original?.mode==='user')bridge.restoreUserControl(original.owner);
  bridge.persistControl({take:owner=>changes.run(async()=>{const old=await read();if(old?.mode==='user'&&old.driver!==driver)throw new Error('Restore the exact original driver before changing this retained desktop hold.');await atomicJson(path,{version:1,driver,mode:'user',...(owner?{owner}:{})});}),returned:owner=>changes.run(async()=>{const old=await read();if(old?.mode==='user'&&(old.driver!==driver||old.owner!==owner))throw new Error('Only the original driver and manual-control holder can return this desktop.');await atomicJson(path,{version:1,driver,mode:'agent'});})});
}
