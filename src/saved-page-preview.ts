import { SavedPageError,SavedPages,type PageActor } from './saved-pages.js';
import type { createPagePreviews } from './page-preview.js';

export type PageAccess=<T>(work:(actor:PageActor)=>Promise<T>)=>Promise<T>;
/** Same immutable source, with the current native pairing/policy gate held for every data operation. */
export async function savedPagePreview(pages:SavedPages,previews:ReturnType<typeof createPagePreviews>,id:string,actor:PageActor,workspace?:string,version?:number,access?:PageAccess){
  const source=await pages.readFor(id,actor,version,workspace),binding=await pages.dataBinding(id,actor,source.version,workspace);
  const authorized:PageAccess=access??(work=>work(actor));
  const available=async()=>{
    try{return await authorized(async current=>{
      const stored=await pages.readFor(id,current,source.version,workspace);
      if(stored.sha256!==source.sha256)return false;
      const info=await pages.view(id,current,workspace);
      if(actor.kind==='link'&&info.currentVersion!==source.version)return false;
      if(binding){const latest=await pages.dataBinding(id,current,source.version,workspace);if(!latest||latest.generation!==binding.generation)return false;}
      return true;
    });}catch(error){if(error instanceof SavedPageError||error&&typeof error==='object'&&'status'in error)return false;throw error;}
  };
  return previews.issueSource(source.title,source.source,source.kind==='jsx',available,binding?{
    writable:binding.writable,
    read:()=>authorized(current=>pages.readData(id,source.version,binding.generation,current,workspace)),
    write:input=>authorized(current=>pages.writeData(id,source.version,binding.generation,current,input,workspace)),
  }:undefined);
}
