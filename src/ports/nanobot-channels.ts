// Adapted from HKUDS/nanobot@7379c99f71413bdf13bc6644d5a478fda6be990b (MIT).
// Original methods and license are retained in third_party/nanobot/SOURCES.json.
import type { DomesticGroupConfig,DomesticChannelConfig } from '../config.js';
import { extname } from 'node:path';
import type { DomesticCardAction } from './lark-card-actions.js';
export type DomesticMedia = { channel: 'feishu'; key: string; type: 'file' | 'image'; name: string } |
  { channel: 'dingtalk'; downloadCode: string; name: string } |
  { channel: 'wecom'; url: string; aesKey?: string; name: string };
export type DomesticMessage = { id: string; text: string; replyTo?: string; media: DomesticMedia[]; senderId?: string; routeId?:string;cardAction?:DomesticCardAction };
export function domesticRoutes(settings:DomesticChannelConfig):{id:string;settings:DomesticChannelConfig}[] {
  const groups=settings.groups??(settings.group?[settings.group]:[]);
  if(!groups.length&&settings.privateChats===undefined)return [{id:'private',settings}];
  return [...groups.map(group=>({id:'group:'+group.chatId,settings:{appId:settings.appId,userId:group.approverUserId??settings.userId,
    secretEnv:settings.secretEnv,pairingTokenEnv:group.pairingTokenEnv??settings.pairingTokenEnv,group}})),
    ...(settings.privateChats??[]).map(chat=>({id:'private:'+chat.userId,settings:{appId:settings.appId,secretEnv:settings.secretEnv,...chat}}))];
}
export function routedDomesticMessage(channel:'feishu'|'dingtalk'|'wecom',raw:unknown,settings:DomesticChannelConfig):DomesticMessage|undefined {
  for(const route of domesticRoutes(settings)) {
    const config=route.settings,message=channel==='feishu'?feishuMessage(raw,config.userId,config.group):channel==='dingtalk'?dingTalkMessage(raw,config.userId,config.group):wecomMessage(raw,config.userId,config.appId,config.group);
    if(message)return {...message,routeId:route.id};
  }
  return;
}
const record = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const string = (value: unknown) => typeof value === 'string' ? value : '';
const items = (value: unknown): unknown[] => Array.isArray(value) ? value : [];

// nanobot Feishu _IMAGE_EXTS/_AUDIO_EXTS/_VIDEO_EXTS/_FILE_TYPE_MAP and DingTalk _guess_upload_type.
export function feishuMediaType(path:string):{fileType:'opus'|'mp4'|'pdf'|'doc'|'xls'|'ppt'|'stream';messageType:'image'|'audio'|'media'|'file'}{
  const extension=extname(path).toLowerCase(),types:Record<string,'opus'|'mp4'|'pdf'|'doc'|'xls'|'ppt'>={'.opus':'opus','.mp4':'mp4','.pdf':'pdf','.doc':'doc','.docx':'doc','.xls':'xls','.xlsx':'xls','.ppt':'ppt','.pptx':'ppt'};
  return {fileType:types[extension]??'stream',messageType:['.png','.jpg','.jpeg','.gif','.bmp','.webp','.ico','.tiff','.tif'].includes(extension)?'image':extension==='.opus'?'audio':['.mp4','.mov','.avi'].includes(extension)?'media':'file'};
}
export function dingTalkMediaType(path:string):'image'|'voice'|'video'|'file'{const extension=extname(path).toLowerCase();return ['.jpg','.jpeg','.png','.gif','.bmp','.webp'].includes(extension)?'image':['.amr','.mp3','.wav','.ogg','.m4a','.aac'].includes(extension)?'voice':['.mp4','.mov','.avi','.mkv','.webm'].includes(extension)?'video':'file';}
export function wecomMediaType(path:string):'image'|'voice'|'video'|'file'{const type=dingTalkMediaType(path),extension=extname(path).toLowerCase();return type==='image'?'image':extension==='.amr'?'voice':extension==='.mp4'?'video':'file';}

