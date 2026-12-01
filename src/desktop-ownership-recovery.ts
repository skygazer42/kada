import { createHash,randomUUID } from 'node:crypto';
import type { BigIntStats } from 'node:fs';
import { lstat,mkdir,open,readFile,readdir,rename } from 'node:fs/promises';
import { join } from 'node:path';
import lockfile from 'proper-lockfile';
import { z } from 'zod';
import { desktopOwnershipPaths,desktopOwnershipRecordSchema,windowsDesktopOwnershipDirectory } from './windows-desktop-ownership.js';
import { SerialQueue } from './util.js';

// proper-lockfile 4.1.2 (MIT) serializes recovery metadata only; no driver is queried or released here.
// Original source and the owner-attestation boundary: third_party/WindowsMCP/OWNERSHIP-RECOVERY-SOURCES.json.
const digestSchema=z.string().regex(/^[a-f0-9]{64}$/),sessionSchema=z.string().regex(/^(?:win|cua)-[a-f0-9]{64}$/);
const numberString=z.string().regex(/^-?\d{1,24}$/);
const stampSchema=z.object({dev:numberString,ino:numberString,size:numberString,mode:numberString,birthtimeNs:numberString,ctimeNs:numberString,mtimeNs:numberString}).strict();
const reviewBodySchema=z.object({version:z.literal(1),session:sessionSchema,instance:z.string().uuid(),driver:digestSchema.nullable(),recordDigest:digestSchema,recordStat:stampSchema,lockStat:stampSchema,nonce:z.string().uuid()}).strict();
const reviewSchema=reviewBodySchema.extend({reviewRevision:digestSchema}).strict();
const acknowledgementSchema=z.object({session:sessionSchema,instance:z.string().uuid(),driver:digestSchema.nullable(),originalInstanceStopped:z.literal(true),originalDriverInputReleased:z.literal(true)}).strict();
const intentSchema=z.object({version:z.literal(1),review:reviewSchema,acknowledgement:acknowledgementSchema,startedAt:z.number().int().nonnegative(),basis:z.literal('owner-attestation')}).strict();
const receiptSchema=intentSchema.extend({completedAt:z.number().int().nonnegative(),result:z.literal('retained-lock-quarantined'),driverInputRelease:z.literal('owner-attested'),driverInvoked:z.literal(false),reconnectRequired:z.literal(true)}).strict();
export type DesktopOwnershipRecoveryPreview=z.output<typeof reviewSchema>;
export type DesktopOwnershipRecoveryAcknowledgement=z.output<typeof acknowledgementSchema>;
export type DesktopOwnershipRecoveryReceipt=z.output<typeof receiptSchema>;
export type DesktopOwnershipRecoveryApply={review:DesktopOwnershipRecoveryPreview;acknowledgement:DesktopOwnershipRecoveryAcknowledgement};
export type DesktopOwnershipRecoveryOptions={isConnected:(session:string)=>boolean|Promise<boolean>;directory?:string};
export class DesktopOwnershipRecoveryError extends Error {constructor(message:string,readonly status=409,options?:ErrorOptions){super(message,options);}}
type Stamp=z.output<typeof stampSchema>;
const digest=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const stamp=(value:BigIntStats):Stamp=>({dev:String(value.dev),ino:String(value.ino),size:String(value.size),mode:String(value.mode),birthtimeNs:String(value.birthtimeNs),ctimeNs:String(value.ctimeNs),mtimeNs:String(value.mtimeNs)});
const same=(left:unknown,right:unknown)=>digest(left)===digest(right);
const sameFile=(left:Stamp,right:Stamp)=>left.dev===right.dev&&left.ino===right.ino&&left.birthtimeNs===right.birthtimeNs;
function reviewBody(value:DesktopOwnershipRecoveryPreview){const {reviewRevision,...body}=value;return body;}
function validateReview(value:unknown){const review=reviewSchema.parse(value);if(review.reviewRevision!==digest(reviewBody(review)))throw new DesktopOwnershipRecoveryError('The retained desktop recovery review changed. Read a new preview.');return review;}
async function optionalStat(path:string){try{return await lstat(path,{bigint:true});}catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return;throw error;}}
async function directoryStat(path:string){const value=await lstat(path,{bigint:true});if(!value.isDirectory()||value.isSymbolicLink())throw new DesktopOwnershipRecoveryError('Preserve the original desktop directory; recovery does not follow links or replace unexpected files.');return stamp(value);}
async function regularBytes(path:string,before:BigIntStats){
  if(!before.isFile()||before.isSymbolicLink()||before.size>65_536n)throw new DesktopOwnershipRecoveryError('Preserve the invalid original desktop ownership record before attempting recovery.');
  const bytes=await readFile(path),after=await lstat(path,{bigint:true});
  if(!same(stamp(before),stamp(after)))throw new DesktopOwnershipRecoveryError('The original desktop owner record changed while it was read.');
  return {bytes,recordStat:stamp(after)};
}
async function optionalJson(path:string):Promise<unknown|undefined>{const before=await optionalStat(path);if(!before)return;return JSON.parse((await regularBytes(path,before)).bytes.toString('utf8'));}
async function retainedRecord(path:string){
  const {bytes,recordStat}=await regularBytes(path,await lstat(path,{bigint:true}));
  const owner=desktopOwnershipRecordSchema.parse(JSON.parse(bytes.toString('utf8')));
  return {owner,recordDigest:createHash('sha256').update(bytes).digest('hex'),recordStat};
}
async function createJson(path:string,value:unknown){const file=await open(path,'wx',0o600);try{await file.writeFile(JSON.stringify(value)+'\n');await file.sync();}finally{await file.close();}}
async function publishJson(path:string,value:unknown){const temporary=path+'.'+randomUUID()+'.tmp';await createJson(temporary,value);await rename(temporary,path);}

