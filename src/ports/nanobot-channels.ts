// Adapted from HKUDS/nanobot@7379c99f71413bdf13bc6644d5a478fda6be990b (MIT).
// Original methods and license are retained in third_party/nanobot/SOURCES.json.
export type DomesticMedia = { channel: 'feishu'; key: string; type: 'file' | 'image'; name: string } |
  { channel: 'dingtalk'; downloadCode: string; name: string } |
  { channel: 'wecom'; url: string; aesKey?: string; name: string };
export type DomesticMessage = { id: string; text: string; replyTo?: string; media: DomesticMedia[] };
const record = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const string = (value: unknown) => typeof value === 'string' ? value : '';
const items = (value: unknown): unknown[] => Array.isArray(value) ? value : [];

// nanobot feishu/runtime.py:_extract_post_content: preserve its block/language preference and element order.
export function feishuPost(content: Record<string, unknown>) {
  const root = content.post ? record(content.post) : content;
  const blocks = [root, ...['zh_cn', 'en_us', 'ja_jp'].map(key => record(root[key])), ...Object.values(root).map(record)];
  for (const block of blocks) {
    if (!Array.isArray(block.content)) continue;
    const texts = string(block.title) ? [string(block.title)] : [], media: DomesticMedia[] = [];
    for (const row of items(block.content)) for (const value of items(row)) {
      const element = record(value), tag = element.tag;
      if (tag === 'text' || tag === 'a') texts.push(string(element.text));
      else if (tag === 'at') texts.push('@' + (string(element.user_name) || 'user'));
      else if (tag === 'code_block') texts.push('\n```' + string(element.language) + '\n' + string(element.text) + '\n```\n');
      else if (tag === 'img' && string(element.image_key)) media.push({ channel: 'feishu', key: string(element.image_key), type: 'image', name: 'image.png' });
      else if (tag === 'file' && string(element.file_key)) media.push({ channel: 'feishu', key: string(element.file_key), type: 'file', name: string(element.file_name) || 'attachment' });
    }
    const text = texts.join(' ').trim();
    if (text || media.length) return { text, media };
  }
  return { text: '', media: [] as DomesticMedia[] };
}

export function feishuMessage(raw: unknown, userId: string): DomesticMessage | undefined {
  const event = record(raw), sender = record(event.sender), message = record(event.message);
  if (sender.sender_type !== 'user' || record(sender.sender_id).open_id !== userId || message.chat_type !== 'p2p' || !string(message.message_id)) return;
  let content: Record<string, unknown>;
  try { content = record(JSON.parse(string(message.content))); } catch { return; }
  const type = message.message_type;
  const parsed = type === 'post' ? feishuPost(content) : { text: type === 'text' ? string(content.text) : '', media: [] as DomesticMedia[] };
  if ((type === 'file' || type === 'image') && string(content[type === 'image' ? 'image_key' : 'file_key'])) parsed.media.push({
    channel: 'feishu', key: string(content[type === 'image' ? 'image_key' : 'file_key']), type,
    name: type === 'image' ? 'image.png' : string(content.file_name) || 'attachment',
  });
  if (!parsed.text.trim() && !parsed.media.length) return;
  return { id: string(message.message_id), ...parsed, ...(string(message.parent_id) ? { replyTo: string(message.parent_id) } : {}) };
}

// nanobot dingtalk/runtime.py:NanobotDingTalkHandler.process, including independent rich-text files.
export function dingTalkMessage(raw: unknown, userId: string): DomesticMessage | undefined {
  const message = record(raw);
  if (message.conversationType !== '1' || (message.senderStaffId || message.senderId) !== userId || !string(message.msgId)) return;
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
  return { id: string(message.msgId), text, media };
}

// nanobot wecom/runtime.py:_process_message: private sender, voice transcript, mixed text and encrypted media.
export function wecomMessage(raw: unknown, userId: string, appId: string): DomesticMessage | undefined {
  const body = record(raw);
  if (body.chattype !== 'single' || record(body.from).userid !== userId || body.aibotid !== appId || !string(body.msgid)) return;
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
  return { id: string(body.msgid), text: text.filter(Boolean).join('\n'), media };
}
