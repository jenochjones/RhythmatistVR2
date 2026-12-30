// Pure XR input logic, extracted from play.ts so it can be unit-tested
// without a headset. The bug this guards against: a single shared
// prevButtons array overwritten by EACH controller every frame, which made
// the dominant trigger look like a fresh press on every frame (the other
// controller's unpressed trigger was the "previous" state), resetting the
// stroke before it could accumulate points.

export type Hand = 'left' | 'right';

/** Per-controller button edge detection. State is keyed by handedness, so
 *  one controller can never clobber another's previous-frame buttons. */
export class EdgeTracker {
  private prev = new Map<string, boolean[]>();
  /** Call once per frame per input source. Returns edge(i) for that source. */
  update(handedness: string, pressed: boolean[]): (i: number) => boolean {
    const prev = this.prev.get(handedness) ?? [];
    const edge = (i: number) => !!pressed[i] && !prev[i];
    this.prev.set(handedness, [...pressed]);
    return edge;
  }
  reset(handedness?: string) {
    if (handedness) this.prev.delete(handedness);
    else this.prev.clear();
  }
}

export interface ControlMapping {
  /** Hand holding the chalk ball (dominant). */
  chalkHand: Hand;
  /** Hand carrying the menu (non-dominant). */
  menuHand: Hand;
  /** Button index on menuHand that toggles the menu (lower face: X left / A right). */
  menuButton: number;
  menuButtonName: string;
  /** Button index on chalkHand that releases Vigor/chalkling (lower face: A right / X left). */
  releaseButton: number;
  releaseButtonName: string;
  /** Button index on menuHand that cycles line (upper face: Y left / B right). */
  cycleButton: number;
  cycleButtonName: string;
}

/**
 * Symmetric mapping: menu toggle = non-dominant lower face button,
 * release = dominant lower face button, cycle = non-dominant upper face.
 * Right-handed (default): X menu, A release, Y cycle.
 * Left-handed (&hand=left): A menu (right hand), X release (left/chalk
 * hand), B cycle.
 */
export function controlMapping(dominant: Hand): ControlMapping {
  const menuHand: Hand = dominant === 'right' ? 'left' : 'right';
  return {
    chalkHand: dominant,
    menuHand,
    menuButton: 4,
    menuButtonName: menuHand === 'left' ? 'X' : 'A',
    releaseButton: 4,
    releaseButtonName: dominant === 'right' ? 'A' : 'X',
    cycleButton: 5,
    cycleButtonName: menuHand === 'left' ? 'Y' : 'B',
  };
}

/** Chalk ball radius (m). Ball center within CONTACT_Y of the floor counts
 *  as touching; it must rise above LIFT_Y to end the stroke (hysteresis so
 *  a hand hovering at the boundary doesn't stutter start/end). */
export const CHALK_BALL_RADIUS = 0.1;
export const CONTACT_Y = 0.12;
export const LIFT_Y = 0.17;

export type ContactTransition = 'start' | 'end' | null;

/** Ground-contact draw state machine for the chalk ball. */
export class ContactDraw {
  active = false;
  /** Feed the ball center height each frame; returns a transition if any. */
  update(ballY: number): ContactTransition {
    if (!this.active && ballY <= CONTACT_Y) { this.active = true; return 'start'; }
    if (this.active && ballY > LIFT_Y) { this.active = false; return 'end'; }
    return null;
  }
  reset() { this.active = false; }
}

export type StrokeMode = 'none' | 'contact' | 'trigger' | 'mouse';

/**
 * One-stroke-at-a-time arbitration between contact drawing, trigger
 * drawing, and mouse drawing. The first mode to begin owns the stroke;
 * other modes can't begin, extend, or end it. This prevents duplicate
 * submits when e.g. the ball touches the ground while the trigger is held.
 */
export class StrokeArbiter {
  mode: StrokeMode = 'none';
  get drawing() { return this.mode !== 'none'; }
  begin(mode: Exclude<StrokeMode, 'none'>): boolean {
    if (this.mode !== 'none') return false;
    this.mode = mode;
    return true;
  }
  canExtend(mode: Exclude<StrokeMode, 'none'>): boolean { return this.mode === mode; }
  /** End only if `mode` owns the stroke (or force). Returns true if ended. */
  end(mode: Exclude<StrokeMode, 'none'>, force = false): boolean {
    if (this.mode === 'none') return false;
    if (!force && this.mode !== mode) return false;
    this.mode = 'none';
    return true;
  }
}
