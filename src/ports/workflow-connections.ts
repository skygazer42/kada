// Adapted from Suparagent@f2ae9d0f5cc40e9acca9133be1b7abe9cb9af4fc WorkflowCanvas.tsx.
// Apache-2.0; original source and changes: third_party/Suparagent/WORKFLOW-SOURCES.json.
// Original BFS/port dispatch mapped to native index routes; existing bounded native loops remain supported.
import type { WorkflowStep } from '../team-workflows.js';

export type WorkflowPort = 'out' | 'true' | 'false' | 'approve' | 'reject';
export type WorkflowWire = { port: WorkflowPort; label: string; target: number | null };

export function workflowPorts(steps: readonly WorkflowStep[], index: number): WorkflowWire[] {
  const step = steps[index];
  if (!step || step.type === 'end') return [];
  if (step.type === 'trigger'||step.type==='image'||step.type==='video') return [{ port: 'out', label: '继续', target: step.next === undefined ? index + 1 < steps.length ? index + 1 : null : step.next }];
  if (step.type === 'approval') return [{ port: 'approve', label: '批准', target: step.onApprove }, { port: 'reject', label: '拒绝', target: step.onReject }];
  if (step.type === 'condition') return [{ port: 'true', label: '符合', target: step.onTrue }, { port: 'false', label: '不符', target: step.onFalse }];
  const condition = step.when;
  if (condition) return [{ port: 'true', label: '符合', target: condition.onTrue }, { port: 'false', label: '不符', target: condition.onFalse }];
  return [{ port: 'out', label: '继续', target: step.next === undefined ? index + 1 < steps.length ? index + 1 : null : step.next }];
}

export function workflowHasPath(start: number, end: number, steps: readonly WorkflowStep[]): boolean {
  if (start === end) return true;
  const visited = new Set<number>([start]), queue = [start];
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current === end) return true;
    for (const { target } of workflowPorts(steps, current)) {
      if (typeof target === 'number' && !visited.has(target)) { visited.add(target); queue.push(target); }
    }
  }
  return false;
}

export function connectWorkflowPort(steps: WorkflowStep[], source: number, port: WorkflowPort, target: number | null, maxVisits: number) {
  const step = steps[source], wire = workflowPorts(steps, source).find(row => row.port === port);
  if (!step || !wire) throw new Error('原节点的输出端口已变化，请重新选择。');
  if (target !== null && (!Number.isSafeInteger(target) || target < 0 || target >= steps.length)) throw new Error('请选择当前流程中的目标节点。');
  if (!Number.isSafeInteger(maxVisits) || maxVisits < 1 || maxVisits > 64) throw new Error('先填写 1–64 的总节点访问上限，再修改连线。');
  if (wire.target === target) return { changed: false, cycle: target !== null && workflowHasPath(target, source, steps) };
  const cycle = target !== null && workflowHasPath(target, source, steps);
  if (step.type === 'approval') { if (port === 'approve') step.onApprove = target; else step.onReject = target; }
  else if (step.type === 'condition') { if (port === 'true') step.onTrue = target; else step.onFalse = target; }
  else if (step.type === 'trigger'||step.type==='image'||step.type==='video') step.next = target;
  else if (step.type !== 'end') {
    if (step.when) { if (port === 'true') step.when.onTrue = target; else step.when.onFalse = target; }
    else step.next = target;
  }
  return { changed: true, cycle };
}

export const workflowConnectionScript = [workflowPorts, workflowHasPath, connectWorkflowPort].map(fn => fn.toString()).join('\n');
