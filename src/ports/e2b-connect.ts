// Adapted from Connect Authors connect-es@b1df1ff6ba45f1d18be7e65ba35376920f265eb7 (Apache-2.0).
// Original envelope.ts/end-stream.ts and license: third_party/E2BDesktop/source/connectrpc/.
export class E2BConnectError extends Error {
  constructor(readonly code:string){super('The original E2B process stream did not complete.');}
}

export function e2bConnectEnvelope(value:unknown){
  const data=Buffer.from(JSON.stringify(value)),frame=Buffer.allocUnsafe(data.length+5);
  frame[0]=0;frame.writeUInt32BE(data.length,1);frame.set(data,5);return frame;
}

/** Connect JSON uses five-byte envelopes, including a required, distinct end-stream envelope. */
export async function* readE2BConnect(stream:ReadableStream<Uint8Array>,maxFrameBytes=2*1024*1024):AsyncGenerator<Record<string,unknown>>{
  const reader=stream.getReader();let pending=Buffer.alloc(0),ended=false;
  try{
    for(;;){
      const part=await reader.read();if(part.done)break;
      pending=Buffer.concat([pending,part.value]);
      while(pending.length>=5){
        const flags=pending[0]!,length=pending.readUInt32BE(1);
        if(length>maxFrameBytes||flags!==0&&flags!==2)throw new E2BConnectError('invalid_envelope');
        if(pending.length<5+length)break;
        let value:unknown;try{value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(pending.subarray(5,5+length)));}catch{throw new E2BConnectError('invalid_json');}
        pending=pending.subarray(5+length);
        if(!value||typeof value!=='object'||Array.isArray(value)||ended)throw new E2BConnectError('invalid_envelope');
        const body=value as Record<string,unknown>;
        if(flags===2){
          ended=true;
          if(body.error!==undefined&&body.error!==null){const error=body.error as Record<string,unknown>;throw new E2BConnectError(typeof error.code==='string'?error.code:'unknown');}
        }else yield body;
      }
    }
    if(pending.length||!ended)throw new E2BConnectError('incomplete_stream');
  }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
