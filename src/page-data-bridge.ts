// Narrow Kada data adapter: original Rakazo iframe/postMessage and versioned board persistence concepts.
// Source boundary: third_party/Rakazo/SAVED-PAGE-SOURCES.json. No network or tool bridge in the iframe.
export type PageDataBinding={writable:boolean;read():Promise<unknown>;write(input:unknown):Promise<unknown>};
export function pageDataClientScript(bridge:string,writable:boolean){return '<script>'+String.raw`
(()=>{
  const bridge=BRIDGE_VALUE,writable=WRITABLE_VALUE,pending=new Map();let sequence=0;
  addEventListener('message',event=>{
    if(event.source!==parent||!event.data||event.data.type!=='kada-page-data:reply'||event.data.bridge!==bridge)return;
    const item=pending.get(event.data.id);if(!item)return;pending.delete(event.data.id);clearTimeout(item.timer);
    if(event.data.error)item.reject(new Error(event.data.error));else item.resolve(event.data.value);
  });
  const request=(operation,input)=>new Promise((resolve,reject)=>{
    if(pending.size>=8){reject(new Error('Too many pending page-data requests.'));return;}
    const id=String(++sequence),timer=setTimeout(()=>{pending.delete(id);reject(new Error('Page data request expired. Reopen this page.'));},30000);
    pending.set(id,{resolve,reject,timer});parent.postMessage({type:'kada-page-data:request',bridge,id,operation,input},'*');
  });
  Object.defineProperty(globalThis,'kadaPageData',{value:Object.freeze({writable,read:()=>request('read'),write:(revision,value,requestId)=>{
    if(!writable)return Promise.reject(new Error('This page has read-only data access.'));
    return request('write',{revision,value,requestId:requestId||crypto.randomUUID()});
  }}),writable:false,configurable:false});
})();
`.replace('BRIDGE_VALUE',JSON.stringify(bridge)).replace('WRITABLE_VALUE',JSON.stringify(writable))+'</script>';}

export function pageDataHostScript(bridge:string,path:string){return String.raw`
(()=>{
  const bridge=BRIDGE_VALUE,path=PATH_VALUE,frame=document.querySelector('iframe'),pending=new Set();
  addEventListener('message',async event=>{
    const value=event.data;if(event.source!==frame.contentWindow||!value||value.type!=='kada-page-data:request'||value.bridge!==bridge||typeof value.id!=='string'||!/^\d{1,12}$/.test(value.id)||!['read','write'].includes(value.operation))return;
    const reply=body=>{if(frame.contentWindow===event.source)event.source.postMessage({type:'kada-page-data:reply',bridge,id:value.id,...body},'*');};
    if(pending.size>=8||pending.has(value.id)){reply({error:'Too many pending page data requests.'});return;}
    pending.add(value.id);
    try{
      const input=value.operation==='write'?JSON.stringify(value.input):undefined;
      if(input&&new TextEncoder().encode(input).length>280000)throw new Error('Page data exceeds its size limit.');
      const response=await fetch(path,{method:value.operation==='write'?'POST':'GET',headers:{'Content-Type':'application/json'},...(input===undefined?{}:{body:input}),signal:AbortSignal.timeout(25000)}),body=await response.json();
      if(!response.ok)throw new Error(body.error||'Page data is unavailable.');reply({value:body});
    }catch(error){reply({error:error instanceof Error?error.message:'Page data is unavailable.'});}
    finally{pending.delete(value.id);}
  });
})();
`.replace('BRIDGE_VALUE',JSON.stringify(bridge)).replace('PATH_VALUE',JSON.stringify(path));}
