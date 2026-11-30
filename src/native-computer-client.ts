// Codync@9dae3e2bec9b91a4a42f85a943eb3983f95d0503 Handshake/Frames and signed relay channel adapted to Node ws.
// Source/license: third_party/Codync/NATIVE-COMPUTER-SOURCES.json. This module transports one original portal request.
import { createPrivateKey, createPublicKey, randomBytes, sign } from 'node:crypto';
import { WebSocket } from 'ws';
import { nativeClientHandshake, rawPublic, type NativeFrames } from './ports/relay/channel.js';
import { publicAuthority, sigCanonical } from './ports/relay/sig.js';

export type NativeComputerRoute={kind:'direct'|'relay';origin:string};
export type NativeComputerTarget={id:string;signKey:string};
export type NativePortalInput={method:'GET'|'POST';path:string;token:string;headers:Record<string,string>;body?:string};
export class NativeComputerCallError extends Error{
  constructor(readonly status:number,message:string,readonly sent=false,readonly authenticated=false,readonly kind:'transport'|'binding'|'protocol'='transport'){super(message);}
}

/** An address is only a hint until the original host signs this connection's fresh transcript. */
export async function nativeComputerRequest(target:NativeComputerTarget,privateKey:string,route:NativeComputerRoute,input:NativePortalInput,signal:AbortSignal,admit?:()=>boolean):Promise<unknown>{
  const signing=createPrivateKey(privateKey),deviceKey=rawPublic(createPublicKey(signing)).toString('base64url');
  const handshake=nativeClientHandshake(signing,target.id,target.signKey),url=new URL(route.kind==='direct'?'/native/channel':'/v1/relay/device/'+target.id+'?v=1',route.origin);
  const headers:Record<string,string>={};
  if(route.kind==='relay'){
    const timestamp=Date.now(),nonce=randomBytes(16).toString('base64url'),canonical=await sigCanonical('GET',publicAuthority(route.origin),url.pathname+url.search,timestamp,nonce,Buffer.alloc(0));
    headers['Codync-Sig']='v=1,kid='+deviceKey+',ts='+timestamp+',nonce='+nonce+',sig='+sign(null,Buffer.from(canonical),signing).toString('base64url');
  }else headers.Origin=route.origin;
  url.protocol=url.protocol==='https:'?'wss:':'ws:';
  signal.throwIfAborted();
  return new Promise((resolve,reject)=>{
    const socket=new WebSocket(url,{headers,maxPayload:1024*1024,perMessageDeflate:false,followRedirects:false,handshakeTimeout:10000});
    let frames:NativeFrames|undefined,authenticated=false,sent=false,settled=false,helloSent=false,ping:ReturnType<typeof setInterval>|undefined;
    const timeout=setTimeout(()=>fail(503,'The original native computer handshake timed out.'),10000);timeout.unref();
    const aborted=()=>fail(503,'The original native request was interrupted. Its action may already have been accepted.');
    function finish(error?:NativeComputerCallError,value?:unknown){
      if(settled)return;settled=true;clearTimeout(timeout);if(ping)clearInterval(ping);signal.removeEventListener('abort',aborted);
      if(socket.readyState===WebSocket.OPEN)socket.close(1000);else socket.terminate();
      if(error)reject(error);else resolve(value);
    }
    function fail(status:number,message:string,kind:'transport'|'binding'|'protocol'='transport'){finish(new NativeComputerCallError(status,message,sent,authenticated,kind));}
    function sendHello(){if(helloSent||socket.readyState!==WebSocket.OPEN)return;helloSent=true;socket.send(JSON.stringify(handshake.hello));}
    signal.addEventListener('abort',aborted,{once:true});if(signal.aborted){aborted();return;}
    socket.on('open',()=>{
      if(route.kind==='direct')sendHello();
      ping=setInterval(()=>{if(socket.readyState===WebSocket.OPEN)socket.send('{"t":"ping"}');},30000);ping.unref();
    });
    socket.on('message',raw=>{
      if(settled)return;
      try{
        const message=JSON.parse(raw.toString()) as Record<string,unknown>;
        if(!message||typeof message!=='object'||Array.isArray(message))throw new Error('Malformed frame.');
        if(!frames){
          if(message.t==='presence'){if(message.online===false){fail(503,'The original computer is offline.');return;}if(message.online===true)sendHello();return;}
          if(message.t==='reject'){fail(403,'The original relay refused this device.','binding');return;}
          frames=handshake.finish(message);authenticated=true;clearTimeout(timeout);
          if(admit&&!admit()){fail(499,'Another authenticated route already owns this original request.');return;}
          const request={t:'req',id:1,method:'portal',params:input},sealed=frames.seal(request);
          if(socket.readyState!==WebSocket.OPEN){fail(503,'The original native channel closed before sending.');return;}
          sent=true;for(const frame of sealed)socket.send(JSON.stringify(frame));return;
        }
        if(message.t==='ping'||message.t==='pong'||message.t==='presence')return;
        const opened=frames.open(message);if(opened===undefined)return;
        if(!opened||typeof opened!=='object'||Array.isArray(opened))throw new Error('Malformed response.');
        const reply=opened as {t?:unknown;id?:unknown;result?:unknown;error?:unknown};
        if(reply.t!=='res'||reply.id!==1)throw new Error('The original native request identity changed.');
        if(reply.error){const error=reply.error as {status?:unknown};const status=Number.isInteger(error.status)?Number(error.status):502;
          fail(status,'The original computer refused its portal request.',status>=400&&status<500?'binding':'transport');return;}
        finish(undefined,reply.result);
      }catch{fail(502,authenticated?'The authenticated native response is invalid.':'The native address did not prove the pinned computer identity.','protocol');}
    });
    socket.on('close',()=>{if(!settled)fail(503,'The original native channel closed; preserve its original request.');});
    socket.on('error',()=>{if(!settled)fail(503,'The original native route is unavailable.');});
  });
}
