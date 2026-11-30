import { OpenAIRealtimeEngine } from './ports/openai-realtime-engine.js';
import { GeminiLiveEngine } from './ports/gemini-live-engine.js';
import type { VoiceEngine } from './ports/voice-browser.js';
import { CallLink } from './ports/voice-call-link.js';

const element=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T;
const status=element('voice-status'),start=element<HTMLButtonElement>('voice-start'),end=element<HTMLButtonElement>('voice-end'),mute=element<HTMLButtonElement>('voice-mute'),interrupt=element<HTMLButtonElement>('voice-interrupt'),lines=element('voice-lines');
let token='',engine:VoiceEngine|undefined,link:CallLink|undefined,timer:ReturnType<typeof setInterval>|undefined,expires:ReturnType<typeof setTimeout>|undefined,polling=false,after:number|undefined,seen=new Set<number>(),began=0;
function message(value:string){status.textContent=value;}
async function request(path:string,input?:unknown){
  const response=await fetch('/voice-call'+path,{method:input===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(input===undefined?{}:{body:JSON.stringify(input)})});
  const data=await response.json();if(!response.ok)throw new Error(data.error||'The voice request failed.');return data;
}
async function stop(){
  if(timer)clearInterval(timer);if(expires)clearTimeout(expires);timer=undefined;expires=undefined;
  const previous=link;engine?.end();engine=undefined;link=undefined;end.disabled=true;mute.disabled=true;interrupt.disabled=true;start.disabled=false;mute.textContent='静音';mute.setAttribute('aria-pressed','false');
  if(previous)try{await previous.end(Math.floor((Date.now()-began)/1000));message('通话已结束。');}catch(error){message(error instanceof Error?error.message:'通话已结束，记录未保存。');}
}
start.addEventListener('click',async()=>{
  start.disabled=true;message('正在连接语音服务…');
  try{
    const call=crypto.randomUUID();began=Date.now();after=undefined;seen=new Set();lines.replaceChildren();
    link=new CallLink(call,async(path,input)=>{const value=await request(path,input);if(path.endsWith('/start')){const session=value as {expiresAt:number;cursor:number|null};if(after===undefined&&session.cursor!==null)after=session.cursor;if(expires)clearTimeout(expires);expires=setTimeout(()=>void stop(),Math.max(1,session.expiresAt-Date.now()));}return value;});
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
  try{const ticket=location.hash.slice(1);history.replaceState(null,'',location.pathname);const response=await fetch('/voice-call/session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ticket})});const data=await response.json();if(!response.ok)throw new Error(data.error||'请从 Kada 重新打开通话。');token=data.token;start.disabled=false;message('准备就绪。点击开始后请求麦克风并连接已配置的实时语音服务。');}
  catch(error){message(error instanceof Error?error.message:'请重新打开。');}
})();
