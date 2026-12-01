// Deferred source only: do not execute until the user explicitly requests validation.
import assert from 'node:assert/strict';
import test from 'node:test';
import { CloudViewerRelayPeer } from '../src/ports/cloud-viewer-relay.js';

test('desktop relay retains unacknowledged output and admits each input sequence once',async()=>{
  const peer=new CloudViewerRelayPeer();let accepted=0,released=false;peer.on('message',()=>{accepted++;});
  peer.send(Buffer.from('original'),{binary:true},()=>{released=true;});
  const first=await peer.read(0);assert.equal(first.frames.length,1);assert.equal(Buffer.from(first.frames[0]!.data,'base64').toString(),'original');assert.equal(released,false);
  const same=await peer.read(0);assert.deepEqual(same.frames,first.frames);assert.equal(released,false);
  peer.send(Buffer.from('next'),{binary:true});const next=await peer.read(first.cursor);assert.equal(released,true);assert.equal(next.frames.length,1);
  const input=Buffer.from('rfb-input').toString('base64');await peer.write(1,input);await peer.write(1,input);assert.equal(accepted,1);
  await assert.rejects(peer.write(1,Buffer.from('changed').toString('base64')),{status:409});await assert.rejects(peer.write(3,input),{status:409});assert.equal(accepted,1);
  peer.terminate();await assert.rejects(peer.write(2,input),{status:409});
});

test('slow desktop consumers close the bounded stream without growing queued output',()=>{
  const peer=new CloudViewerRelayPeer();let closed=false;peer.once('close',()=>{closed=true;});peer.send(Buffer.alloc(8*1024*1024+1),{binary:true});assert.equal(closed,true);assert.equal(peer.bufferedAmount,0);
});
