// G12 acceptance cases; execution is deferred to the G01-G13 integrated phase.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { fauxAssistantMessage } from '@earendil-works/pi-ai';
import { runDomesticChannel, type DomesticAdapter } from '../src/domestic-channels.js';
import { dingTalkMessage, feishuMessage, feishuPost, wecomMessage, type DomesticMessage } from '../src/ports/nanobot-channels.js';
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
  assert.equal(dingTalkMessage({ ...event, msgtype: 'audio', content: { recognition: '转写原文' } }, 'staff_owner')!.text, '转写原文');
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
