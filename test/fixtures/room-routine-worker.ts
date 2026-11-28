import assert from 'node:assert/strict';
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { createModels, fauxAssistantMessage, fauxProvider } from '@earendil-works/pi-ai';
import { LocalRuntime } from '../../src/runtime.js';
import type { RoutineOccurrence } from '../../src/routines.js';
import { BACKGROUND_CONTEXT as ctx } from '@earendil-works/chord/context';
import { readRoomTurn } from '../../src/assistant-rooms.js';
import { saveTeamWorkflow } from '../../src/team-workflows.js';
import { fakeRoutineClock, until } from '../helpers.js';

const [mode, dataDir, flavor] = process.argv.slice(2), workspace = join(dataDir!, 'workspace');
const due = Date.UTC(2026, 10, 28, 12), clock = fakeRoutineClock(mode === 'create' ? due - 60_000 : due + 60_000);
const model = { provider: 'room-routine-fixture', modelId: 'scripted' }, models = createModels();
const provider = fauxProvider({ provider: model.provider, models: [{ id: model.modelId }] });
provider.setResponses(Array.from({ length: 16 }, () => async context => {
  const input = JSON.parse(String(context.messages.findLast(message => message.role === 'user')?.content));
  if (flavor?.startsWith('workflow')) assert.equal(input.workflow.revision, 1);
  if(flavor==='workflow-context') {
    assert.deepEqual(input.workflow.input,{record:'record 42'});assert(input.message.includes('"record 42"'));
    if(input.workflow.step===1)assert(input.message.includes('42'));
  }
  await appendFile(join(dataDir!, 'effects.log'), input.workflow?.step > 0 ? 'original-workflow-effect\n' : 'original-room-effect\n');
  return fauxAssistantMessage(flavor==='workflow-context'&&input.workflow.step===0?'{"total":42}':'Original group result 42.');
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
    const save = (revision: number) => saveTeamWorkflow(runtime['active'].get(room.id)!.harness, {
      team_id: room.id, room_revision: 1, id: 'recovery', revision: revision - 1, title: 'Recovery workflow', steps: [
        { memberId: lead.id, title: 'First', instructions: flavor==='workflow-context'?'Extract {{input.record}}.':'Original first step.' },
        ...(flavor==='workflow-approval'?[{type:'approval' as const,title:'Owner review',prompt:'Continue the original result?',timeoutMinutes:10,onApprove:2,onReject:null}]:[]),
        { memberId: next.id, title: 'Next', instructions: flavor==='workflow-context'?'Publish {{steps.0.json.total}} for {{input.record}}.':'Original next step.' },
      ],
      ...(flavor==='workflow-approval'?{maxVisits:3}:{}),
      ...(flavor==='workflow-context'?{context:true as const}:{}),
    }, 1, [{ id: lead.id }, { id: next.id }], 'save-' + revision, ctx);
    if (flavor?.startsWith('workflow')) await save(1);
    await writeFile(join(dataDir!, 'room.json'), JSON.stringify({ id: room.id }));
    const target = runtime as unknown as { executeRoomRoutine(occurrence: RoutineOccurrence, admit: () => Promise<void>): Promise<unknown> };
    const execute = target.executeRoomRoutine.bind(runtime);
    target.executeRoomRoutine = async (...args) => {
      const result = await execute(...args);
      if(flavor==='workflow-approval')return result;
      await until(() => runtime.roomDetails(room.id), row => row.messages.filter(message => message.role === 'assistant').length === (flavor?.startsWith('workflow') ? 2 : 1));
      if (flavor?.startsWith('workflow')) await save(2);
      await runtime.updateRoom(room.id, { revision: 1, title: 'Renamed after original admission' });
      console.log(JSON.stringify({ type: 'ready', room: room.id, turn: args[0].room!.turnId }));
      await setTimeout(60_000);
      return result;
    };
    await runtime.routines.create({ id: 'room-recovery', action: 'room', objective: 'Return the original group result.', workspace,
      room: { id: room.id, revision: 1, memberId: lead.id }, schedule: { kind: 'once', at: new Date(due).toISOString() },
      ...(flavor?.startsWith('workflow') ? { workflow: { id: 'recovery', revision: 1,...(flavor==='workflow-context'?{input:{record:'record 42'}}:{}) } } : {}),
      budget: { maxEstimatedCostUsd: 1, maxDurationMs: 60_000, maxTotalTokens: 5000 } });
    await until(async () => clock.waitingAt(due), Boolean); clock.advanceTo(due);
    if(flavor==='workflow-approval') {
      const pending=(await until(()=>runtime.roomWorkflowApprovals(room.id),rows=>rows.length===1))[0]!;
      await save(2);await runtime.updateRoom(room.id,{revision:1,title:'Renamed while original owner decision waits'});
      await writeFile(join(dataDir!,'approval.json'),JSON.stringify(pending));
      console.log(JSON.stringify({type:'ready',room:room.id,turn:pending.turnId,digest:pending.digest}));
    }
    await setTimeout(60_000);
  } else {
    await runtime.recover();
    let recoveredDigest:string|undefined;
    if(flavor==='workflow-approval') {
      const room=JSON.parse(await readFile(join(dataDir!,'room.json'),'utf8')),original=JSON.parse(await readFile(join(dataDir!,'approval.json'),'utf8'));
      const pending=(await runtime.roomWorkflowApprovals(room.id))[0]!;assert.equal(pending.digest,original.digest);recoveredDigest=pending.digest;
      assert.equal(await readFile(join(dataDir!,'effects.log'),'utf8'),'original-room-effect\n');
      await runtime.decideRoomWorkflow(room.id,pending.turnId,pending.id,'approve',pending.digest);
    }
    const history = await until(() => runtime.routines.history('room-recovery', true), rows => rows.some(row => row.status === 'started' && row.roomStatus === 'answered'));
    const admitted = history.find(row => row.status === 'started')!;
    const room = JSON.parse(await readFile(join(dataDir!, 'room.json'), 'utf8'));
    const transcript = await runtime.roomDetails(room.id);
    const turn = await readRoomTurn(runtime['active'].get(room.id)!.harness, admitted.room!.turnId, ctx);
    assert.equal(admitted.taskId, undefined);
    console.log(JSON.stringify({ type: 'completed', room: room.id, turn: admitted.room!.turnId,
      requests: transcript.messages.filter(message => message.role === 'user').length,
      replies: transcript.messages.filter(message => message.role === 'assistant').length,
      ...(turn?.workflow ? { workflowRevision: turn.workflow.revision } : {}),
      ...(recoveredDigest?{digest:recoveredDigest}:{}),
      ...(admitted.workflow?.input?{input:admitted.workflow.input}:{}),
      effects: await readFile(join(dataDir!, 'effects.log'), 'utf8'), revision: transcript.revision }));
  }
} finally { await runtime.close(); }
