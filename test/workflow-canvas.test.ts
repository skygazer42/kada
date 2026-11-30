// G08 acceptance cases; execution is deferred to the final G01-G13 integration phase.
import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { validateToolArguments } from '@earendil-works/pi-ai';
import { workflowCanvasGeometryScript } from '../src/ports/workflow-canvas.js';
import { workflowEditorScript } from '../src/team-workflow-editor.js';
import { parseWorkflowSave, workflowSaveSchema } from '../src/team-workflows.js';

test('ported drawing survives resizing and erasing at the visible position without erasing other annotations', () => {
  const canvas = runInNewContext(workflowCanvasGeometryScript + ';({wfStrokeAnnotation,wfStrokePath,wfEraseDrawings,wfResizeAnnotation})');
  const stroke = canvas.wfStrokeAnnotation({ id: 'original-stroke', color: 'ink', points: [{ x: -40, y: 20 }, { x: 60, y: 70 }] });
  assert.equal(stroke.x, -40); assert.equal(stroke.y, 20); assert.equal(stroke.width, 100); assert.equal(stroke.height, 50);
  assert.deepEqual(JSON.parse(JSON.stringify(stroke.points)), [{ x: 0, y: 0 }, { x: 1, y: 1 }]);
  Object.assign(stroke, canvas.wfResizeAnnotation(stroke, 100, 50), { x: 300, y: 400 });
  const note = { id: 'note', type: 'note' }, items = [note, stroke];
  assert.equal(canvas.wfEraseDrawings(items, { x: 60, y: 70 }).length, 2);
  const remaining = canvas.wfEraseDrawings(items, { x: 500, y: 500 });
  assert.equal(remaining.length, 1); assert.equal(remaining[0], note);
  assert.equal(canvas.wfStrokePath([{ x: 1, y: 2 }]), 'M 1 2 L 1 2');
});

test('native canvas accepts source shapes/text/drawings as bounded data and rejects executable or unbounded additions', () => {
  const base = { team_id: '11111111-1111-4111-8111-111111111111', room_revision: 1, id: 'drawing', revision: 0, title: 'Drawing',
    steps: [{ memberId: '22222222-2222-4222-8222-222222222222', title: 'Original member', instructions: 'Original permissions.' }],
    canvas: { positions: [{ x: 0, y: 0 }], viewport: { x: 0, y: 0, zoom: 1 }, annotations: [
      { id: 'shape', type: 'shape', shape: 'star', color: 'ink', text: 'Original shape', x: 10, y: 20, width: 160, height: 152 },
      { id: 'text', type: 'text', font_size: 'h1', color: '#74b9ff', text: '<script>display only</script>', x: 30, y: 40, width: 280, height: 70 },
      { id: 'stroke', type: 'draw', text: '', color: 'ink', x: 0, y: 0, width: 100, height: 50, points: [{ x: 0, y: 0 }, { x: 1, y: 1 }] },
    ] } };
  assert.deepEqual(parseWorkflowSave(base).canvas, base.canvas);
  for (const patch of [{ shape: 'unknown' }, { color: 'url(https://example.invalid)' }, { model: { provider: 'x', modelId: 'y' } }])
    assert.throws(() => parseWorkflowSave({ ...base, canvas: { ...base.canvas, annotations: [{ ...base.canvas.annotations[0], ...patch }] } }));
  for (const points of [[{ x: 2, y: 0 }], Array.from({ length: 513 }, () => ({ x: 0, y: 0 }))])
    assert.throws(() => parseWorkflowSave({ ...base, canvas: { ...base.canvas, annotations: [{ ...base.canvas.annotations[2], points }] } }));
});

