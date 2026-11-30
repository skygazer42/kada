// Deferred acceptance scenarios only; no execution until validation is requested.
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Harness } from '@earendil-works/pi-durable';
import type { Context } from '@earendil-works/chord';
import { beginVoiceCall, endVoiceCall, recordVoiceLines, requireVoiceCall, currentVoiceCall, voiceToolClaim, type VoiceCall } from '../src/voice-calls.js';

test('a paired call retains its exact actor binding across reads, transcript and cleanup; owner calls keep their old identity', async () => {
  const state = { calls: {} as Record<string, VoiceCall> };
  const harness = { commit: async (work: (tx: unknown) => unknown) => work({ doc: async () => state }) } as unknown as Harness;
  const context = {} as Context, id = '00000000-0000-4000-8000-000000000001';
  const settings = { provider: 'openai' as const, tokenEnv: 'SYNTHETIC_VOICE_KEY', model: 'synthetic', voice: 'synthetic', transcribeModel: 'synthetic', maxDurationMinutes: 5 };
  await beginVoiceCall(harness, id, settings, context, 'original-device');
  assert.equal((await currentVoiceCall(harness, context, 'original-device')).current?.id, id);
  assert.deepEqual(await currentVoiceCall(harness, context, 'other-device'), { current: null, busy: true });
  await requireVoiceCall(harness, id, context, 'original-device');
  await assert.rejects(requireVoiceCall(harness, id, context, 'other-device'), { status: 403 });
  await assert.rejects(beginVoiceCall(harness, id, settings, context), { status: 403 });
  const lines = [{ id: '00000000-0000-4000-8000-000000000002', from: 'user', text: 'Original spoken request', at: 1 }];
  await assert.rejects(recordVoiceLines(harness, id, lines, context, 'other-device'), { status: 403 });
  assert.equal(state.calls['call:' + id]!.lines.length, 0);
  await recordVoiceLines(harness, id, lines, context, 'original-device');
  const tool = { id: 'original-tool', name: 'send_to_bot', arguments: { text: 'Provider summary is not authoritative' }, lines: [], lineIds: [lines[0]!.id] };
  const claimed = await voiceToolClaim(harness, id, tool, context, 'original-device');
  const later = { ...lines[0]!, id: '00000000-0000-4000-8000-000000000004', text: 'Later words must not replace the original request' };
  await recordVoiceLines(harness, id, [later], context, 'original-device');
  assert.equal((await voiceToolClaim(harness, id, tool, context, 'original-device')).receipt.message, claimed.receipt.message);
  assert.equal(claimed.receipt.message, lines[0]!.text);
  await assert.rejects(voiceToolClaim(harness, id, { ...tool, id: 'another-tool' }, context, 'original-device'), { status: 409 });
  await assert.rejects(endVoiceCall(harness, id, [], context, 'other-device'), { status: 403 });
  assert.equal(state.calls['call:' + id]!.endedAt, undefined);
  await endVoiceCall(harness, id, [], context, 'original-device');
  assert.equal(state.calls['call:' + id]!.lines[0]!.text, lines[0]!.text);
  const owner = '00000000-0000-4000-8000-000000000003';
  await beginVoiceCall(harness, owner, settings, context);
  await assert.rejects(requireVoiceCall(harness, owner, context, 'original-device'), { status: 403 });
  await requireVoiceCall(harness, owner, context);
});
