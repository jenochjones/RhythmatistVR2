import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ContactDraw, EdgeTracker, StrokeArbiter, controlMapping } from '../client/src/input.ts';

test('edge detection is per-controller (regression: shared prevButtons reset strokes)', () => {
  const t = new EdgeTracker();
  // Both controllers polled every frame, left first (as XRInputSources come).
  // Right trigger held for 3 frames must edge exactly once, on frame 1.
  const edges: boolean[] = [];
  for (let frame = 0; frame < 3; frame++) {
    t.update('left', [false, false, false, false, false, false]);
    const edge = t.update('right', [true, false, false, false, false, false]);
    edges.push(edge(0));
  }
  assert.deepEqual(edges, [true, false, false], 'held trigger edges once, not every frame');
  // Release then press again edges again; left X independent of right state.
  t.update('left', [false, false, false, false, false, false]);
  t.update('right', [false, false, false, false, false, false]);
  const leftEdge = t.update('left', [false, false, false, false, true, false]);
  assert.equal(leftEdge(4), true, 'left X edges');
  const leftEdge2 = t.update('left', [false, false, false, false, true, false]);
  assert.equal(leftEdge2(4), false, 'held X does not re-edge');
});

test('control mapping: X menu / A release / Y cycle, mirrored for left-handed', () => {
  const r = controlMapping('right');
  assert.deepEqual([r.chalkHand, r.menuHand, r.menuButtonName, r.releaseButtonName, r.cycleButtonName],
    ['right', 'left', 'X', 'A', 'Y']);
  const l = controlMapping('left');
  assert.deepEqual([l.chalkHand, l.menuHand, l.menuButtonName, l.releaseButtonName, l.cycleButtonName],
    ['left', 'right', 'A', 'X', 'B']);
});

test('contact draw: touch starts, hysteresis band holds, lift ends', () => {
  const c = new ContactDraw();
  assert.equal(c.update(0.8), null);
  assert.equal(c.update(0.13), null, 'above contact height: no start');
  assert.equal(c.update(0.12), 'start', 'ball touching floor starts');
  assert.equal(c.update(0.1), null, 'still touching');
  assert.equal(c.update(0.15), null, 'hysteresis band: stroke continues');
  assert.equal(c.update(0.18), 'end', 'lifted clear: stroke ends');
  assert.equal(c.update(0.15), null, 'band from above does not restart');
  assert.equal(c.update(0.05), 'start', 'touch again restarts');
});

test('stroke arbiter: one owner, no cross-mode end or duplicate begin', () => {
  const a = new StrokeArbiter();
  assert.equal(a.begin('contact'), true);
  assert.equal(a.begin('trigger'), false, 'trigger cannot hijack contact stroke');
  assert.equal(a.canExtend('contact'), true);
  assert.equal(a.canExtend('trigger'), false);
  assert.equal(a.end('trigger'), false, 'trigger release cannot end contact stroke');
  assert.equal(a.drawing, true);
  assert.equal(a.end('contact'), true);
  assert.equal(a.begin('trigger'), true, 'next stroke can start after end');
  assert.equal(a.end('mouse', true), true, 'force end works (session end)');
  assert.equal(a.drawing, false);
});
