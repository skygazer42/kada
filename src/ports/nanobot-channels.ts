// Adapted from HKUDS/nanobot@7379c99f71413bdf13bc6644d5a478fda6be990b (MIT).
// Original methods and license are retained in third_party/nanobot/SOURCES.json.
import type { DomesticGroupConfig,DomesticChannelConfig } from '../config.js';
export type DomesticMedia = { channel: 'feishu'; key: string; type: 'file' | 'image'; name: string } |
  { channel: 'dingtalk'; downloadCode: string; name: string } |
  { channel: 'wecom'; url: string; aesKey?: string; name: string };
export type DomesticMessage = { id: string; text: string; replyTo?: string; media: DomesticMedia[]; senderId?: string; routeId?:string };
export function domesticRoutes(settings:DomesticChannelConfig):{id:string;settings:DomesticChannelConfig}[] {
  const groups=settings.groups??(settings.group?[settings.group]:undefined);
  return groups?groups.map(group=>({id:'group:'+group.chatId,settings:{appId:settings.appId,userId:group.approverUserId??settings.userId,
    secretEnv:settings.secretEnv,pairingTokenEnv:group.pairingTokenEnv??settings.pairingTokenEnv,group}})):[{id:'private',settings}];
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
  const parsed = type === 'post' ? feishuPost(content, group?.botOpenId) : { text: type === 'text' ? string(content.text) : '', media: [] as DomesticMedia[] };
  if (group) for (const mention of mentions) {
    const key = string(mention.key), text = parsed.text.trimStart();
    if (record(mention.id).open_id === group.botOpenId && key && text.startsWith(key) && !/[A-Za-z0-9_]/.test(text.charAt(key.length))) parsed.text = text.slice(key.length).trimStart();
  }
  if ((type === 'file' || type === 'image') && string(content[type === 'image' ? 'image_key' : 'file_key'])) parsed.media.push({
    channel: 'feishu', key: string(content[type === 'image' ? 'image_key' : 'file_key']), type,
    name: type === 'image' ? 'image.png' : string(content.file_name) || 'attachment',
  });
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
  if (message.msgtype === 'richText') for (const value of items(content.richText)) {
    const item = record(value), body = string(item.text).trim();
    if (body) {
      const formatted = item.type === 'bold' ? '**' + body + '**' : item.type === 'italic' ? '*' + body + '*'
        : item.type === 'inlineCode' ? '`' + body + '`' : item.type === 'pre' ? '```\n' + body + '\n```' : body;
      text = (text + ' ' + formatted).trim();
    }
    if (string(item.downloadCode)) media.push({ channel: 'dingtalk', downloadCode: string(item.downloadCode), name: string(item.fileName) || 'attachment' });
  }
  if ((message.msgtype === 'picture' || message.msgtype === 'file') && string(content.downloadCode || message.downloadCode)) media.push({
    channel: 'dingtalk', downloadCode: string(content.downloadCode || message.downloadCode),
    name: string(content.fileName || message.fileName) || (message.msgtype === 'picture' ? 'image.jpg' : 'attachment'),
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
    else if (item.msgtype === 'voice') text.push(string(record(item.voice).content));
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
