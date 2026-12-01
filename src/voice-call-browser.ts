import { OpenAIRealtimeEngine } from './ports/openai-realtime-engine.js';
import { GeminiLiveEngine } from './ports/gemini-live-engine.js';
import type { VoiceEngine } from './ports/voice-browser.js';
import { CallLink } from './ports/voice-call-link.js';

const element=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T;
const status=element('voice-status'),start=element<HTMLButtonElement>('voice-start'),end=element<HTMLButtonElement>('voice-end'),mute=element<HTMLButtonElement>('voice-mute'),interrupt=element<HTMLButtonElement>('voice-interrupt'),lines=element('voice-lines');
let token='',engine:VoiceEngine|undefined,link:CallLink|undefined,timer:ReturnType<typeof setInterval>|undefined,expires:ReturnType<typeof setTimeout>|undefined,polling=false,after:number|undefined,seen=new Set<number>(),began=0;
type VoiceTargetInfo={kind:'chat'|'room';id:string;title:string;workspace?:string;roomRevision?:number;members?:{id:string;revision:number;name:string;workspace:string}[];budget?:{maxEstimatedCostUsd:number;maxDurationMs:number;maxTotalTokens?:number}};
let targetInfo:VoiceTargetInfo|undefined;
const targetSettings=element<HTMLFieldSetElement>('voice-target-settings'),member=element<HTMLSelectElement>('voice-member'),cost=element<HTMLInputElement>('voice-cost'),duration=element<HTMLInputElement>('voice-duration'),tokens=element<HTMLInputElement>('voice-tokens'),scope=element<HTMLInputElement>('voice-scope');
async function loadTarget(){
  targetInfo=await request('/target') as VoiceTargetInfo;element('voice-target').textContent=targetInfo.title+' · '+(targetInfo.kind==='room'?'团队修订 '+targetInfo.roomRevision:'原私有会话');targetSettings.hidden=targetInfo.kind!=='room';
  if(targetInfo.kind==='room'){member.replaceChildren();for(const selected of targetInfo.members??[]){const option=document.createElement('option');option.value=selected.id;option.textContent=selected.name+' · 修订 '+selected.revision;member.append(option);}member.value='';cost.value=String(targetInfo.budget?.maxEstimatedCostUsd??'');duration.value=String(Math.max(1,Math.floor((targetInfo.budget?.maxDurationMs??0)/60000)));tokens.value=targetInfo.budget?.maxTotalTokens===undefined?'':String(targetInfo.budget.maxTotalTokens);scope.checked=false;element('voice-members').textContent=(targetInfo.members??[]).map(member=>member.name+' · '+member.id+'@'+member.revision+' · '+member.workspace).join('\n');}
}
function selectedTarget(){
  if(!targetInfo)throw new Error('先读取原通话目标。');if(targetInfo.kind==='chat')return {kind:'chat'};
  const selected=targetInfo.members?.find(row=>row.id===member.value),amount=Number(cost.value),time=Number(duration.value),tokenLimit=tokens.value?Number(tokens.value):undefined;
  if(!selected||!scope.checked||!Number.isFinite(amount)||amount<=0||amount>1000||!Number.isInteger(time)||time<1||time>1440||tokenLimit!==undefined&&(!Number.isSafeInteger(tokenLimit)||tokenLimit<1))throw new Error('明确选择原成员、确认项目范围并填写有效的总工作预算。');
  return {kind:'room',roomRevision:targetInfo.roomRevision,memberId:selected.id,memberRevision:selected.revision,budget:{maxEstimatedCostUsd:amount,maxDurationMs:time*60000,...(tokenLimit===undefined?{}:{maxTotalTokens:tokenLimit})},scope:targetInfo.members!.map(({id,revision,workspace})=>({id,revision,workspace}))};
}
function message(value:string){status.textContent=value;}
async function request(path:string,input?:unknown){
  const response=await fetch('/voice-call'+path,{method:input===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(input===undefined?{}:{body:JSON.stringify(input)})});
  const data=await response.json();if(!response.ok)throw new Error(data.error||'The voice request failed.');return data;
}
async function stop(){
  if(timer)clearInterval(timer);if(expires)clearTimeout(expires);timer=undefined;expires=undefined;
  const previous=link;engine?.end();engine=undefined;link=undefined;end.disabled=true;mute.disabled=true;interrupt.disabled=true;start.disabled=false;targetSettings.disabled=false;mute.textContent='静音';mute.setAttribute('aria-pressed','false');
  if(previous)try{await previous.end(Math.floor((Date.now()-began)/1000));message('通话已结束。');}catch(error){message(error instanceof Error?error.message:'通话已结束，记录未保存。');}
}
start.addEventListener('click',async()=>{
  start.disabled=true;message('正在连接语音服务…');
  try{
    const target=selectedTarget();targetSettings.disabled=true;
    const call=crypto.randomUUID();began=Date.now();after=undefined;seen=new Set();lines.replaceChildren();
    link=new CallLink(call,async(path,input)=>{const value=await request(path,path.endsWith('/start')?{target}:input);if(path.endsWith('/start')){const session=value as {expiresAt:number;cursor:number|null};if(after===undefined&&session.cursor!==null)after=session.cursor;if(expires)clearTimeout(expires);expires=setTimeout(()=>void stop(),Math.max(1,session.expiresAt-Date.now()));}return value;});
    const rendered=new Map<string,HTMLElement>();
    link.onLine=line=>{let item=rendered.get(line.id);if(!item){item=document.createElement('p');rendered.set(line.id,item);lines.append(item);}item.textContent=(line.from==='user'?'你：':'语音：')+line.text;item.scrollIntoView({block:'nearest'});};
    const session=await link.prepare();
    engine=session.provider==='gemini'?new GeminiLiveEngine(session.model,session.voice,false,link):new OpenAIRealtimeEngine(session.model,session.voice,link);const current=engine;
    current.subscribe(()=>{if(engine!==current)return;const phases={starting:'正在连接…',listening:'正在听',speaking:'正在说',reconnecting:'正在重新连接…',failed:'连接失败'};message(current.failure||phases[current.phase]);if(current.phase==='failed')void stop();});
    end.disabled=false;mute.disabled=false;interrupt.disabled=false;
    await current.start();
    if(current.phase==='failed'||engine!==current)return;
    timer=setInterval(async()=>{
      if(polling||!link||engine!==current)return;polling=true;
      try{const view=await link.state(after);after=view.cursor??after;
        for(const item of view.messages)if(!seen.has(item.sequence)){seen.add(item.sequence);current.speak(item.text);}
        if(view.notice&&status.dataset.notice!==view.notice){status.dataset.notice=view.notice;current.announce(view.notice);}
        else if(!view.notice)delete status.dataset.notice;
      }catch(error){message(error instanceof Error?error.message:'读取原会话失败。');}finally{polling=false;}
    },1800);
  }catch(error){await stop();message(error instanceof Error?error.message:'无法开始通话。');}
});
end.addEventListener('click',()=>void stop());
mute.addEventListener('click',()=>{if(!engine)return;engine.muted=!engine.muted;mute.textContent=engine.muted?'取消静音':'静音';mute.setAttribute('aria-pressed',String(engine.muted));});
interrupt.addEventListener('click',()=>engine?.interrupt());
window.addEventListener('pagehide',()=>{engine?.end();if(timer)clearInterval(timer);if(expires)clearTimeout(expires);});
(async()=>{
  try{const ticket=location.hash.slice(1);history.replaceState(null,'',location.pathname);const response=await fetch('/voice-call/session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ticket})});const data=await response.json();if(!response.ok)throw new Error(data.error||'请从 Kada 重新打开通话。');token=data.token;await loadTarget();start.disabled=false;message('准备就绪。核对原目标，点击开始后请求麦克风并连接已配置的实时语音服务。');}
  catch(error){message(error instanceof Error?error.message:'请重新打开。');}
})();
