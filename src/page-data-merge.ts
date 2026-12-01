// Native JSON adaptation of Rakazo fixed page version/CAS and explicit conflict choice boundaries.
// Upstream has no arbitrary page-data three-way merge algorithm. Source: third_party/Rakazo/PAGE-MERGE-SOURCES.json.
export type PageJson=null|boolean|number|string|PageJson[]|{[key:string]:PageJson};
export type PageDataChoice={path:string;choose:'local'|'remote'};
export type PageDataSide={exists:false}|{exists:true;value:PageJson};
export type PageDataConflict={path:string;base:PageDataSide;local:PageDataSide;remote:PageDataSide};
export function mergePageData(base:PageJson,local:PageJson,remote:PageJson,choices:readonly PageDataChoice[]=[]):{conflicts:PageDataConflict[];unresolved:PageDataConflict[];value?:PageJson}{
  const missing=Symbol('missing'),conflicts:PageDataConflict[]=[],used=new Set<string>(),selected=new Map<string,'local'|'remote'>();let visits=0;
  for(const choice of choices){if(!choice||typeof choice.path!=='string'||choice.path.length>8192||!['local','remote'].includes(choice.choose)||selected.has(choice.path))throw new Error('Choose each original conflict path once.');selected.set(choice.path,choice.choose);}
  type Value=PageJson|typeof missing;
  const object=(value:Value):value is {[key:string]:PageJson}=>value!==missing&&value!==null&&typeof value==='object'&&!Array.isArray(value);
  function equal(a:Value,b:Value,depth=0):boolean{
    if(++visits>50000||depth>64)throw new Error('Page data merge exceeds its JSON depth or field limit.');
    if(a===b)return true;if(a===missing||b===missing||a===null||b===null||typeof a!=='object'||typeof b!=='object')return false;
    if(Array.isArray(a)||Array.isArray(b))return Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((value,index)=>equal(value,b[index]!,depth+1));
    const keys=Object.keys(a);return keys.length===Object.keys(b).length&&keys.every(key=>Object.hasOwn(b,key)&&equal(a[key]!,b[key]!,depth+1));
  }
  const side=(value:Value):PageDataSide=>value===missing?{exists:false}:{exists:true,value};
  function visit(original:Value,draft:Value,current:Value,path:string,depth:number):Value{
    if(++visits>50000||depth>64||path.length>8192)throw new Error('Page data merge exceeds its JSON depth, path or field limit.');
    if(equal(draft,current))return draft;if(equal(original,draft))return current;if(equal(original,current))return draft;
    if((object(original)||original===missing)&&object(draft)&&object(current)){
      const baseObject=original===missing?{}:original;
      const entries:[string,PageJson][]=[];
      for(const key of [...new Set([...Object.keys(baseObject),...Object.keys(draft),...Object.keys(current)])].sort()){
        const value=visit(Object.hasOwn(baseObject,key)?baseObject[key]!:missing,Object.hasOwn(draft,key)?draft[key]!:missing,Object.hasOwn(current,key)?current[key]!:missing,path+'/'+key.replace(/~/g,'~0').replace(/\//g,'~1'),depth+1);if(value!==missing)entries.push([key,value]);
      }
      return Object.fromEntries(entries);
    }
    if(conflicts.length>=1024)throw new Error('Page data merge exceeds 1024 explicit conflict paths.');
    const conflict={path,base:side(original),local:side(draft),remote:side(current)};conflicts.push(conflict);
    const choice=selected.get(path);if(choice){used.add(path);return choice==='local'?draft:current;}return current;
  }
  const value=visit(base,local,remote,'',0);if([...selected.keys()].some(path=>!used.has(path)))throw new Error('A selected conflict path no longer belongs to this original merge.');
  const unresolved=conflicts.filter(conflict=>!used.has(conflict.path));return {conflicts,unresolved,...(!unresolved.length&&value!==missing?{value}:{})};
}

/** Same scoped read/refetch and refusal lifecycle as original follow-stream; no new service or write loop. */
export function followPageCollaboration<T extends {stamp:string}>(read:()=>Promise<T>,onValue:(value:T)=>void,onRefused?:(error:unknown)=>void,isVisible:()=>boolean=()=>true):()=>void{
  let active=true,lastStamp:string|undefined,failures=0,cancelWait:(()=>void)|undefined;
  void(async()=>{while(active){let delay=2500,value:T|undefined;try{if(isVisible()){value=await read();failures=0;}}catch(error){if(!active)return;const status=error&&typeof error==='object'&&'status'in error&&typeof error.status==='number'?error.status:0;if(status&&status!==408&&status!==429&&status<500){onRefused?.(error);return;}delay=Math.min(15000,1000*2**Math.min(failures++,4));}if(!active)return;if(value&&value.stamp!==lastStamp){lastStamp=value.stamp;try{onValue(value);}catch(error){onRefused?.(error);return;}}if(!active)return;await new Promise<void>(resolve=>{const timer=setTimeout(resolve,delay);cancelWait=()=>{clearTimeout(timer);resolve();};});cancelWait=undefined;}})();
  return()=>{active=false;cancelWait?.();};
}
