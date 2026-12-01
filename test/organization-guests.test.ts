// Deferred source only. No tests/builds/checks or real account operations until requested by the user.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp,readFile,writeFile,rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { Organizations } from '../src/organizations.js';
import { RemoteDevices } from '../src/remote-devices.js';

test('guest invitation keeps explicit original resource access, never broad membership, and removal does not replay into a new generation',async t=>{
  const root=await mkdtemp(join(tmpdir(),'kada-organization-guest-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const organizations=new Organizations(root,async()=>({version:4})),devices=new RemoteDevices(root,organizations);
  await devices.pair('outside_account','synthetic_phone');
  const created=await organizations.create({name:'Original organization',ownerAccountId:'owner',requestId:'original_org'}),id=String(created.id);
  let sequence=0;
  const change=async(value:Record<string,unknown>,actor?:string)=>organizations.change(id,{revision:(await organizations.view(id)).revision,requestId:'change_'+(++sequence),...value},actor);
  const target=randomUUID(),unselected=randomUUID();
  for(const resource of [target,unselected])await change({action:'register-resource',resource:{scope:'shared-threads',id:resource,label:'Original '+resource,maximum:{role:'participant',files:true,controls:true}}});
  for(const resource of [target,unselected])await change({action:'save-grant',scope:'shared-threads',resourceId:resource,audience:{kind:'organization'},decision:'allow',access:{role:'participant',files:true,controls:true}});
  const now=Date.now(),invited=await change({action:'invite-guest',accountId:'outside_account',expiresAt:now+3600000,accessExpiresAt:now+7200000,resources:[{scope:'shared-threads',resourceId:target,access:{role:'viewer',files:true}}]},'owner');
  const invitation=invited.invitation as {id:string};
  await assert.rejects(organizations.accept(id,{invitationId:invitation.id,requestId:'other_accept'},'other_account'));
  const accepted=await organizations.accept(id,{invitationId:invitation.id,requestId:'original_accept'},'outside_account');
  const bindings=()=>organizations.withBindings('outside_account',async rows=>rows);
  assert.equal((await bindings()).find(row=>row.id===target)?.access?.role,'viewer');assert.equal((await bindings()).find(row=>row.id===target)?.access?.controls,false);assert.equal((await bindings()).find(row=>row.id===unselected)?.access,null);
  const view=await organizations.view(id,'outside_account');assert.equal(view.canManage,false);assert.deepEqual(view.departments,[]);assert.deepEqual(view.projects,[]);assert.deepEqual(view.invitations,[]);assert.equal(view.members.length,1);assert.equal(JSON.stringify(view).includes(root),false);
  assert.equal(Object.hasOwn(view,'pairedAccounts'),false);
  await assert.rejects(change({action:'save-department',name:'Invalid department',members:['outside_account']}));
  await assert.rejects(change({action:'set-member-role',accountId:'outside_account',role:'admin'},'owner'));
  await assert.rejects(change({action:'rename',name:'Guest-owned organization'},'outside_account'));
  await change({action:'save-grant',scope:'shared-threads',resourceId:target,audience:{kind:'account',accountId:'outside_account'},decision:'deny'},'owner');assert.equal((await bindings()).find(row=>row.id===target)?.access,null);
  await change({action:'revoke-guest',accountId:'outside_account',joinId:accepted.joinId},'owner');assert.equal((await bindings()).find(row=>row.id===target)?.access,null);
  await assert.rejects(organizations.accept(id,{invitationId:invitation.id,requestId:'original_accept'},'outside_account'));
  assert.equal((await organizations.operation(id,'original_accept','outside_account')).result?.accepted,true);
  await assert.rejects(change({action:'invite-guest',accountId:'unpaired',expiresAt:now+3600000,accessExpiresAt:now+7200000,resources:[{scope:'shared-threads',resourceId:target,access:{role:'viewer'}}]},'owner'));
});

test('paired account candidates are public distinct IDs for current managers only, without successful data from malformed records',async t=>{
  const root=await mkdtemp(join(tmpdir(),'kada-org-guest-directory-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const organizations=new Organizations(root,async()=>undefined),devices=new RemoteDevices(root,organizations);
  const created=await organizations.create({name:'Original candidate scope',ownerAccountId:'owner',requestId:'create_directory_org'}),id=String(created.id);
  const empty=await organizations.view(id);assert.deepEqual('pairedAccounts'in empty?empty.pairedAccounts:undefined,[]);
  await devices.pair('outside','phone_a');await devices.pair('outside','phone_b');await devices.pair('other','phone_c');
  const owner=await organizations.view(id,'owner');assert.deepEqual('pairedAccounts'in owner?owner.pairedAccounts:undefined,['other','outside']);
  const invite=await organizations.change(id,{revision:(await organizations.view(id)).revision,requestId:'invite_regular',action:'invite',accountId:'regular'},'owner');
  await organizations.accept(id,{invitationId:(invite.invitation as {id:string}).id,requestId:'regular_accept'},'regular');
  assert.equal(Object.hasOwn(await organizations.view(id,'regular'),'pairedAccounts'),false);
  await organizations.change(id,{revision:(await organizations.view(id)).revision,requestId:'make_regular_admin',action:'set-member-role',accountId:'regular',role:'admin'},'owner');
  const admin=await organizations.view(id,'regular');assert.deepEqual('pairedAccounts'in admin?admin.pairedAccounts:undefined,['other','outside']);
  await organizations.change(id,{revision:(await organizations.view(id)).revision,requestId:'demote_regular_admin',action:'set-member-role',accountId:'regular',role:'member'},'owner');
  const path=join(root,'remote','devices.json'),valid=await readFile(path,'utf8');
  const publicView=JSON.stringify(await organizations.view(id,'owner'));for(const row of JSON.parse(valid))assert.equal(publicView.includes(row.tokenHash),false);
  await writeFile(path,JSON.stringify([{accountId:'outside',deviceId:'phone_a',tokenHash:'malformed'}]));await assert.rejects(organizations.view(id,'owner'),{status:409});
  assert.equal(Object.hasOwn(await organizations.view(id,'regular'),'pairedAccounts'),false);
  await writeFile(path,'{invalid');await assert.rejects(organizations.view(id),{status:409});
});