// nanobot _extract_interactive_content/_extract_element_content; bounded visible content only, never card action values.
export function feishuCard(content:Record<string,unknown>){
  let remaining=512,length=0,limited=false;const parts:string[]=[];
  function add(value:unknown){const text=string(value).trim();if(!text||limited)return;if(length+text.length>16000){parts.push(text.slice(0,Math.max(0,16000-length)));limited=true;}else{parts.push(text);length+=text.length+1;}}
  function enter(depth:number){if(limited)return false;if(depth>12||--remaining<0){limited=true;return false;}return true;}
  function label(value:unknown){return typeof value==='string'?value:string(record(value).content)||string(record(value).text);}
  function cellText(value:unknown,depth:number):string{if(Array.isArray(value)){const text:string[]=[];for(const cell of value){if(!enter(depth))break;if(typeof cell==='string'||typeof cell==='number'||typeof cell==='boolean')text.push(String(cell));}return text.join(' ');}return typeof value==='string'||typeof value==='number'||typeof value==='boolean'?String(value):'';}
  function element(value:unknown,depth:number){
    if(!enter(depth))return;const item=record(value),tag=item.tag;
    if(tag==='markdown'||tag==='lark_md'||tag==='plain_text')add(item.content);
    else if(tag==='text')add(item.text);
    else if(tag==='div'){add(label(item.text));for(const field of items(item.fields)){if(!enter(depth+1))break;add(label(record(field).text));}}
    else if(tag==='a'){if(string(item.href))add('link: '+item.href);add(label(item.text));}
    else if(tag==='button'){add(label(item.text));const url=string(item.url)||string(record(item.multi_url).url);if(url)add('link: '+url);}
    else if(tag==='img')add(label(item.alt)||'[image]');
    else if(tag==='column_set'){for(const column of items(item.columns)){if(!enter(depth+1))break;for(const child of items(record(column).elements)){if(limited)break;element(child,depth+2);}}}
    else if(tag==='table'){
      const columns:{name:string;title:string}[]=[];for(const column of items(item.columns)){if(!enter(depth+1))break;const row=record(column),name=string(row.name);if(name)columns.push({name,title:string(row.display_name)||name});}
      if(columns.length)add(columns.map(column=>column.title).join(' | '));
      for(const row of items(item.rows)){if(!enter(depth+1))break;add(columns.map(column=>cellText(record(row)[column.name],depth+2)).join(' | '));}
    }else for(const child of items(item.elements)){if(limited)break;element(child,depth+1);}
  }
  function card(value:Record<string,unknown>,depth:number){
    if(!enter(depth))return;
    if(typeof value.user_dsl==='string'&&value.user_dsl.trim()){
      const before=parts.length;try{card(record(JSON.parse(value.user_dsl)),depth+1);}catch(error){if(!(error instanceof SyntaxError))throw error;}
      if(parts.length>before||limited)return;
    }
    const title=label(value.title);if(title)add('title: '+title);
    for(const item of items(value.elements)){if(limited)break;if(Array.isArray(item)){for(const child of item){if(limited)break;element(child,depth+1);}}else element(item,depth+1);}
    for(const item of items(record(value.body).elements)){if(limited)break;element(item,depth+1);}
    if(value.card&&typeof value.card==='object')card(record(value.card),depth+1);
    const header=label(record(value.header).title);if(header)add('title: '+header);
  }
  card(content,0);if(limited)parts.push('[卡片内容超过读取上限，请发送需要处理的原文。]');return parts.join('\n');
}
function feishuSharedContent(type:unknown,content:Record<string,unknown>){
  if(type==='interactive')return '[飞书卡片]\n'+(feishuCard(content)||'[无可读正文]');
  if(type==='share_chat')return '[shared chat: '+string(content.chat_id)+']';
  if(type==='share_user')return '[shared user: '+string(content.user_id)+']';
  if(type==='share_calendar_event')return '[shared calendar event: '+string(content.event_key)+']';
  if(type==='merge_forward')return '[merged forward messages]';
  return '';
}

