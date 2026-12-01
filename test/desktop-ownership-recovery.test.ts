// Deferred source only. Do not execute recovery, fixtures, checks or tests before the user starts validation.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir,mkdtemp,readFile,rename,rm,writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DesktopOwnershipRecovery,type DesktopOwnershipRecoveryAcknowledgement,type DesktopOwnershipRecoveryPreview } from '../src/desktop-ownership-recovery.js';
import { desktopOwnershipPaths } from '../src/windows-desktop-ownership.js';

const session='win-'+'a'.repeat(64),instance='89eb7b2e-c946-464b-bae0-05e74540a1e0',driver='b'.repeat(64);
const acknowledgement=(review:DesktopOwnershipRecoveryPreview):DesktopOwnershipRecoveryAcknowledgement=>({session:review.session,instance:review.instance,driver:review.driver,originalInstanceStopped:true,originalDriverInputReleased:true});
async function fixture(t:{after:(action:()=>Promise<void>)=>void}){
  const directory=await mkdtemp(join(tmpdir(),'kada-synthetic-lock-recovery-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  const paths=desktopOwnershipPaths(session,directory);await mkdir(paths.lock);await writeFile(paths.record,JSON.stringify({version:1,session,instance,driver})+'\n');
  return {directory,paths,recovery:new DesktopOwnershipRecovery({directory,isConnected:()=>false})};
}

test('exact owner acknowledgement quarantines the original retained resources and replays its receipt without touching a later owner',async t=>{
  const {paths,recovery}=await fixture(t),review=await recovery.preview(session);
  assert.equal(review.instance,instance);assert.equal(review.driver,driver);
  await assert.rejects(recovery.apply({review,acknowledgement:{...acknowledgement(review),instance:'f3578799-4f48-4b7a-a773-e20e90da2fde'}}),/same original/);
  const input={review,acknowledgement:acknowledgement(review)},receipt=await recovery.apply(input);
  assert.equal(receipt.driverInputRelease,'owner-attested');assert.equal(receipt.driverInvoked,false);assert.equal(receipt.reconnectRequired,true);
  const archive=join(paths.root,'recovered',review.reviewRevision);
  assert.equal(JSON.parse(await readFile(join(archive,'owner.json'),'utf8')).instance,instance);
  await mkdir(paths.lock);const later={version:1,session,instance:'f3578799-4f48-4b7a-a773-e20e90da2fde',driver};await writeFile(paths.record,JSON.stringify(later));
  assert.deepEqual(await recovery.apply(input),receipt);assert.deepEqual(JSON.parse(await readFile(paths.record,'utf8')),later);
});

test('an active local connection and any changed owner record refuse recovery',async t=>{
  const {directory,paths,recovery}=await fixture(t),review=await recovery.preview(session);
  const active=new DesktopOwnershipRecovery({directory,isConnected:()=>true});
  await assert.rejects(active.preview(session),/local connection/);await assert.rejects(active.apply({review,acknowledgement:acknowledgement(review)}),/local connection/);
  const later={version:1,session,instance:'f3578799-4f48-4b7a-a773-e20e90da2fde',driver};await writeFile(paths.record,JSON.stringify(later));
  await assert.rejects(recovery.apply({review,acknowledgement:acknowledgement(review)}),/changed after preview/);
  assert.deepEqual(JSON.parse(await readFile(paths.record,'utf8')),later);
});

test('a replaced lock after preview remains untouched',async t=>{
  const {paths,recovery}=await fixture(t),review=await recovery.preview(session);
  await rename(paths.lock,paths.lock+'.original');await mkdir(paths.lock);
  await assert.rejects(recovery.apply({review,acknowledgement:acknowledgement(review)}),/changed after preview/);
  assert.equal(JSON.parse(await readFile(paths.record,'utf8')).instance,instance);
});

test('a saved intent resumes after original owner isolation without deleting a newly acquired record',async t=>{
  const {paths,recovery}=await fixture(t),review=await recovery.preview(session),ack=acknowledgement(review);
  const intent={version:1,review,acknowledgement:ack,startedAt:1,basis:'owner-attestation'},archive=join(paths.root,'recovered',review.reviewRevision);
  await mkdir(archive,{recursive:true});await writeFile(join(archive,'intent.json'),JSON.stringify(intent));await writeFile(paths.resource+'.recovery.json',JSON.stringify(intent));
  await mkdir(join(paths.lock,'.kada-owner-recovery-'+review.reviewRevision));
  await rename(paths.record,join(archive,'owner.json'));await rename(paths.lock,join(archive,'lock'));
  await mkdir(paths.lock);const later={version:1,session,instance:'f3578799-4f48-4b7a-a773-e20e90da2fde',driver};await writeFile(paths.record,JSON.stringify(later));
  assert.deepEqual(await recovery.preview(session),review);
  const receipt=await recovery.apply({review,acknowledgement:ack});assert.equal(receipt.startedAt,1);
  assert.deepEqual(JSON.parse(await readFile(paths.record,'utf8')),later);
});