/** Owner-only recovery of one reviewed local lock. The caller retains existing owner authentication. */
export class DesktopOwnershipRecovery {
  private readonly queue=new SerialQueue();
  private readonly directory:string;
  constructor(private readonly options:DesktopOwnershipRecoveryOptions){this.directory=options.directory??windowsDesktopOwnershipDirectory();}
  private paths(session:string,revision?:string){
    const paths=desktopOwnershipPaths(session,this.directory),archive=revision?join(paths.root,'recovered',revision):undefined;
    return {...paths,intent:paths.resource+'.recovery.json',guard:paths.resource+'.recovery-action',archive,
      archivedOwner:archive?join(archive,'owner.json'):undefined,archivedLock:archive?join(archive,'lock'):undefined,receipt:archive?join(archive,'receipt.json'):undefined};
  }
  private async disconnected(session:string){if(await this.options.isConnected(session))throw new DesktopOwnershipRecoveryError('A local connection still holds this exact desktop session. Return control and close that original connection before recovery.');}
  private async completed(intent:z.output<typeof intentSchema>){
    const paths=this.paths(intent.review.session,intent.review.reviewRevision);
    if(!await optionalStat(paths.archive!))return;
    await directoryStat(join(paths.root,'recovered'));await directoryStat(paths.archive!);
    const raw=await optionalJson(paths.receipt!);
    if(raw===undefined)return;
    const receipt=receiptSchema.parse(raw);
    if(!same(receipt.review,intent.review)||!same(receipt.acknowledgement,intent.acknowledgement)||receipt.startedAt!==intent.startedAt)throw new DesktopOwnershipRecoveryError('Preserve the conflicting original desktop recovery receipt.');
    return receipt;
  }
  private async snapshot(session:string){
    const paths=this.paths(session);await directoryStat(paths.root);
    const before=await directoryStat(paths.lock),entries=await readdir(paths.lock);
    if(entries.length)throw new DesktopOwnershipRecoveryError('The retained desktop lock contains an unfinished or unexpected recovery. Resume its original review instead of replacing it.');
    const record=await retainedRecord(paths.record),after=await directoryStat(paths.lock);
    if(record.owner.session!==session||!same(before,after))throw new DesktopOwnershipRecoveryError('The original desktop lock or session changed. Read a new preview after the original instance has stopped.');
    return {record,lockStat:after};
  }
  async preview(session:string):Promise<DesktopOwnershipRecoveryPreview>{
    session=sessionSchema.parse(session);await this.disconnected(session);
    const paths=this.paths(session);await directoryStat(paths.root);
    const pending=await optionalJson(paths.intent);
    if(pending!==undefined){const intent=intentSchema.parse(pending);validateReview(intent.review);if(intent.review.session!==session)throw new DesktopOwnershipRecoveryError('The original desktop recovery intent belongs to another session.');if(!await this.completed(intent))return intent.review;}
    const current=await this.snapshot(session),body={version:1 as const,session,instance:current.record.owner.instance,driver:current.record.owner.driver??null,recordDigest:current.record.recordDigest,recordStat:current.record.recordStat,lockStat:current.lockStat,nonce:randomUUID()};
    return {...body,reviewRevision:digest(body)};
  }
  async apply(input:DesktopOwnershipRecoveryApply):Promise<DesktopOwnershipRecoveryReceipt>{
    return this.queue.run(async()=>{
      const parsed=z.object({review:reviewSchema,acknowledgement:acknowledgementSchema}).strict().parse(input),review=validateReview(parsed.review),acknowledgement=parsed.acknowledgement;
      if(acknowledgement.session!==review.session||acknowledgement.instance!==review.instance||acknowledgement.driver!==review.driver)throw new DesktopOwnershipRecoveryError('Explicitly acknowledge this same original desktop session, instance and driver.');
      await this.disconnected(review.session);
      const paths=this.paths(review.session,review.reviewRevision);await directoryStat(paths.root);
      let compromised:Error|undefined,currentIntent:z.output<typeof intentSchema>|undefined;
      // This short-lived mutex covers metadata writes only; it never reclaims the retained driver lock.
      const release=await lockfile.lock(paths.guard,{realpath:false,stale:30_000,update:10_000,retries:0,onCompromised:error=>{compromised=error;}});
      const mayWrite=async()=>{
        if(compromised)throw new DesktopOwnershipRecoveryError('Desktop recovery metadata ownership changed; preserve the saved intent.',409,{cause:compromised});
        await this.disconnected(review.session);
        if(currentIntent){const saved=await optionalJson(paths.intent);if(saved===undefined||!same(saved,currentIntent))throw new DesktopOwnershipRecoveryError('Resume the current original desktop recovery intent; this review no longer owns its metadata.');}
        if(compromised)throw new DesktopOwnershipRecoveryError('Desktop recovery metadata ownership changed; preserve the saved intent.',409,{cause:compromised});
      };
      try{
        const existingRaw=await optionalJson(paths.intent),existing=existingRaw===undefined?undefined:intentSchema.parse(existingRaw);
        if(existing){validateReview(existing.review);if(existing.review.session!==review.session)throw new DesktopOwnershipRecoveryError('Preserve the recovery intent for its original desktop session.');}
        let intent:z.output<typeof intentSchema>;
        if(existing&&existing.review.reviewRevision===review.reviewRevision){
          if(!same(existing.review,review)||!same(existing.acknowledgement,acknowledgement))throw new DesktopOwnershipRecoveryError('Resume the original exact review and owner acknowledgement.');
          intent=existing;currentIntent=intent;
          const receipt=await this.completed(intent);if(receipt)return receipt;
        }else{
          if(existing&&!await this.completed(existing))throw new DesktopOwnershipRecoveryError('An original desktop recovery is unfinished. Read and resume that saved review first.');
          const current=await this.snapshot(review.session);
          if(current.record.owner.instance!==review.instance||(current.record.owner.driver??null)!==review.driver||current.record.recordDigest!==review.recordDigest||!same(current.record.recordStat,review.recordStat)||!same(current.lockStat,review.lockStat))throw new DesktopOwnershipRecoveryError('The retained desktop changed after preview. Read and explicitly acknowledge a new review.');
          await mayWrite();
          await mkdir(join(paths.root,'recovered'),{recursive:true,mode:0o700});await directoryStat(join(paths.root,'recovered'));
          await mkdir(paths.archive!,{recursive:true,mode:0o700});await directoryStat(paths.archive!);
          const archivedIntentRaw=await optionalJson(join(paths.archive!,'intent.json'));
          if(archivedIntentRaw!==undefined){intent=intentSchema.parse(archivedIntentRaw);if(!same(intent.review,review)||!same(intent.acknowledgement,acknowledgement))throw new DesktopOwnershipRecoveryError('Preserve the conflicting original desktop recovery archive.');}
          else{intent={version:1,review,acknowledgement,startedAt:Date.now(),basis:'owner-attestation'};await publishJson(join(paths.archive!,'intent.json'),intent);}
          // The per-session pointer is created only after the immutable archive intent is durable.
          await mayWrite();
          await publishJson(paths.intent,intent);
          currentIntent=intent;
        }
        await directoryStat(paths.archive!);
        if(!same(intentSchema.parse(await optionalJson(join(paths.archive!,'intent.json'))),intent))throw new DesktopOwnershipRecoveryError('Preserve the original recovery archive and its conflicting intent.');
        const markerName='.kada-owner-recovery-'+review.reviewRevision;
        const archivedLock=await optionalStat(paths.archivedLock!);
        if(!archivedLock){
          const lockBefore=await directoryStat(paths.lock),markerPath=join(paths.lock,markerName),savedMarker=await optionalStat(markerPath);
          if(savedMarker===undefined){
            if(!same(lockBefore,review.lockStat)||!same(await readdir(paths.lock),[]))throw new DesktopOwnershipRecoveryError('The original retained lock changed before recovery could reserve it.');
            await mayWrite();await mkdir(markerPath,{mode:0o700});
          }
          await directoryStat(markerPath);
          const reserved=await directoryStat(paths.lock);
          if(!sameFile(reserved,review.lockStat)||!same((await readdir(paths.lock)).sort(),[markerName]))throw new DesktopOwnershipRecoveryError('The original desktop lock was replaced. Preserve its reserved marker and read the original recovery intent.');
          const reservedPath=join(paths.archive!,'reserved-lock.json'),savedReserved=await optionalJson(reservedPath);
          if(savedReserved===undefined){await mayWrite();await publishJson(reservedPath,reserved);}else if(!same(stampSchema.parse(savedReserved),reserved))throw new DesktopOwnershipRecoveryError('The original desktop lock is still changing. Keep it retained; a heartbeat is not release proof.');
          const archivedOwner=await optionalStat(paths.archivedOwner!);
          if(!archivedOwner){
            const current=await retainedRecord(paths.record);
            if(current.owner.session!==review.session||current.owner.instance!==review.instance||(current.owner.driver??null)!==review.driver||current.recordDigest!==review.recordDigest||!same(current.recordStat,review.recordStat))throw new DesktopOwnershipRecoveryError('The original owner record changed. It has not been removed or replaced by this recovery.');
            await mayWrite();
            if(!same(await directoryStat(paths.lock),reserved))throw new DesktopOwnershipRecoveryError('The original lock changed before owner isolation.');
            await rename(paths.record,paths.archivedOwner!);
          }
          const preserved=await retainedRecord(paths.archivedOwner!);
          if(preserved.owner.session!==review.session||preserved.owner.instance!==review.instance||(preserved.owner.driver??null)!==review.driver||preserved.recordDigest!==review.recordDigest||!sameFile(preserved.recordStat,review.recordStat))throw new DesktopOwnershipRecoveryError('Preserve the conflicting quarantined owner record; no desktop release is confirmed.');
          if(await optionalStat(paths.record))throw new DesktopOwnershipRecoveryError('A later desktop ownership record exists. This recovery will not move or delete it.');
          await mayWrite();
          if(!same(await directoryStat(paths.lock),reserved))throw new DesktopOwnershipRecoveryError('The original lock changed before isolation. Preserve its saved recovery intent.');
          await directoryStat(markerPath);
          await rename(paths.lock,paths.archivedLock!);
        }
        const isolated=await directoryStat(paths.archivedLock!),preserved=await retainedRecord(paths.archivedOwner!);
        if(!sameFile(isolated,review.lockStat)||preserved.recordDigest!==review.recordDigest||preserved.owner.session!==review.session||preserved.owner.instance!==review.instance||(preserved.owner.driver??null)!==review.driver)throw new DesktopOwnershipRecoveryError('Preserve the original quarantined desktop resources; recovery does not have a matching receipt.');
        await directoryStat(join(paths.archivedLock!,markerName));
        const receipt:DesktopOwnershipRecoveryReceipt={...intent,completedAt:Date.now(),result:'retained-lock-quarantined',driverInputRelease:'owner-attested',driverInvoked:false,reconnectRequired:true};
        await mayWrite();await publishJson(paths.receipt!,receipt);
        return receipt;
      }finally{await release();}
    });
  }
}
