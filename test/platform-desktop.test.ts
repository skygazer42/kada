import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import test from 'node:test';
import type { CallToolResult,Tool } from '@modelcontextprotocol/sdk/types.js';
import { platformDesktopAction,platformDesktopArguments,platformDesktopControl,platformDesktopControlRequest,platformDesktopIdentity,platformDesktopObservation,platformDesktopPermissionRequest,platformDesktopPermissions,platformDesktopTarget,platformDesktopTool,validatePlatformConnection } from '../src/ports/platform-desktop.js';

// Deferred protocol assertions only. Do not run until the user explicitly starts testing.
const desktop=platformDesktopTarget({driver:'cua-driver',platform:'macos',deviceId:'original-mac',sessionId:'kada-g02'});
const connection={desktop,command:resolve('fixtures/cua-driver'),args:['mcp'],env:{CUA_DRIVER_PERMISSION_MODE:'standard'},tools:['get_desktop_state','click']};
function result(structuredContent:Record<string,unknown>,png=false):CallToolResult{return {content:png?[{type:'image',mimeType:'image/png',data:'deferred-protocol-fixture'}]:[{type:'text',text:'original driver fixture'}],structuredContent};}
const desktopCapture=result({platform:'macos',display:'primary',screenshot_width:640,screenshot_height:480,capture_id:'original-capture'},true);
const capture=()=>platformDesktopObservation('get_desktop_state',desktopCapture,{},desktop);

test('Cua desktop profiles retain original stdio and exclude unrelated capabilities',()=>{
  assert.doesNotThrow(()=>validatePlatformConnection(connection));
  assert.throws(()=>validatePlatformConnection({...connection,transport:'http'}));
  assert.throws(()=>validatePlatformConnection({...connection,args:['mcp','--direct']}));
  assert.throws(()=>validatePlatformConnection({...connection,tools:['get_desktop_state','run_script']}));
  assert.throws(()=>validatePlatformConnection({...connection,env:{CUA_DRIVER_PERMISSION_MODE:'unrestricted'}}));
  assert.throws(()=>platformDesktopArguments('get_desktop_state',{screenshot_out_file:'/tmp/private.png'},desktop));
  assert.throws(()=>platformDesktopArguments('click',{x:10,y:10,delivery_mode:'foreground',session:'other-session'},desktop,capture()));
  assert.throws(()=>platformDesktopIdentity(connection,{name:'cua-driver',version:'0.28.0'},[]));
});

test('Cua tool publication hides host-owned session, target and screenshot file fields',()=>{
  const original:Tool={name:'get_desktop_state',inputSchema:{type:'object',properties:{session:{type:'string'},screenshot_out_file:{type:'string'},max_image_dimension:{type:'integer'}}}};
  const selected=platformDesktopTool(original);
  assert.deepEqual(Object.keys(selected.inputSchema.properties??{}),['max_image_dimension']);
  assert.equal(selected.annotations?.readOnlyHint,true);
  assert.ok(original.inputSchema.properties?.screenshot_out_file);
});

test('input stays in the latest original screenshot and carries its capture id',()=>{
  assert.deepEqual(platformDesktopArguments('click',{x:639,y:479,delivery_mode:'foreground'},desktop,capture()),{x:639,y:479,delivery_mode:'foreground',session:'kada-g02',capture_id:'original-capture',target:{kind:'desktop',display_id:'primary'}});
  assert.throws(()=>platformDesktopArguments('click',{x:640,y:100,delivery_mode:'foreground'},desktop,capture()));
  assert.throws(()=>platformDesktopArguments('click',{x:10,y:10,delivery_mode:'background'},desktop,capture()));
  assert.throws(()=>platformDesktopArguments('type_text',{text:'example'},desktop,{fresh:false,uia:false}));
  assert.throws(()=>platformDesktopArguments('drag',{from_x:10,from_y:10,to_x:-1,to_y:10},desktop,capture()));
  assert.equal(platformDesktopObservation('get_screen_size',result({width:640,height:480}),{},desktop).fresh,false);
  assert.equal(platformDesktopObservation('get_desktop_state',{...desktopCapture,content:[]},{},desktop).fresh,false);
});

