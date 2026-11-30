// Source-only acceptance scenarios; execution is suspended by the user.
import assert from 'node:assert/strict';
import test from 'node:test';
import { connectWorkflowPort, workflowPorts, workflowHasPath } from '../src/ports/workflow-connections.js';
import type { WorkflowStep } from '../src/team-workflows.js';

test('disconnecting an implicit edge ends that branch; approval and condition ports change only the selected target', () => {
  const steps: WorkflowStep[] = [
    { memberId: '00000000-0000-4000-8000-000000000001', title: 'Member', instructions: 'Read' },
    { type: 'condition', title: 'Choose', target: 'input', operator: 'is_not_empty', onTrue: 2, onFalse: null },
    { type: 'approval', title: 'Ask', prompt: 'Continue?', timeoutMinutes: 60, onApprove: 3, onReject: null },
    { type: 'end', title: 'End', status: 'completed', message: '' },
  ];
  assert.equal(workflowPorts(steps, 0)[0]!.target, 1);
  connectWorkflowPort(steps, 0, 'out', null, 8);
  assert.equal(workflowPorts(steps, 0)[0]!.target, null);
  connectWorkflowPort(steps, 1, 'false', 3, 8);
  assert.deepEqual(workflowPorts(steps, 1).map(row => row.target), [2, 3]);
  connectWorkflowPort(steps, 2, 'reject', 1, 8);
  assert.deepEqual(workflowPorts(steps, 2).map(row => row.target), [3, 1]);
  assert.equal(workflowHasPath(1, 2, steps), true);
  assert.throws(() => connectWorkflowPort(steps, 3, 'out', 0, 8));
});

test('bounded loops keep native routing semantics and invalid targets or missing visit limits leave the original draft intact', () => {
  const steps: WorkflowStep[] = [{ memberId: '00000000-0000-4000-8000-000000000001', title: 'Member', instructions: 'Read', next: null }];
  const before = structuredClone(steps);
  assert.throws(() => connectWorkflowPort(steps, 0, 'out', 0, 0));
  assert.throws(() => connectWorkflowPort(steps, 0, 'out', 1, 8));
  assert.deepEqual(steps, before);
  assert.deepEqual(connectWorkflowPort(steps, 0, 'out', 0, 8), { changed: true, cycle: true });
  assert.equal(workflowPorts(steps, 0)[0]!.target, 0);
});
