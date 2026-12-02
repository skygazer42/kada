import { constants } from 'node:fs';
import { chmod, lstat, mkdir, open } from 'node:fs/promises';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { WindowsCredentialProtection,type ProtectedCredentialFile as WindowsProtectedFile } from './windows-credential-protection.js';

// OpenMausBot vault-store.ts independent 0600 key, on Kada's existing authenticated envelope.
// Fixed source/license: third_party/OpenMausBot/PORTABLE-LOGIN-SOURCES.json.
type PosixProtectedFile={schema:2;protection:'posix-user-key';wrappedKey:string;nonce:string;tag:string;ciphertext:string};
export type ProtectedCredentialFile=WindowsProtectedFile|PosixProtectedFile;
const keyPattern=/^[a-f0-9]{64}$/;
function decode(value:unknown){if(typeof value!=='string'||!value)throw new Error('Invalid protected credential encoding.');const bytes=Buffer.from(value,'base64');if(bytes.toString('base64')!==value)throw new Error('Invalid protected credential encoding.');return bytes;}

export class CredentialProtection{
  private readonly windows:WindowsCredentialProtection;
  private readonly directory:string;
  private readonly associatedData:Buffer;
  private key?:{id:string;bytes:Buffer};
  constructor(dataDir:string,context='kada/application-credentials/v2'){
    this.windows=new WindowsCredentialProtection(context);this.directory=join(dataDir,'credential-keys');this.associatedData=Buffer.from(context);
  }
  private async folder(){
    await mkdir(this.directory,{recursive:true,mode:0o700});
    const info=await lstat(this.directory);
    if(!info.isDirectory()||info.isSymbolicLink()||info.uid!==process.getuid!())throw new Error('The original credential key directory is not owned by this user.');
    if(info.mode&0o077)throw new Error('The credential key directory must be private to this user (0700).');
  }
  private async readKey(id:string){
    if(!keyPattern.test(id))throw new Error('Invalid original credential key reference.');
    await this.folder();const file=await open(join(this.directory,id),constants.O_RDONLY|constants.O_NOFOLLOW);
    try{
      const info=await file.stat();
      if(!info.isFile()||info.uid!==process.getuid!()||info.mode&0o077||info.size!==64)throw new Error('The original credential key must be a private 0600 file.');
      const encoded=await file.readFile('utf8');if(!keyPattern.test(encoded))throw new Error('The original credential key is unreadable.');return Buffer.from(encoded,'hex');
    }finally{await file.close();}
  }
  async open(file:ProtectedCredentialFile):Promise<string>{
    if(file.protection==='windows-dpapi')return this.windows.open(file);
    if(file.schema!==2||file.protection!=='posix-user-key'||!['darwin','linux'].includes(process.platform))throw new Error('Unsupported original credential protection.');
    const nonce=decode(file.nonce),tag=decode(file.tag),ciphertext=decode(file.ciphertext);
    if(nonce.length!==12||tag.length!==16)throw new Error('Invalid protected credential data.');
    const bytes=await this.readKey(file.wrappedKey);
    const decipher=createDecipheriv('aes-256-gcm',bytes,nonce).setAAD(this.associatedData).setAuthTag(tag);
    const plaintext=Buffer.concat([decipher.update(ciphertext),decipher.final()]).toString('utf8');this.key={id:file.wrappedKey,bytes};return plaintext;
  }
  async seal(plaintext:string):Promise<ProtectedCredentialFile>{
    if(process.platform==='win32')return this.windows.seal(plaintext);
    if(!['darwin','linux'].includes(process.platform))throw new Error('This host has no configured credential protection.');
    await this.folder();
    if(!this.key){
      const id=randomBytes(32).toString('hex'),bytes=randomBytes(32),path=join(this.directory,id);
      const file=await open(path,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
      try{await file.writeFile(bytes.toString('hex'),'utf8');await file.sync();}finally{await file.close();}
      await chmod(path,0o600);this.key={id,bytes};
    }else{const bytes=await this.readKey(this.key.id);if(!bytes.equals(this.key.bytes))throw new Error('The original credential key changed. No replacement was saved.');}
    const nonce=randomBytes(12),cipher=createCipheriv('aes-256-gcm',this.key.bytes,nonce).setAAD(this.associatedData);
    const ciphertext=Buffer.concat([cipher.update(plaintext,'utf8'),cipher.final()]);
    return {schema:2,protection:'posix-user-key',wrappedKey:this.key.id,nonce:nonce.toString('base64'),tag:cipher.getAuthTag().toString('base64'),ciphertext:ciphertext.toString('base64')};
  }
}
