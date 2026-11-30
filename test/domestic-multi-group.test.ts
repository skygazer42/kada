// Deferred source scenarios; no platform or validation execution until requested.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createDomesticAdapterMux, type DomesticAdapter } from '../src/domestic-channels.js';
import { domesticRoutes, routedDomesticMessage, type DomesticMessage } from '../src/ports/nanobot-channels.js';
import type { DomesticChannelConfig } from '../src/config.js';

const settings: DomesticChannelConfig = { appId: 'synthetic-app', userId: 'ou_default', secretEnv: 'SYNTHETIC_SECRET', pairingTokenEnv: 'SYNTHETIC_PAIR', groups: [
  { chatId: 'oc_a', allowedUserIds: ['ou_a'], approverUserId: 'ou_a', pairingTokenEnv: 'SYNTHETIC_PAIR_A', botOpenId: 'ou_bot', assistantChatTaskId: '00000000-0000-4000-8000-000000000001' },
  { chatId: 'oc_b', allowedUserIds: ['ou_b'], approverUserId: 'ou_b', pairingTokenEnv: 'SYNTHETIC_PAIR_B', botOpenId: 'ou_bot', assistantChatTaskId: '00000000-0000-4000-8000-000000000002' },
] };

test('multi-group routes retain exact approver, token reference and conversation without accepting another group or member', () => {
  const before = structuredClone(settings), routes = domesticRoutes(settings);
  assert.deepEqual(routes.map(row => [row.id, row.settings.userId, row.settings.pairingTokenEnv]), [['group:oc_a', 'ou_a', 'SYNTHETIC_PAIR_A'], ['group:oc_b', 'ou_b', 'SYNTHETIC_PAIR_B']]);
  const event = (chat: string, sender: string) => ({ sender: { sender_type: 'user', sender_id: { open_id: sender } }, message: {
    chat_id: chat, chat_type: 'group', message_id: 'same-platform-id', message_type: 'text', content: JSON.stringify({ text: 'Hello' }), mentions: [{ id: { open_id: 'ou_bot' } }],
  } });
  assert.equal(routedDomesticMessage('feishu', event('oc_a', 'ou_a'), settings)?.routeId, 'group:oc_a');
  assert.equal(routedDomesticMessage('feishu', event('oc_b', 'ou_b'), settings)?.routeId, 'group:oc_b');
  assert.equal(routedDomesticMessage('feishu', event('oc_b', 'ou_a'), settings), undefined);
  assert.equal(routedDomesticMessage('feishu', event('oc_elsewhere', 'ou_a'), settings), undefined);
  assert.deepEqual(settings, before);
});

test('one platform connection routes independent inboxes and exact outgoing destinations; a stopped pairing does not stop another group', async t => {
  const controller = new AbortController(); t.after(() => controller.abort());
  let starts = 0, receive!: (message: DomesticMessage) => Promise<void>;
  const sent: string[] = [], seenA: string[] = [], seenB: string[] = [];
  const adapter: DomesticAdapter = {
    async start(callback) { starts++; receive = callback; }, stop() {},
    async text(_text, id, route) { sent.push(route + ':' + id); return id; },
    async file(_name, _bytes, id, route) { sent.push(route + ':' + id); return id; }, async document() { return undefined; },
  };
  const mux = createDomesticAdapterMux(adapter, ['group:oc_a', 'group:oc_b'], controller.signal, 'Feishu'); t.after(() => mux.dispose());
  const a = mux.route('group:oc_a'), b = mux.route('group:oc_b');
  const first = a.start(async message => { seenA.push(message.id); }, () => {});
  assert.equal(starts, 0);
  await Promise.all([first, b.start(async message => { seenB.push(message.id); }, () => {})]);
  assert.equal(starts, 1);
  await receive({ id: 'same', text: 'A', media: [], routeId: 'group:oc_a' });
  await receive({ id: 'same', text: 'B', media: [], routeId: 'group:oc_b' });
  assert.deepEqual(seenA, ['same']); assert.deepEqual(seenB, ['same']);
  await a.text('A', 'receipt'); await b.file('B.txt', new ArrayBuffer(0), 'receipt');
  assert.deepEqual(sent, ['group:oc_a:receipt', 'group:oc_b:receipt']);
  await assert.rejects(receive({ id: 'unknown', text: 'No route', media: [] }));
  mux.unavailable('group:oc_a');
  await receive({ id: 'after-stop', text: 'A', media: [], routeId: 'group:oc_a' });
  await receive({ id: 'still-live', text: 'B', media: [], routeId: 'group:oc_b' });
  assert.deepEqual(seenA, ['same']); assert.deepEqual(seenB, ['same', 'still-live']); assert.equal(starts, 1);
});