test('element clicks require tokens actually returned by the same window snapshot',()=>{
  const input={pid:73,window_id:91};
  const window=platformDesktopObservation('get_window_state',result({...input,screenshot_width:500,screenshot_height:400,capture_id:'window-capture',snapshot_id:'s00000001',elements:[{element_token:'s00000001:4'}]},true),input,desktop);
  assert.deepEqual(platformDesktopArguments('click',{element_token:'s00000001:4',delivery_mode:'background'},desktop,window),{element_token:'s00000001:4',delivery_mode:'background',session:'kada-g02',target:{kind:'window',...input}});
  assert.throws(()=>platformDesktopArguments('click',{element_token:'s00000001:5',delivery_mode:'background'},desktop,window));
  assert.throws(()=>platformDesktopArguments('click',{element_token:'s00000001:4',x:20,y:20,delivery_mode:'background'},desktop,window));
  assert.equal(platformDesktopObservation('get_window_state',result({...input,screenshot_width:500,screenshot_height:400,capture_id:'wrong-window'},true),{...input,window_id:92},desktop).fresh,false);
});

test('original permission observation never prompts or borrows a caller identity',()=>{
  assert.deepEqual(platformDesktopPermissionRequest(desktop),{name:'check_permissions',arguments:{prompt:false,probe_direct_capture:false}});
  assert.throws(()=>platformDesktopPermissions(result({accessibility:true,screen_recording:true,source:{attribution:'caller'}}),desktop));
  assert.doesNotThrow(()=>platformDesktopPermissions(result({accessibility:true,screen_recording:true,source:{attribution:'driver-daemon'}}),desktop));
  const linux=platformDesktopTarget({...desktop,platform:'linux'});
  assert.throws(()=>platformDesktopPermissions(result({x11:false,wayland:true,wayland_enabled:false,atspi:true}),linux));
  assert.deepEqual(platformDesktopPermissionRequest(linux),{name:'check_permissions',arguments:{prompt:false}});
});

test('Cua liveness and release use actual native lifecycle replies',()=>{
  assert.deepEqual(platformDesktopControlRequest(desktop,'release'),{name:'end_session',arguments:{session:'kada-g02'}});
  assert.deepEqual(platformDesktopControl(result({session:'kada-g02',active:false}),desktop,'release'),{session:'kada-g02',active:false});
  assert.throws(()=>platformDesktopControl({...result({session:'kada-g02',cleanup_complete:false}),isError:true},desktop,'release'));
  assert.throws(()=>platformDesktopControl(result({session:'kada-g02',state:'ending',client_kind:'mcp',transport:'mcp_stdio',expires_in_seconds:100}),desktop,'observe'));
  assert.throws(()=>platformDesktopControl(result({session:'another',active:true}),desktop,'start'));
  assert.equal(platformDesktopControl(result({session:'kada-g02',state:'active',client_kind:'mcp',transport:'mcp_stdio',expires_in_seconds:100}),desktop,'observe').session,'kada-g02');
});

test('input that was sent but not confirmed is preserved for a fresh observation',()=>{
  assert.deepEqual(platformDesktopAction(result({effect:'unverifiable',route:'synthetic_events'})),{effect:'unverifiable',confirmed:false,needsObservation:true});
  assert.deepEqual(platformDesktopAction(result({effect:'confirmed',route:'accessibility'})),{effect:'confirmed',confirmed:true,needsObservation:false});
  assert.throws(()=>platformDesktopAction(result({effect:'refused',route:'accessibility'})));
  assert.throws(()=>platformDesktopAction(result({status:'refused',refusal:{code:'permission_required'}})));
});