test('ported zoom keeps the pointer on the same world point, and annotation/curve geometry stays bounded', () => {
  const geometry = runInNewContext(workflowCanvasGeometryScript + ';({wfWorldPoint,wfZoomAt,wfFitView,wfResizeAnnotation,wfCurvePath})');
  const view = { x: -420, y: 83, zoom: 0.85 }, point = { x: 170, y: 220 };
  const before = geometry.wfWorldPoint(point.x, point.y, view), after = geometry.wfWorldPoint(point.x, point.y, geometry.wfZoomAt(view, 0.08, point.x, point.y));
  assert(Math.abs(before.x - after.x) < 0.00001); assert(Math.abs(before.y - after.y) < 0.00001);
  assert.equal(geometry.wfZoomAt(view, 20, 0, 0).zoom, 2);
  assert.equal(geometry.wfZoomAt(view, -20, 0, 0).zoom, 0.25);
  const resized = geometry.wfResizeAnnotation({ type: 'note', width: 240, height: 240 }, 10000, -10000);
  assert.equal(resized.width, 640); assert.equal(resized.height, 140);
  const fit = geometry.wfFitView([{ x: -100, y: 0, width: 260, height: 58 }, { x: 700, y: 400, width: 260, height: 58 }], 900, 600);
  assert(fit.zoom >= 0.35 && fit.zoom <= 1.2);
  assert.match(geometry.wfCurvePath(500, 50, 100, 80), /^M 500 50 C /);
});

test('owner canvas schema rejects unknown executable fields and old chat schemas stay unchanged', () => {
  const definition = { team_id: '11111111-1111-4111-8111-111111111111', room_revision: 1, id: 'canvas', revision: 0, title: 'Canvas',
    steps: [{ memberId: '22222222-2222-4222-8222-222222222222', title: 'Original member', instructions: 'Use original permissions.' }],
    canvas: { positions: [{ x: -40, y: 100 }], viewport: { x: 10, y: 20, zoom: 0.85 }, annotations: [{ id: 'note-1', type: 'note', text: 'Data only', x: 0, y: 0, width: 240, height: 240 }] } };
  assert.deepEqual(parseWorkflowSave(definition).canvas, definition.canvas);
  for (const canvas of [{ ...definition.canvas, run: true }, { ...definition.canvas, viewport: { x: 0, y: 0, zoom: 0 } },
    { ...definition.canvas, positions: [{ x: Infinity, y: 100 }] },
    { ...definition.canvas, annotations: [{ ...definition.canvas.annotations[0], prompt: 'Never execute annotations.' }] }]) {
    assert.throws(() => parseWorkflowSave({ ...definition, canvas }));
  }
  assert.throws(() => validateToolArguments({ name: 'old-save', description: 'Original chat contract.', parameters: workflowSaveSchema(true, true, true, true) },
    { type: 'toolCall', id: 'old', name: 'old-save', arguments: definition }));
});

test('node reordering remaps positions, branch targets and context paths together without moving annotations', () => {
  const original = { context: true, steps: [
    { memberId: 'a', title: 'A', instructions: 'Use {{steps.2.text}}', next: 1 },
    { type: 'approval', title: 'Review', prompt: 'Review {{steps.0.text}}', onApprove: 2, onReject: 0 },
    { memberId: 'b', title: 'B', instructions: 'B', next: null }],
    canvas: { positions: [{ x: 50, y: 30 }, { x: -10, y: 140 }, { x: 600, y: 300 }], viewport: { x: 40, y: 0, zoom: 0.85 }, annotations: [{ id: 'note', type: 'note', text: 'Original', x: -50, y: -50, width: 240, height: 240 }] } };
  const result = JSON.parse(runInNewContext(workflowEditorScript + ';workflowEditing=' + JSON.stringify(original) + ';remapWorkflowNodes([2,0,1]);JSON.stringify(workflowEditing)',
    { el: () => ({ addEventListener() {} }), structuredClone }));
  assert.deepEqual(result.canvas.positions, [original.canvas.positions[2], original.canvas.positions[0], original.canvas.positions[1]]);
  assert.deepEqual(result.canvas.annotations, original.canvas.annotations); assert.deepEqual(result.canvas.viewport, original.canvas.viewport);
  assert.equal(result.steps[1].next, 2); assert.equal(result.steps[1].instructions, 'Use {{steps.0.text}}');
  assert.equal(result.steps[2].onApprove, 0); assert.equal(result.steps[2].onReject, 1); assert.equal(result.steps[2].prompt, 'Review {{steps.1.text}}');
});
