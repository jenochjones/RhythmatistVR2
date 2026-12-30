// Shape-first stroke classification for the mobile 2D test client (and any
// future shape-driven input). The drawing motion determines the line type:
//   big near-circular closed loop  -> Warding
//   long straight open stroke      -> Forbiddance
//   wavy / sinusoidal open stroke  -> Vigor
//   other closed silhouette        -> Making (chalkling)
// Scores reuse the same geometry evaluators the Arena uses for precision,
// so what the classifier reports is what the simulation will score.
import {
  clamp, centroid, dist, evaluateChalkling, evaluateStraightness, evaluateVigor,
  evaluateWarding, norm, perp, polygonArea, polylineLength, resample, sub, dot,
} from './geometry.js';
import type { LineKind, Vec2 } from './types.js';

export type ClassifiedKind = Exclude<LineKind, 'eraser'>;

export interface StrokeClassification {
  /** Detected line type, or null when the stroke is too small to judge. */
  kind: ClassifiedKind | null;
  /** 0..1 confidence in the detected kind (the winning score). */
  confidence: number;
  /** Precision the Arena will assign this stroke as its detected kind, 0..1. */
  precision: number;
  closed: boolean;
  length: number;
  /** Individual shape scores, all 0..1 except where noted — for feedback UI. */
  scores: {
    circularity: number;
    straightness: number;
    /** Wave quality: consistency weighted by having real oscillations. */
    wave: number;
    /** Silhouette quality (jaggedness/defense blend, as Arena scores Making). */
    silhouette: number;
    closure: number;
    /** Vigor oscillations per metre and half-height, for display. */
    frequency: number;
    amplitude: number;
    peaks: number;
  };
  reason: string;
}

/** Count oscillation peaks of the stroke around its start->end axis. */
function countPeaks(pts: Vec2[]): number {
  if (pts.length < 5) return 0;
  const start = pts[0], end = pts[pts.length - 1];
  const heading = norm(sub(end, start));
  const side = perp(heading);
  const vs = pts.map(p => dot(sub(p, start), side));
  let peaks = 0;
  for (let i = 2; i < vs.length - 1; i++) {
    const d1 = vs[i] - vs[i - 1], d2 = vs[i + 1] - vs[i];
    if ((d1 > 0.002 && d2 < -0.002) || (d1 < -0.002 && d2 > 0.002)) peaks++;
  }
  return peaks;
}

export function classifyStroke(raw: Vec2[]): StrokeClassification {
  const pts = resample(raw.filter(p => isFinite(p.x) && isFinite(p.z)), 0.04);
  const length = polylineLength(pts);
  const empty = {
    circularity: 0, straightness: 0, wave: 0, silhouette: 0, closure: 0,
    frequency: 0, amplitude: 0, peaks: 0,
  };
  if (pts.length < 3 || length < 0.3) {
    return { kind: null, confidence: 0, precision: 0, closed: false, length,
      scores: empty, reason: 'Too small — draw a bigger shape' };
  }

  const gap = dist(pts[0], pts[pts.length - 1]);
  const area = polygonArea(pts);
  const c = centroid(pts);
  const meanRadius = pts.reduce((a, p) => a + dist(p, c), 0) / pts.length;
  const xs = pts.map(p => p.x), zs = pts.map(p => p.z);
  const bboxW = Math.max(...xs) - Math.min(...xs);
  const bboxD = Math.max(...zs) - Math.min(...zs);
  const aspect = Math.min(bboxW, bboxD) / Math.max(0.01, Math.max(bboxW, bboxD));

  const ward = evaluateWarding(pts);
  const straightness = evaluateStraightness(pts);
  const vigor = evaluateVigor(pts);
  const chalk = evaluateChalkling(pts);
  const peaks = countPeaks(pts);
  // Wave score needs real oscillation: a straight line has consistency ~1
  // but no peaks/amplitude, so gate consistency by both.
  const wave = clamp(
    vigor.consistency * clamp(peaks / 4, 0, 1) * clamp(vigor.amplitude / 0.09, 0, 1), 0, 1);
  const silhouette = clamp(0.4 + chalk.jaggedness * 0.3 + chalk.defense * 0.3, 0, 1);
  const scores = {
    circularity: ward.circularity, straightness, wave, silhouette,
    closure: ward.closure, frequency: vigor.frequency, amplitude: vigor.amplitude, peaks,
  };

  // Closed loop: ends meet (relative to size) and it encloses real area.
  if (gap <= 0.2 && meanRadius <= 0.14) {
    return { kind: null, confidence: 0, precision: 0, closed: true, length,
      scores, reason: 'Too small — draw a bigger shape' };
  }
  const closed = gap <= Math.max(0.38, length * 0.16) && area > 0.04 && meanRadius > 0.14;
  if (closed) {
    // A warding circle is BIG (you stand in it) and roundish. A small round
    // blob is a chalkling; a big jagged/star silhouette is also a chalkling.
    const bigEnough = meanRadius >= 0.55 || Math.hypot(bboxW, bboxD) >= 1.5;
    if (bigEnough && ward.circularity >= 0.62 && aspect >= 0.38) {
      return { kind: 'warding', confidence: ward.circularity, precision: ward.circularity,
        closed, length, scores,
        reason: `Closed loop, circularity ${(ward.circularity * 100).toFixed(0)}%` };
    }
    return { kind: 'making', confidence: Math.max(silhouette, 1 - ward.circularity * 0.5),
      precision: silhouette, closed, length, scores,
      reason: bigEnough
        ? `Closed silhouette (circularity only ${(ward.circularity * 100).toFixed(0)}%)`
        : 'Small closed silhouette — chalkling-sized' };
  }

  // Open stroke: straight vs wavy. Real oscillation wins over straightness,
  // because a shallow sine can still score fairly straight.
  if (peaks >= 3 && vigor.amplitude >= 0.045 && wave >= 0.3) {
    return { kind: 'vigor', confidence: Math.max(wave, vigor.consistency * 0.8),
      precision: vigor.consistency, closed, length, scores,
      reason: `Wavy line — ${vigor.frequency.toFixed(1)} waves/m, amplitude ${vigor.amplitude.toFixed(2)} m` };
  }
  if (straightness >= 0.72) {
    return { kind: 'forbiddance', confidence: straightness, precision: straightness,
      closed, length, scores,
      reason: `Straight line, straightness ${(straightness * 100).toFixed(0)}%` };
  }
  // Ambiguous open stroke: pick the stronger signal so the tester still gets
  // a verdict to react to, with the scores shown.
  if (wave > straightness * 0.8 && peaks >= 2) {
    return { kind: 'vigor', confidence: wave, precision: vigor.consistency,
      closed, length, scores, reason: 'Mostly wavy — try bigger, even waves for Vigor' };
  }
  return { kind: 'forbiddance', confidence: straightness, precision: straightness,
    closed, length, scores,
    reason: 'Mostly straight — draw straighter for a stronger wall' };
}

export const KIND_LABEL: Record<ClassifiedKind, string> = {
  warding: 'Warding ○', forbiddance: 'Forbiddance —', vigor: 'Vigor ∿', making: 'Making ✦',
};
