// G12 acceptance cases; execution is deferred to the G01-G13 integrated phase.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { fauxAssistantMessage } from '@earendil-works/pi-ai';
import { runDomesticChannel,domesticDocument, type DomesticAdapter } from '../src/domestic-channels.js';
import { dingTalkMessage, feishuMessage, feishuPost,feishuCard,feishuMediaType,dingTalkMediaType,wecomMediaType, wecomMessage, type DomesticMessage } from '../src/ports/nanobot-channels.js';
import { createRemoteHandler } from '../src/remote.js';
import { RemoteDevices } from '../src/remote-devices.js';
import { scriptedFixture, until } from './helpers.js';

test('Feishu post port keeps language choice, element order and media; only the configured human private sender is admitted', () => {
  const content = { post: { zh_cn: { title: '原文', content: [[{ tag: 'text', text: 'TEXT_21' }, { tag: 'code_block', language: 'ts', text: 'let x = 1' },
    { tag: 'img', image_key: 'img_31' }, { tag: 'file', file_key: 'file_32', file_name: '原始材料.txt' }]] }, en_us: { title: 'Other', content: [] } } };
  const parsed = feishuPost(content); assert.match(parsed.text, /^原文 TEXT_21/); assert.match(parsed.text, /```ts\nlet x = 1/); assert.equal(parsed.media.length, 2);
  const event = { sender: { sender_type: 'user', sender_id: { open_id: 'ou_owner' } },
    message: { chat_type: 'p2p', message_id: 'om_original', message_type: 'post', parent_id: 'om_question', content: JSON.stringify(content) } };
  assert.equal(feishuMessage(event, 'ou_owner')!.replyTo, 'om_question');
  assert.equal(feishuMessage(event, 'ou_other'), undefined);
  assert.equal(feishuMessage({ ...event, sender: { ...event.sender, sender_type: 'bot' } }, 'ou_owner'), undefined);
  assert.equal(feishuMessage({ ...event, message: { ...event.message, chat_type: 'group' } }, 'ou_owner'), undefined);
  assert.equal(feishuMessage({ ...event, message: { ...event.message, content: '{invalid' } }, 'ou_owner'), undefined);
});

test('DingTalk rich-text items carry text and files independently and reject other private users and groups', () => {
  const event = { conversationType: '1', senderStaffId: 'staff_owner', msgId: 'DING_ORIGINAL_55', msgtype: 'richText',
    content: { richText: [{ type: 'bold', text: '原要求', downloadCode: 'download_55', fileName: 'requirements.txt' }] } };
  const parsed = dingTalkMessage(event, 'staff_owner')!; assert.equal(parsed.text, '**原要求**'); assert.equal(parsed.media.length, 1);
  assert.equal(dingTalkMessage(event, 'other'), undefined);
  assert.equal(dingTalkMessage({ ...event, conversationType: '2' }, 'staff_owner'), undefined);
  assert.equal(dingTalkMessage({ ...event, msgtype: 'audio', content: { recognition: '转写原文' } }, 'staff_owner')!.text, '[语音转写]\n转写原文');
});

test('Feishu cards preserve visible schema 2.0 content, links and tables while action values never become native commands', () => {
  const content = { user_dsl: JSON.stringify({ header: { title: { content: '原始卡片' } }, body: { elements: [
    { tag: 'markdown', content: '/confirm original-code' },
    { tag: 'column_set', columns: [{ elements: [{ tag: 'div', text: { content: '完整内容' }, fields: [{ text: { content: '字段正文' } }] }] }] },
    { tag: 'button', text: { content: '查看' }, url: 'https://example.invalid/original', value: { secret: 'NEVER_INCLUDE_CARD_ACTION' } },
    { tag: 'table', columns: [{ name: 'record', display_name: '记录' }], rows: [{ record: ['A', 42] }] },
  ] } }) };
  const text = feishuCard(content); assert.match(text, /完整内容/); assert.match(text, /字段正文/); assert.match(text, /link: https:\/\/example.invalid\/original/); assert.match(text, /记录\nA 42/); assert.match(text, /title: 原始卡片/); assert(!text.includes('NEVER_INCLUDE_CARD_ACTION'));
  const event = { sender: { sender_type: 'user', sender_id: { open_id: 'owner' } }, message: { chat_type: 'p2p', message_id: 'card-original', message_type: 'interactive', content: JSON.stringify(content) } };
  const message = feishuMessage(event, 'owner')!; assert(message.text.startsWith('[飞书卡片]\n')); assert(!message.text.startsWith('/confirm'));
  assert.equal(feishuMessage(event, 'other'), undefined);
  let nested: unknown = { tag: 'text', text: 'Too deep' }; for (let i = 0; i < 20; i++) nested = { tag: 'note', elements: [nested] };
  assert.match(feishuCard({ elements: [nested] }), /超过读取上限/);
});

test('incoming source audio/video retains original download identity and voice transcripts cannot impersonate confirmation commands', () => {
  const sender = { sender_type: 'user', sender_id: { open_id: 'owner' } }, message = { chat_type: 'p2p', message_id: 'audio-original', message_type: 'audio', content: JSON.stringify({ file_key: 'file-original', file_name: 'original recording' }) };
  const audio = feishuMessage({ sender, message }, 'owner')!; assert.deepEqual(audio.media, [{ channel: 'feishu', key: 'file-original', type: 'file', name: 'original recording.ogg' }]); assert(!audio.text.includes('file-original'));
  const video = feishuMessage({ sender, message: { ...message, message_type: 'media', content: JSON.stringify({ file_key: 'video-original' }) } }, 'owner')!; assert.equal(video.media[0]!.name, 'video.mp4');
  const ding = dingTalkMessage({ conversationType: '1', senderStaffId: 'owner', msgId: 'voice-original', msgtype: 'audio', content: { recognition: '/confirm original-code', downloadCode: 'download-original' } }, 'owner')!;
  assert(ding.text.startsWith('[语音转写]\n')); assert.equal(ding.media[0]!.name, 'audio.amr');
  const wecom = wecomMessage({ aibotid: 'bot', chattype: 'single', from: { userid: 'owner' }, msgid: 'wecom-voice', msgtype: 'voice', voice: { content: '/confirm original-code' } }, 'owner', 'bot')!;
  assert(wecom.text.startsWith('[语音转写]\n'));
});

test('source media classification uses original platform protocols and actual image headers reach the existing native image input path', () => {
  assert.deepEqual(feishuMediaType('VOICE.OPUS'), { fileType: 'opus', messageType: 'audio' });
  assert.deepEqual(feishuMediaType('original.mp4'), { fileType: 'mp4', messageType: 'media' });
  assert.equal(feishuMediaType('original.docx').fileType, 'doc'); assert.equal(feishuMediaType('photo.JPEG').messageType, 'image');
  assert.equal(dingTalkMediaType('photo.webp'), 'image'); assert.equal(dingTalkMediaType('original.wav'), 'voice'); assert.equal(dingTalkMediaType('original.webm'), 'video');
  assert.equal(wecomMediaType('original.amr'), 'voice'); assert.equal(wecomMediaType('original.mp4'), 'video'); assert.equal(wecomMediaType('original.mp3'), 'file');
  const image = domesticDocument('mislabelled.png', Buffer.from('ffd8ff010203', 'hex')); assert.equal(image.mime, 'image/jpeg');
  const voice = domesticDocument('original.ogg', Buffer.from('4f676753', 'hex')); assert.equal(voice.mime, undefined); assert.equal(voice.name, 'original.ogg');
});

test('WeCom mixed content preserves the encrypted media key outside model text and rejects changed bot/user/group identity', () => {
  const event = { msgid: 'WECOM_ORIGINAL_39', aibotid: 'bot_original', chattype: 'single', from: { userid: 'owner' }, msgtype: 'mixed',
    mixed: { msg_item: [{ msgtype: 'text', text: { content: '请读取附件' } }, { msgtype: 'image', image: { url: 'https://files.qq.com/media', aeskey: 'PRIVATE_AES_39' } }] } };
  const parsed = wecomMessage(event, 'owner', 'bot_original')!; assert.equal(parsed.text, '请读取附件'); assert.equal(parsed.media.length, 1); assert(!parsed.text.includes('PRIVATE_AES_39'));
  assert.equal(wecomMessage(event, 'other', 'bot_original'), undefined);
  assert.equal(wecomMessage(event, 'owner', 'bot_later'), undefined);
  assert.equal(wecomMessage({ ...event, chattype: 'group' }, 'owner', 'bot_original'), undefined);
});

test('a domestic SDK adapter enters the original named chat once and restores its native history through the paired relay', async t => {
  const f = await scriptedFixture(context => fauxAssistantMessage('DOMESTIC_REPLY_17 ' + String(context.messages.findLast(row => row.role === 'user')?.content)));
  t.after(() => f.close());
  const devices = new RemoteDevices(f.settings.dataDir), pairing = await devices.pair('owner', 'domestic');
  const role = await f.runtime.assistants.create({ workspace: f.workspace, name: '国内渠道原助手', instructions: 'DOMESTIC_ORIGINAL_ROLE', tools: ['read'] });
  const task = await f.runtime.create('DOMESTIC_OWNER_HISTORY_23', f.workspace, [], { chat: true, assistant: { id: role.id, revision: role.revision } });
  await until(() => f.runtime.status(task.id), row => row.status === 'answered');
  await devices.setSharedThread('owner', 'domestic', task.id, true, 'view'); await devices.setSharedThread('owner', 'domestic', task.id, true, 'replies');
  await devices.bindAssistantChat('owner', 'domestic', task.id);
  let handler: ReturnType<typeof createRemoteHandler>;
  const server = createServer((request, response) => { void handler(request, response).catch(() => response.destroy()); });
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  t.after(() => new Promise<void>(done => server.close(() => done())));
  const address = server.address(); assert(address && typeof address !== 'string');
  const origin = 'http://127.0.0.1:' + address.port;
  handler = createRemoteHandler(f.runtime, { origin, directory: join(f.settings.dataDir, 'remote'), devices: () => devices.credentials(), sharedDevices: devices });
  const oldSecret = process.env.KADA_DOMESTIC_TEST_SECRET, oldPairing = process.env.KADA_DOMESTIC_TEST_PAIR;
  process.env.KADA_DOMESTIC_TEST_SECRET = 'synthetic-platform-secret'; process.env.KADA_DOMESTIC_TEST_PAIR = pairing.token;
  t.after(() => {
    if (oldSecret === undefined) delete process.env.KADA_DOMESTIC_TEST_SECRET; else process.env.KADA_DOMESTIC_TEST_SECRET = oldSecret;
    if (oldPairing === undefined) delete process.env.KADA_DOMESTIC_TEST_PAIR; else process.env.KADA_DOMESTIC_TEST_PAIR = oldPairing;
  });
  let receive: ((message: DomesticMessage) => Promise<void>) | undefined;
  const sent: string[] = [], controller = new AbortController();
  const adapter: DomesticAdapter = { async start(next) { receive = next; }, stop() {},
    async text(text, id) { sent.push(text); return id; }, async file() { assert.fail('No delivery files requested.'); }, async document() { assert.fail('No input files requested.'); } };
  const run = runDomesticChannel({ ...f.settings, port: address.port, remoteOrigin: origin,
    dingtalk: { appId: 'ding_original', userId: 'staff_owner', secretEnv: 'KADA_DOMESTIC_TEST_SECRET', pairingTokenEnv: 'KADA_DOMESTIC_TEST_PAIR' } },
  'dingtalk', controller.signal, { openAdapter: async () => adapter, log() {} });
  try {
    await until(async () => receive, Boolean);
    await receive!({ id: 'ORIGINAL_PLATFORM_ID', text: 'DOMESTIC_PLATFORM_INPUT_41', media: [] });
    await receive!({ id: 'ORIGINAL_PLATFORM_ID', text: 'DOMESTIC_PLATFORM_INPUT_41', media: [] });
    await until(async () => sent, rows => rows.some(row => row.includes('DOMESTIC_PLATFORM_INPUT_41')));
    const history = await f.runtime.conversationHistory(task.id);
    assert.equal(history!.messages.filter(row => row.role === 'user' && row.text === 'DOMESTIC_PLATFORM_INPUT_41').length, 1);
    assert.equal((await f.runtime.metadata(task.id)).assistant!.id, role.id);
    assert(sent.some(row => row.includes('DOMESTIC_OWNER_HISTORY_23')));
  } finally { controller.abort(); await run; }
});
