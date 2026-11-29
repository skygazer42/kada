import { createHash } from 'node:crypto';

export function stableJson(value:unknown):string {
  return JSON.stringify(value,(_key,item)=>item&&typeof item==='object'&&!Array.isArray(item)
    ?Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item);
}
export class ChangeFingerprintError extends Error {}

export function changeFingerprint(text:string,track?:string[]) {
  const digest=(value:string)=>({sha256:createHash('sha256').update(value).digest('hex')});
  let data:unknown;
  try{data=JSON.parse(text);}catch{if(track)throw new ChangeFingerprintError('Tracked fields require a JSON response.');return digest(text);}
  const pending=[{value:data,depth:0}],items=new Map<string,string[]>();
  while(pending.length){
    const {value,depth}=pending.pop()!;
    if(typeof value==='number'&&!Number.isFinite(value))throw new ChangeFingerprintError('JSON requires finite numbers.');
    if(!value||typeof value!=='object')continue;
    if(depth>64)throw new ChangeFingerprintError('JSON exceeds 64 levels of nesting.');
    if(track&&!Array.isArray(value)){
      const record=value as Record<string,unknown>,id=Object.hasOwn(record,track[0]!)?record[track[0]!]:undefined;
      if(typeof id==='string'||typeof id==='number'){
        const key=JSON.stringify(id),fields=items.get(key)??[];
        fields.push(stableJson(track.slice(1).map(field=>Object.hasOwn(record,field)?record[field]:null)));items.set(key,fields);
      }
    }
    for(const child of Object.values(value))pending.push({value:child,depth:depth+1});
  }
  return digest(stableJson(track?Object.fromEntries([...items].map(([id,values])=>[id,values.sort()])):data));
}