// nanobot feishu/runtime.py:_extract_post_content: preserve its block/language preference and element order.
export function feishuPost(content: Record<string, unknown>, botOpenId?: string) {
  const root = content.post ? record(content.post) : content;
  const blocks = [root, ...['zh_cn', 'en_us', 'ja_jp'].map(key => record(root[key])), ...Object.values(root).map(record)];
  const attachments: Extract<DomesticMedia, { channel: 'feishu' }>[] = [], folders: string[] = [];
  // nanobot _extract_post_attachments: files may sit outside the post's content rows.
  const fileBlock = blocks.find(block => Object.hasOwn(block, 'files'));
  for (const value of items(fileBlock?.files)) {
    const file = record(value);
    if (file.is_folder === true) folders.push('[文件夹，未下载：' + (string(file.file_name) || 'folder') + ']');
    else if (string(file.file_key)) attachments.push({ channel: 'feishu', key: string(file.file_key), type: 'file', name: string(file.file_name) || 'attachment' });
  }
  for (const block of blocks) {
    if (!Array.isArray(block.content)) continue;
    const texts = string(block.title) ? [string(block.title)] : [], media: DomesticMedia[] = [];
    for (const row of items(block.content)) for (const value of items(row)) {
      const element = record(value), tag = element.tag;
      if (tag === 'text' || tag === 'a') texts.push(string(element.text));
      else if (tag === 'at' && (!botOpenId || element.user_id !== botOpenId)) texts.push('@' + (string(element.user_name) || 'user'));
      else if (tag === 'code_block') texts.push('\n```' + string(element.language) + '\n' + string(element.text) + '\n```\n');
      else if (tag === 'img' && string(element.image_key)) media.push({ channel: 'feishu', key: string(element.image_key), type: 'image', name: 'image.png' });
      else if (tag === 'file' && string(element.file_key)) media.push({ channel: 'feishu', key: string(element.file_key), type: 'file', name: string(element.file_name) || 'attachment' });
    }
    const text = [...texts, ...folders].join(' ').trim();
    for (const file of attachments) if (!media.some(item => item.channel === 'feishu' && item.key === file.key)) media.push(file);
    if (text || media.length) return { text, media };
  }
  return { text: folders.join('\n'), media: attachments };
}

export function feishuMessage(raw: unknown, userId: string, group?: DomesticGroupConfig): DomesticMessage | undefined {
  const event = record(raw), sender = record(event.sender), message = record(event.message);
  const senderId = string(record(sender.sender_id).open_id), mentions = items(message.mentions).map(record);
  if (sender.sender_type !== 'user' || !string(message.message_id)) return;
  if (group ? message.chat_type !== 'group' || message.chat_id !== group.chatId || !group.allowedUserIds.includes(senderId) ||
    !mentions.some(mention => record(mention.id).open_id === group.botOpenId) : senderId !== userId || message.chat_type !== 'p2p') return;
  let content: Record<string, unknown>;
  try { content = record(JSON.parse(string(message.content))); } catch { return; }
  const type = message.message_type;
  const parsed = type === 'post' ? feishuPost(content, group?.botOpenId) : { text: type === 'text' ? string(content.text) : feishuSharedContent(type,content), media: [] as DomesticMedia[] };
  if (group) for (const mention of mentions) {
    const key = string(mention.key), text = parsed.text.trimStart();
    if (record(mention.id).open_id === group.botOpenId && key && text.startsWith(key) && !/[A-Za-z0-9_]/.test(text.charAt(key.length))) parsed.text = text.slice(key.length).trimStart();
  }
  if (['file','image','audio','media'].includes(string(type)) && string(content[type === 'image' ? 'image_key' : 'file_key'])){
    let name=type==='image'?'image.png':string(content.file_name)||(type==='audio'?'audio.ogg':type==='media'?'video.mp4':'attachment');
    if(type==='audio'&&!/\.(opus|ogg|oga)$/i.test(name))name+='.ogg';
    parsed.media.push({channel:'feishu',key:string(content[type==='image'?'image_key':'file_key']),type:type==='image'?'image':'file',name});
  }
  if (!parsed.text.trim() && !parsed.media.length) return;
  return { id: string(message.message_id), ...parsed, ...(group ? { senderId } : {}), ...(string(message.parent_id) ? { replyTo: string(message.parent_id) } : {}) };
}

