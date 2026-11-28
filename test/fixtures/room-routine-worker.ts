import assert from 'node:assert/strict';
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { createModels, fauxAssistantMessage, fauxProvider } from '@earendil-works/pi-ai';
import { LocalRuntime } from '../../src/runtime.js';
import type { RoutineOccurrence } from '../../src/routines.js';
import { fakeRoutineClock, until } from '../helpers.js';

const [mode, dataDir] = process.argv.slice(2), workspace = join(dataDir!, 'workspace');
const due = Date.UTC(2026, 10, 28, 12), clock = fakeRoutineClock(mode === 'create' ? due - 60_000 : due + 60_000);
const model = { provider: 'room-routine-fixture', modelId: 'scripted' }, models = createModels();
const provider = fauxProvider({ provider: model.provider, models: [{ id: model.modelId }] });
provider.setResponses(Array.from({ length: 16 }, () => async () => {
  await appendFile(join(dataDir!, 'effects.log'), 'original-room-effect\n');
  return fauxAssistantMessage('Original group result 42.');
}));
models.setProvider(provider.provider);
const runtime = new LocalRuntime({ dataDir: dataDir!, port: 4317, model, maxSubagents: 1, maxDurationMs: 60_000,
  maxTotalTokens: 10_000, web: false, review: false, discovery: false }, { models, routineClock: clock });
try {
  if (mode === 'create') {
    await mkdir(workspace);
    const lead = await runtime.assistants.create({ workspace, name: 'Lead', instructions: 'Return the requested group result.', tools: [] });
    const next = await runtime.assistants.create({ workspace, name: 'Next', instructions: 'Read the request.', tools: [] });
    const room = await runtime.createRoom({ workspace, title: 'Recovery group', members: [{ id: lead.id, revision: 1 }, { id: next.id, revision: 1 }] });
    await writeFile(join(dataDir!, 'room.json'), JSON.stringify({ id: room.id }));
    const target = runtime as unknown as { executeRoomRoutine(occurrence: RoutineOccurrence, admit: () => Promise<void>): Promise<unknown> };
    const execute = target.executeRoomRoutine.bind(runtime);
    target.executeRoomRoutine = async (...args) => {
      const result = await execute(...args);
      await until(() => runtime.roomDetails(room.id), row => row.messages.some(message => message.text === 'Original group result 42.'));
      await runtime.updateRoom(room.id, { revision: 1, title: 'Renamed after original admission' });
      console.log(JSON.stringify({ type: 'ready', room: room.id, turn: args[0].room!.turnId }));
      await setTimeout(60_000);
      return result;
    };
    await runtime.routines.create({ id: 'room-recovery', action: 'room', objective: 'Return the original group result.', workspace,
      room: { id: room.id, revision: 1, memberId: lead.id }, schedule: { kind: 'once', at: new Date(due).toISOString() },
      budget: { maxEstimatedCostUsd: 1, maxDurationMs: 60_000, maxTotalTokens: 5000 } });
    await until(async () => clock.waitingAt(due), Boolean); clock.advanceTo(due);
    await setTimeout(60_000);
  } else {
    await runtime.recover();
    const history = await until(() => runtime.routines.history('room-recovery', true), rows => rows.some(row => row.status === 'started' && row.roomStatus === 'answered'));
    const admitted = history.find(row => row.status === 'started')!;
    const room = JSON.parse(await readFile(join(dataDir!, 'room.json'), 'utf8'));
    const transcript = await runtime.roomDetails(room.id);
    assert.equal(admitted.taskId, undefined);
    console.log(JSON.stringify({ type: 'completed', room: room.id, turn: admitted.room!.turnId,
      requests: transcript.messages.filter(message => message.role === 'user').length,
      replies: transcript.messages.filter(message => message.role === 'assistant').length,
      effects: await readFile(join(dataDir!, 'effects.log'), 'utf8'), revision: transcript.revision }));
  }
} finally { await runtime.close(); }
