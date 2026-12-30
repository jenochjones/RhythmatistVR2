import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyStroke } from '@rithmatic/shared';
import { modeFromUrl } from '../client/src/session.ts';

const circle = (cx: number, cz: number, r: number, n = 64, ry = r) =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = i / n * 2 * Math.PI; return { x: cx + Math.cos(a) * r, z: cz + Math.sin(a) * ry };
  });
const wave = (x0: number, z0: number, len: number, cycles: number, amp: number) =>
  Array.from({ length: 81 }, (_, i) => {
    const t = i / 80; return { x: x0 + t * len, z: z0 + Math.sin(t * cycles * 2 * Math.PI) * amp };
  });
// Hand-drawn-ish jitter so tests aren't only perfect geometry.
const jitter = (pts: { x: number; z: number }[], amt = 0.03) =>
  pts.map((p, i) => ({ x: p.x + Math.sin(i * 12.9898) * amt, z: p.z + Math.cos(i * 78.233) * amt }));

test('classifier: big circle / ellipse -> warding', () => {
  assert.equal(classifyStroke(circle(-3.4, 0, 1.25)).kind, 'warding');
  assert.equal(classifyStroke(circle(-3.4, 0, 1.5, 64, 0.8)).kind, 'warding');
  assert.equal(classifyStroke(jitter(circle(-3.4, 0, 1.2))).kind, 'warding');
  const c = classifyStroke(circle(-3.4, 0, 1.25));
  assert.ok(c.closed && c.scores.circularity > 0.85 && c.precision > 0.85);
});

test('classifier: straight line -> forbiddance', () => {
  assert.equal(classifyStroke([{ x: -1.6, z: -1.4 }, { x: -1.6, z: 0 }, { x: -1.58, z: 1.4 }]).kind, 'forbiddance');
  const diag = Array.from({ length: 21 }, (_, i) => ({ x: -5 + i * 0.15, z: -1.5 + i * 0.14 }));
  assert.equal(classifyStroke(jitter(diag, 0.015)).kind, 'forbiddance');
  assert.ok(classifyStroke(diag).scores.straightness > 0.9);
});

test('classifier: sine wave -> vigor (even when fairly straight)', () => {
  assert.equal(classifyStroke(wave(-2.6, 0, 0.9, 3, 0.13)).kind, 'vigor');
  assert.equal(classifyStroke(wave(-2.6, 0, 1.8, 6, 0.1)).kind, 'vigor'); // straightness ~0.82
  assert.equal(classifyStroke(wave(-4.5, 0, 2.5, 1.5, 0.35)).kind, 'vigor'); // low freq, big amp
  const c = classifyStroke(wave(-2.6, 0, 0.9, 3, 0.13));
  assert.ok(c.scores.peaks >= 3 && c.scores.frequency > 2);
});

test('classifier: blob / star silhouette -> making', () => {
  assert.equal(classifyStroke(circle(-3.4, 0, 0.4, 40)).kind, 'making'); // small round = chalkling
  const star = Array.from({ length: 41 }, (_, i) => {
    const a = i / 40 * 2 * Math.PI, r = i % 2 ? 0.25 : 0.55;
    return { x: -3.4 + Math.cos(a) * r, z: Math.sin(a) * r };
  });
  assert.equal(classifyStroke(star).kind, 'making');
  const bigStar = star.map(p => ({ x: -3.4 + (p.x + 3.4) * 2.2, z: p.z * 2.2 }));
  assert.equal(classifyStroke(bigStar).kind, 'making'); // big but not circular
});

test('classifier: tiny stroke -> no verdict', () => {
  assert.equal(classifyStroke(circle(-3, 0, 0.08, 20)).kind, null);
  assert.equal(classifyStroke([{ x: 0, z: 0 }, { x: 0.05, z: 0 }]).kind, null);
});

test('mobile routing: ?mode=mobile and /mobile path', () => {
  assert.equal(modeFromUrl('/', '?mode=mobile&room=ARENA'), 'mobile');
  assert.equal(modeFromUrl('/mobile', '?room=ARENA'), 'mobile');
  assert.equal(modeFromUrl('/', '?mode=spectate&room=ARENA'), 'spectate');
  assert.equal(modeFromUrl('/', '?room=ARENA'), 'play');
});
