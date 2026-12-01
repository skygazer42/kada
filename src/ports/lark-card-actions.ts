// Uses actual @larksuiteoapi/node-sdk 1.77.0 normalizeCardAction/InteractiveCard callback contract (MIT).
// Fixed source/retained SDK excerpts and Rakazo transport comparison: third_party/LarkSdk/CARD-ACTION-SOURCES.json.
import { createHash } from 'node:crypto';
import type { CardActionEvent,InteractiveCard } from '@larksuiteoapi/node-sdk';
import type { DomesticChannelConfig } from '../config.js';
import type { ChannelAction } from '../paired-channel.js';
import { domesticRoutes,type DomesticMessage } from './nanobot-channels.js';

export type DomesticCardAction={kind:'confirm';routeId:string;sendId:string}|{kind:'answer';routeId:string;sendId:string;option:number};
const text=(value:unknown,maximum:number)=>typeof value==='string'&&value.length>0&&value.length<=maximum&&!/[\p{Cc}\u2028\u2029]/u.test(value);
export function larkActionCard(content:string,action:ChannelAction,sendId:string,routeId:string):InteractiveCard{
  if(!/^[a-f0-9]{64}$/.test(sendId)||!text(routeId,300)||content.length>3000)throw new Error('Original card target is unavailable.');
  const value=(kind:'confirm'|'answer',option?:number)=>({kada:'paired-action-v1',routeId,sendId,kind,...(option===undefined?{}:{option})});
  const buttons:NonNullable<InteractiveCard['elements']>=[{tag:'div',text:{tag:'plain_text',content}}];
  if(action.kind==='confirm')buttons.push({tag:'action',actions:[{tag:'button',type:'primary',text:{tag:'plain_text',content:'确认原任务简报'},value:value('confirm')}]});
  else{
    const options=(action.options??[]).slice(0,6);
    for(let index=0;index<options.length;index++){const option=options[index]!;if(!option.trim()||option.length>4000)continue;buttons.push({tag:'action',actions:[{tag:'button',text:{tag:'plain_text',content:option.slice(0,160)},value:value('answer',index)}]});}
  }
  buttons.push({tag:'note',elements:[{tag:'plain_text',content:action.kind==='confirm'?'/confirm '+sendId:'/answer '+sendId+' <答复内容>（可自由填写；此卡仅答复原问题）'}]});
  return {config:{wide_screen_mode:true,enable_forward:false,update_multi:true},elements:buttons};
}

/** SDK normalized event IDs/operator/context are kept separate from untrusted action values. */
export function larkCardMessage(event:CardActionEvent,settings:DomesticChannelConfig):DomesticMessage|undefined{
  if(!text(event.messageId,256)||!text(event.chatId,256)||!text(event.operator?.openId,160)||event.action?.tag!=='button'||!event.action.value||typeof event.action.value!=='object'||Array.isArray(event.action.value))return;
  const value=event.action.value as Record<string,unknown>,kind=value.kind;
  if(value.kada!=='paired-action-v1'||!text(value.routeId,300)||typeof value.sendId!=='string'||!/^[a-f0-9]{64}$/.test(value.sendId)||(kind!=='confirm'&&kind!=='answer'))return;
  const allowed=kind==='confirm'?['kada','routeId','sendId','kind']:['kada','routeId','sendId','kind','option'];
  if(Object.keys(value).length!==allowed.length||Object.keys(value).some(key=>!allowed.includes(key))||kind==='answer'&&(!Number.isSafeInteger(value.option)||Number(value.option)<0||Number(value.option)>5))return;
  const route=domesticRoutes(settings).find(route=>route.id===value.routeId);if(!route||event.operator.openId!==route.settings.userId||route.settings.group&&event.chatId!==route.settings.group.chatId)return;
  const action:DomesticCardAction=kind==='confirm'?{kind,routeId:route.id,sendId:value.sendId}:{kind,routeId:route.id,sendId:value.sendId,option:Number(value.option)};
  const id='card-'+createHash('sha256').update(JSON.stringify([route.id,event.messageId,event.chatId,event.operator.openId,action])).digest('hex');
  return {id,text:'',replyTo:event.messageId,media:[],senderId:event.operator.openId,routeId:route.id,cardAction:action};
}