// nanobot dingtalk/runtime.py:NanobotDingTalkHandler.process, including independent rich-text files.
export function dingTalkMessage(raw: unknown, userId: string, group?: DomesticGroupConfig): DomesticMessage | undefined {
  const message = record(raw);
  const senderId = string(message.senderStaffId || message.senderId);
  if (!string(message.msgId) || (group ? message.conversationType !== '2' || (message.conversationId || message.openConversationId) !== group.chatId ||
    !group.allowedUserIds.includes(senderId) || message.isInAtList !== true : message.conversationType !== '1' || senderId !== userId)) return;
  const content = record(message.content), media: DomesticMedia[] = [];
  let text = string(record(message.text).content).trim() || string(content.recognition).trim();
  if(message.msgtype==='audio'&&text)text='[语音转写]\n'+text;
  if (message.msgtype === 'richText') for (const value of items(content.richText)) {
    const item = record(value), body = string(item.text).trim();
    if (body) {
      const formatted = item.type === 'bold' ? '**' + body + '**' : item.type === 'italic' ? '*' + body + '*'
        : item.type === 'inlineCode' ? '`' + body + '`' : item.type === 'pre' ? '```\n' + body + '\n```' : body;
      text = (text + ' ' + formatted).trim();
    }
    if (string(item.downloadCode)) media.push({ channel: 'dingtalk', downloadCode: string(item.downloadCode), name: string(item.fileName) || 'attachment' });
  }
  if (['picture','file','audio','video'].includes(string(message.msgtype)) && string(content.downloadCode || message.downloadCode)) media.push({
    channel: 'dingtalk', downloadCode: string(content.downloadCode || message.downloadCode),
    name: string(content.fileName || message.fileName) || (message.msgtype === 'picture' ? 'image.jpg' : message.msgtype==='audio'?'audio.amr':message.msgtype==='video'?'video.mp4':'attachment'),
  });
  if (!text && !media.length) return;
  return { id: string(message.msgId), text, media, ...(group ? { senderId } : {}) };
}

// nanobot wecom/runtime.py:_process_message: private sender, voice transcript, mixed text and encrypted media.
export function wecomMessage(raw: unknown, userId: string, appId: string, group?: DomesticGroupConfig): DomesticMessage | undefined {
  const body = record(raw);
  const senderId = string(record(body.from).userid);
  if (body.aibotid !== appId || !string(body.msgid) || (group ? body.chattype !== 'group' || body.chatid !== group.chatId ||
    !group.allowedUserIds.includes(senderId) : body.chattype !== 'single' || senderId !== userId)) return;
  const text: string[] = [], media: DomesticMedia[] = [];
  const add = (item: Record<string, unknown>) => {
    if (item.msgtype === 'text') text.push(string(record(item.text).content));
    else if (item.msgtype === 'voice'&&string(record(item.voice).content)) text.push('[语音转写]\n'+string(record(item.voice).content));
    else if (item.msgtype === 'image' || item.msgtype === 'file') {
      const file = record(item[item.msgtype]);
      if (string(file.url)) media.push({ channel: 'wecom', url: string(file.url), ...(string(file.aeskey) ? { aesKey: string(file.aeskey) } : {}),
        name: string(file.name) || (item.msgtype === 'image' ? 'image.png' : 'attachment') });
    }
  };
  if (body.msgtype === 'mixed') items(record(body.mixed).msg_item).forEach(item => add(record(item)));
  else add(body);
  if (!text.join('').trim() && !media.length) return;
  return { id: string(body.msgid), text: text.filter(Boolean).join('\n'), media, ...(group ? { senderId } : {}) };
}
