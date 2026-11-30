// Codync@9dae3e2bec9b91a4a42f85a943eb3983f95d0503 crypto.rs/channel.rs adapted to Node crypto.
// The original protocol labels, handshake and consecutive frame counters are retained.
import { createCipheriv,createDecipheriv,createHash,createHmac,createPublicKey,diffieHellman,generateKeyPairSync,randomBytes,sign,verify,type KeyObject } from 'node:crypto';

const label=(value:string)=>Buffer.from(value,'utf8');
const sha=(...parts:Buffer[])=>{const hash=createHash('sha256');for(const part of parts)hash.update(part);return hash.digest();};
export function rawPublic(key:KeyObject){return key.export({format:'der',type:'spki'}).subarray(-32);}
function publicKey(raw:Buffer,kind:'ed25519'|'x25519'){
  if(raw.length!==32)throw new Error('Invalid native device key.');
  return createPublicKey({format:'der',type:'spki',key:Buffer.concat([Buffer.from(kind==='ed25519'?'302a300506032b6570032100':'302a300506032b656e032100','hex'),raw])});
}
export function decode(value:unknown,length?:number){
  if(typeof value!=='string'||!/^[A-Za-z0-9_-]+$/.test(value))throw new Error('Malformed encrypted channel field.');
  const bytes=Buffer.from(value,'base64url');if(bytes.toString('base64url')!==value||length!==undefined&&bytes.length!==length)throw new Error('Malformed encrypted channel bytes.');return bytes;
}
export function computerId(signing:KeyObject){return sha(rawPublic(createPublicKey(signing))).subarray(0,16).toString('base64url');}
export function verifyDevice(key:string,message:Buffer,signature:string){return verify(null,message,publicKey(decode(key,32),'ed25519'),decode(signature,64));}
function expand(key:Buffer,info:string){return createHmac('sha256',key).update(info).update(Buffer.from([1])).digest();}
function nonce(counter:number){const value=Buffer.alloc(12);value.writeBigUInt64BE(BigInt(counter),4);return value;}
function aad(counter:number){const value=Buffer.alloc(8);value.writeBigUInt64BE(BigInt(counter));return Buffer.concat([label('codync/frame/v1'),value]);}
export class NativeFrames{
  private sending=0;
  private receiving=0;
  private parts:Buffer[]=[];
  private bytes=0;
  constructor(private sendKey:Buffer,private receiveKey:Buffer,private limits={send:40*1024*1024,receive:8*1024*1024}){}
  seal(value:unknown){
    const bytes=Buffer.from(JSON.stringify(value));if(bytes.length>this.limits.send)throw new Error('Native message exceeds its frame limit.');
    const frames:{t:'f';c:number;d:string}[]=[];
    for(let offset=0;offset<bytes.length||offset===0;offset+=256*1024){
      if(this.sending>=2**32)throw new Error('Native channel must be rekeyed.');
      const chunk=bytes.subarray(offset,offset+256*1024),final=offset+chunk.length>=bytes.length,c=this.sending++;
      const cipher=createCipheriv('chacha20-poly1305',this.sendKey,nonce(c),{authTagLength:16});cipher.setAAD(aad(c));
      const content=Buffer.concat([cipher.update(Buffer.concat([Buffer.from([final?0:1]),chunk])),cipher.final(),cipher.getAuthTag()]);
      frames.push({t:'f',c,d:content.toString('base64url')});
    }
    return frames;
  }
  open(frame:Record<string,unknown>):unknown|undefined{
    if(frame.t!=='f'||frame.c!==this.receiving||this.receiving>=2**32)throw new Error('Native channel counter changed.');
    const content=decode(frame.d);if(content.length<17||content.length>256*1024+17)throw new Error('Invalid native frame size.');
    const cipher=createDecipheriv('chacha20-poly1305',this.receiveKey,nonce(this.receiving++),{authTagLength:16});cipher.setAAD(aad(Number(frame.c)));cipher.setAuthTag(content.subarray(-16));
    const plain=Buffer.concat([cipher.update(content.subarray(0,-16)),cipher.final()]);if(plain[0]!==0&&plain[0]!==1)throw new Error('Invalid native frame flag.');
    this.parts.push(plain.subarray(1));this.bytes+=plain.length-1;if(this.bytes>this.limits.receive)throw new Error('Native message exceeds its allowed size.');
    if(plain[0]===1)return;
    const value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(this.parts,this.bytes))) as unknown;this.parts=[];this.bytes=0;return value;
  }
}
export function nativeHandshake(signing:KeyObject,id:string,hello:Record<string,unknown>){
  if(hello.t!=='hello'||hello.v!==1||hello.pair===true)throw new Error('Use the original native pairing offer before opening a device channel.');
  const dk=decode(hello.dk,32),ek=decode(hello.ek,32),n=decode(hello.n,32),cid=decode(id,16);
  const input=Buffer.concat([label('codync/hs1/v1'),cid,dk,ek,n]);
  if(!verifyDevice(String(hello.dk),input,String(hello.sig)))throw new Error('The native device signature is invalid.');
  const ephemeral=generateKeyPairSync('x25519'),pub=rawPublic(ephemeral.publicKey),shared=diffieHellman({privateKey:ephemeral.privateKey,publicKey:publicKey(ek,'x25519')});
  if(shared.every(byte=>byte===0))throw new Error('Invalid native key agreement.');
  const transcript=sha(label('codync/hs2/v1'),cid,dk,ek,n,pub),prk=createHmac('sha256',transcript).update(shared).digest();
  return {welcome:{t:'welcome',v:1,ek:pub.toString('base64url'),sig:sign(null,transcript,signing).toString('base64url')},frames:new NativeFrames(expand(prk,'codync/h2d/v1'),expand(prk,'codync/d2h/v1'))};
}

// Codync Android Handshake/RelayCrypto: the desktop client uses the same transcript and reversed channel directions.
export function nativeClientHandshake(signing:KeyObject,id:string,hostSignKey:string){
  const host=decode(hostSignKey,32),cid=decode(id,16);
  if(sha(host).subarray(0,16).toString('base64url')!==id)throw new Error('The pinned native computer identity is invalid.');
  const dk=rawPublic(createPublicKey(signing)),ephemeral=generateKeyPairSync('x25519'),ek=rawPublic(ephemeral.publicKey),n=randomBytes(32);
  const input=Buffer.concat([label('codync/hs1/v1'),cid,dk,ek,n]);
  const hello={t:'hello',v:1,dk:dk.toString('base64url'),ek:ek.toString('base64url'),n:n.toString('base64url'),sig:sign(null,input,signing).toString('base64url')};
  return {hello,finish(welcome:Record<string,unknown>){
    if(welcome.t!=='welcome'||welcome.v!==1)throw new Error('The original native handshake response is invalid.');
    const remote=decode(welcome.ek,32),transcript=sha(label('codync/hs2/v1'),cid,dk,ek,n,remote);
    if(!verify(null,transcript,publicKey(host,'ed25519'),decode(welcome.sig,64)))throw new Error('The original native computer identity changed.');
    const shared=diffieHellman({privateKey:ephemeral.privateKey,publicKey:publicKey(remote,'x25519')});
    if(shared.every(byte=>byte===0))throw new Error('The original native key agreement is invalid.');
    const prk=createHmac('sha256',transcript).update(shared).digest();
    return new NativeFrames(expand(prk,'codync/d2h/v1'),expand(prk,'codync/h2d/v1'),{send:8*1024*1024,receive:40*1024*1024});
  }};
}
