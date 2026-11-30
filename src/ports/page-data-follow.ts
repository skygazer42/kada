// Rakazo@e64d73292179c16b29e4282b4ce6255e6e05d8be follow-stream.ts/board-live.ts change-and-refetch lifecycle.
// Apache-2.0; fixed originals: third_party/Rakazo/SAVED-PAGE-SOURCES.json.
// Native page-scoped reads replace upstream fanout; there is no new event service or write replay.
export function followPageData<T extends {revision:number}>(read:()=>Promise<T>,onValue:(value:T)=>void,onRefused?:(error:unknown)=>void):()=>void{
  let active=true,lastRevision:number|undefined,failures=0,cancelWait:(()=>void)|undefined;
  void (async()=>{
    while(active){
      let delay=1500,value:T|undefined;
      try{value=await read();failures=0;}
      catch(error){
        if(!active)return;const status=error&&typeof error==='object'&&'status'in error&&typeof error.status==='number'?error.status:0;
        if(status&&status!==408&&status!==429&&status<500){onRefused?.(error);return;}
        delay=Math.min(15000,1000*2**Math.min(failures++,4));
      }
      if(!active)return;
      if(value&&value.revision!==lastRevision){lastRevision=value.revision;try{onValue(value);}catch(error){onRefused?.(error);return;}}
      if(!active)return;
      await new Promise<void>(resolve=>{const timer=setTimeout(resolve,delay);cancelWait=()=>{clearTimeout(timer);resolve();};});cancelWait=undefined;
    }
  })();
  return ()=>{active=false;cancelWait?.();};
}
