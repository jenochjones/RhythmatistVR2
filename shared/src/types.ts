export interface Vec2 { x: number; z: number }
export type PlayerId = 0 | 1;
export type LineKind = 'warding' | 'forbiddance' | 'vigor' | 'making' | 'eraser';
export type EntityKind = 'warding' | 'forbiddance' | 'pending-vigor' | 'pending-making' | 'vigor' | 'chalkling' | 'preview';

export const ARENA = { width: 12, depth: 8, halfWidth: 6, halfDepth: 4, floorY: 0, chalkY: 0.02 } as const;
/** Spawn pose per player: P1 west half facing +x (toward center/opponent),
 *  P2 east half facing -x. Yaw is rig rotation.y (XR forward is local -z). */
export function spawnForPlayer(id: PlayerId): { x: number; z: number; yaw: number } {
  return id === 0 ? { x: -3.4, z: 0, yaw: -Math.PI / 2 } : { x: 3.4, z: 0, yaw: Math.PI / 2 };
}
export const PLAYER_COLORS = [
  { chalk: '#F5F3EE', emissive: '#9fd0ff', name: 'Player 1' },
  { chalk: '#EFE9DE', emissive: '#ffb85c', name: 'Player 2' },
] as const;

export interface BindPoint { id: string; pos: Vec2; angle: number; occupiedBy?: string }
export interface WardingSegment { hp: number; maxHp: number; angle: number }
export interface ChalklingStats { attack: number; defense: number; speed: number; maxHp: number; legs: number; jaggedness: number }
export interface Entity {
  id: string; kind: EntityKind; owner: PlayerId; points: Vec2[];
  precision: number; height: number; width: number; version: number;
  center?: Vec2; radiusX?: number; radiusZ?: number; primary?: boolean;
  segments?: WardingSegment[]; bindPoints?: BindPoint[];
  heading?: Vec2; velocity?: Vec2; damage?: number; knockback?: number; frequency?: number; amplitude?: number;
  hp?: number; maxHp?: number; stats?: ChalklingStats; tethered?: boolean; tetherPoint?: Vec2; state?: string;
  lineKind?: LineKind;
}
export interface PlayerState {
  id: PlayerId; connected: boolean; name: string; integrity: number; precisionAvg: number;
  strokes: number; wavesFired: number; chalklingsReleased: number;
  avatar: Vec2; headY: number; hand: Vec2; lineKind: LineKind;
}
export interface GameEvent { type: 'ricochet'|'thud'|'shatter'|'release'|'blocked'|'erase'|'bind'|'win'|'chalkling-down'|'draw'; pos?: Vec2; owner?: PlayerId; message?: string }
export interface Snapshot {
  type: 'snapshot'; room: string; tick: number; phase: 'waiting'|'playing'|'finished'; winner: PlayerId | null;
  players: PlayerState[]; entities: Entity[]; events: GameEvent[]; debug?: DebugInfo;
}
export interface Delta {
  type: 'delta'; room: string; tick: number; phase: Snapshot['phase']; winner: PlayerId | null;
  players: PlayerState[]; upserts: Entity[]; removed: string[]; events: GameEvent[]; debug?: DebugInfo;
}
export interface DebugInfo { normals: { pos: Vec2; normal: Vec2 }[] }
export type ClientMessage =
  | { type: 'join'; room: string; role: 'player'|'spectator'; name?: string }
  | { type: 'stroke-preview'; lineKind: LineKind; points: Vec2[] }
  | { type: 'stroke'; lineKind: LineKind; points: Vec2[]; width?: number }
  | { type: 'release'; entityId?: string }
  | { type: 'presence'; avatar: Vec2; headY: number; hand: Vec2; lineKind: LineKind }
  | { type: 'reset' }
  | { type: 'ping' };
export type ServerMessage = Snapshot | Delta
  | { type: 'welcome'; room: string; role: 'player'|'spectator'; playerId: PlayerId | null }
  | { type: 'error'; message: string }
  | { type: 'pong' };
