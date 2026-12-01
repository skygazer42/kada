import { randomBytes } from 'node:crypto';
import type { IncomingMessage,ServerResponse } from 'node:http';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { createLocalBrowserSessions } from './local-browser-sessions.js';
import type { LocalRuntime } from './runtime.js';
import { VoiceCallError } from './voice-calls.js';
import { kadaWebTheme } from './web-theme.js';

let browserScript:Promise<string>|undefined;
function script(){return browserScript??=build({entryPoints:[fileURLToPath(new URL('../src/voice-call-browser.ts',import.meta.url))],bundle:true,write:false,platform:'browser',format:'iife',target:'es2022',logLevel:'silent'}).then(result=>{const output=result.outputFiles[0];if(!output)throw new VoiceCallError(503,'The voice client is unavailable.');return output.text;}).catch(error=>{browserScript=undefined;throw error;});}
const page=(nonce:string)=>`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>实时通话 · Kada</title><style>${kadaWebTheme}main{--window-width:52rem}#voice-lines{min-height:12rem;max-height:55dvh;overflow:auto;white-space:pre-wrap}.actions{display:flex;gap:10px;flex-wrap:wrap}button{min-height:44px}label{display:block;margin:8px 0}input,select{max-width:100%}</style><body class="kada-desktop"><main class="kada-window"><h1>与所选原助手通话</h1><p>音频直接发送到已配置的实时语音服务。任务由原 Pi 会话执行；审批、登录和额度操作请在原界面处理。</p><p id="voice-target"></p><fieldset id="voice-target-settings" hidden><legend>本次团队通话目标与总工作预算</legend><label>原接收成员<select id="voice-member"></select></label><label>总工作预算（美元）<input id="voice-cost" type="number" min="0.001" step="0.001" max="1000"></label><label>总工作时长（分钟）<input id="voice-duration" type="number" min="1" step="1" max="1440"></label><label>总 token 上限（可留空）<input id="voice-tokens" type="number" min="1" step="1"></label><label><input id="voice-scope" type="checkbox">已核对所列原成员、修订和项目范围</label><pre id="voice-members"></pre></fieldset><p id="voice-status" role="status" aria-live="polite">正在连接本机会话…</p><div class="actions"><button id="voice-start" disabled>开始通话</button><button id="voice-end" disabled>结束通话</button><button id="voice-mute" aria-pressed="false" disabled>静音</button><button id="voice-interrupt" disabled>打断播放</button></div><section id="voice-lines" aria-label="本次通话文字"></section></main><script nonce="${nonce}" src="/voice-call/script.js"></script></body></html>`;
export function createVoiceCallAccess(runtime:LocalRuntime,origin:string,body:(req:IncomingMessage)=>Promise<Record<string,unknown>>){
  const host=new URL(origin).host,sessions=createLocalBrowserSessions();
  async function link(id:string){
    if(!runtime.config.realtimeVoice)throw new VoiceCallError(409,'Configure realtimeVoice first.');await runtime.realtimeVoiceTarget(id);
    return {url:origin+'/voice-call#'+sessions.ticket(id)};
  }
  async function handle(req:IncomingMessage,res:ServerResponse,url:URL){
    if(url.pathname!=='/voice-call'&&!url.pathname.startsWith('/voice-call/'))return false;
    const send=(status:number,value:unknown)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(value));return true;};
    if(req.headers.host!==host||req.headers.origin&&req.headers.origin!==origin||!['GET','HEAD'].includes(req.method??'')&&req.headers.origin!==origin)return send(403,{error:'请使用原本机通话页面。'});
    if(url.pathname==='/voice-call'&&req.method==='GET'){
      const nonce=randomBytes(18).toString('base64url');res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer',
        'Permissions-Policy':'microphone=(self), camera=(), geolocation=()',
        'Content-Security-Policy':`default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; connect-src 'self' https://api.openai.com wss://generativelanguage.googleapis.com; media-src blob:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'`});res.end(page(nonce));return true;
    }
    if(url.pathname==='/voice-call/script.js'&&req.method==='GET'){const source=await script();res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(source);return true;}
    if(url.pathname==='/voice-call/session'&&req.method==='POST'){const token=sessions.exchange((await body(req)).ticket);return token?send(200,{token}):send(401,{error:'请从原会话重新打开通话。'});}
    const taskId=sessions.scope(req.headers.authorization);if(!taskId)return send(401,{error:'请从原会话重新打开通话。'});
    if(url.pathname==='/voice-call/target'&&req.method==='GET')return send(200,await runtime.realtimeVoiceTarget(taskId));
    const match=/^\/voice-call\/calls\/([a-f0-9-]{36})\/(start|lines|tools|state|end)$/.exec(url.pathname);if(!match)return send(404,{error:'未找到原通话入口。'});
    const [,call,action]=match;
    if(action==='state'&&req.method==='GET'){const after=url.searchParams.has('after')?Number(url.searchParams.get('after')):undefined;if(after!==undefined&&(!Number.isSafeInteger(after)||after<1))throw new VoiceCallError(400,'Use the original conversation cursor.');return send(200,await runtime.realtimeVoiceState(taskId,call,after));}
    if(req.method!=='POST')return send(405,{error:'Method not allowed.'});
    const input=await body(req);
    if(action==='start'){if(Object.keys(input).some(key=>key!=='target'))throw new VoiceCallError(400,'The call uses the host’s explicit voice configuration and selected original target.');return send(200,await runtime.startRealtimeVoice(taskId,call,undefined,input.target));}
    if(action==='tools')return send(200,await runtime.realtimeVoiceTool(taskId,call,input));
    if(Object.keys(input).some(key=>key!=='lines'))throw new VoiceCallError(400,'Provide only original call lines.');
    return send(200,action==='end'?await runtime.endRealtimeVoice(taskId,call,input.lines):await runtime.recordRealtimeVoice(taskId,call,input.lines));
  }
  return {link,handle};
}
