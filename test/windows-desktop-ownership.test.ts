// Deferred source only; no tests, child processes or real desktop drivers were executed.
import assert from 'node:assert/strict';
import test from 'node:test';
import { execFile } from 'node:child_process';
import { mkdtemp,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { acquireWindowsDesktopOwnership } from '../src/windows-desktop-ownership.js';
import { windowsDesktopLocalSession } from '../src/ports/windows-desktop.js';

const execute=promisify(execFile),session='win-'+'a'.repeat(64);
const source=new URL('../src/windows-desktop-ownership.ts',import.meta.url).href;
const claim=(directory:string,release:boolean)=>execute(process.execPath,['--import','tsx','--input-type=module','--eval',
  `import { acquireWindowsDesktopOwnership } from ${JSON.stringify(source)};const owner=await acquireWindowsDesktopOwnership(${JSON.stringify(session)},()=>{},${JSON.stringify(directory)});${release?"await owner.release();process.stdout.write('released');":"process.stdout.write('retained');process.exit(0);"}`],{windowsHide:true});

test('local desktop profile aliases use the original physical session and remote sessions stay outside the local lock',()=>{
  const desktop={driver:'windows-mcp' as const,deviceId:'original-host',sessionId:'original-session'};
  const local=windowsDesktopLocalSession({desktop,transport:'stdio'});
  assert.equal(local,windowsDesktopLocalSession({desktop:{...desktop,deviceId:'another-alias',sessionId:'another-alias'},transport:'http',url:'http://127.0.0.1:7654/mcp'}));
  assert.equal(local,windowsDesktopLocalSession({desktop,transport:'http',url:'http://[::1]:7654/mcp'}));
  assert.equal(windowsDesktopLocalSession({desktop,transport:'http',url:'https://original-remote.example/mcp'}),undefined);
});

test('another process cannot claim the original desktop until confirmed close releases its ownership',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'kada-synthetic-desktop-owner-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  const owner=await acquireWindowsDesktopOwnership(session,()=>{},directory);
  try{
    await owner.bind('b'.repeat(64));
    await assert.rejects(claim(directory,true),/already owned|unconfirmed/);
    assert.equal(owner.status().state,'held');
  }finally{await owner.release();}
  assert.equal((await claim(directory,true)).stdout,'released');
});

test('a process exit without driver release retains an unconfirmed lock instead of silently granting another process',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'kada-synthetic-desktop-unknown-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  assert.equal((await claim(directory,false)).stdout,'retained');
  await assert.rejects(acquireWindowsDesktopOwnership(session,()=>{},directory),/already owned|unconfirmed/);
});
