// Host-authoritative peer-to-peer session logic, transport-agnostic so it can
// be unit-tested with a fake transport. The host browser runs the Arena
// simulation (from @rithmatic/shared); guests/spectators send ClientMessages
// and receive welcome/snapshot/delta ServerMessages, exactly like the old
// WebSocket protocol.
import { Arena } from '@rithmatic/shared';
import type { ClientMessage, Entity, PlayerId, ServerMessage, Snapshot } from '@rithmatic/shared';

export interface ClientState extends Omit<Snapshot, 'type'> { entitiesMap: Map<string, Entity> }
export const emptyState = (room = ''): ClientState => ({
  room, tick: 0, phase: 'waiting', winner: null, players: [], entities: [], entitiesMap: new Map(), events: [],
});

/** Apply a server/host message to local client state. Returns true if it was a welcome. */
export function applyServerMessage(state: ClientState, msg: ServerMessage,
  hooks: { onWelcome?: (role: 'player' | 'spectator', playerId: PlayerId | null) => void;
           onEvent?: (e: Snapshot['events'][number]) => void } = {}): boolean {
  if (msg.type === 'welcome') { hooks.onWelcome?.(msg.role, msg.playerId); return true; }
  if (msg.type === 'snapshot') {
    Object.assign(state, msg, { entitiesMap: new Map(msg.entities.map(e => [e.id, e])) });
    msg.events.forEach(e => hooks.onEvent?.(e));
  } else if (msg.type === 'delta') {
    state.tick = msg.tick; state.phase = msg.phase; state.winner = msg.winner;
    state.players = msg.players; state.debug = msg.debug;
    for (const e of msg.upserts) state.entitiesMap.set(e.id, e);
    for (const id of msg.removed) state.entitiesMap.delete(id);
    state.entities = [...state.entitiesMap.values()];
    msg.events.forEach(e => hooks.onEvent?.(e));
  }
  return false;
}

/** Deterministic PeerJS id for a room's host. Room codes are sanitized to [A-Z0-9-]. */
export function sanitizeRoom(room: string): string {
  return (room || 'ARENA').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 24) || 'ARENA';
}
export const hostPeerId = (room: string) => `rithmatic-arena-${sanitizeRoom(room).toLowerCase()}-host`;

/** Mode routing that works on GitHub Pages (query string) and the local server (paths). */
export function modeFromUrl(pathname: string, search: string): 'play' | 'spectate' | 'mobile' {
  const mode = new URLSearchParams(search).get('mode');
  if (mode === 'spectate' || mode === 'play' || mode === 'mobile') return mode;
  if (/(^|\/)mobile\/?$/.test(pathname)) return 'mobile';
  return /(^|\/)spectate\/?$/.test(pathname) ? 'spectate' : 'play';
}

type Send = (msg: ServerMessage) => void;
interface PeerSlot { role: 'player' | 'spectator'; playerId: PlayerId | null; send: Send }

/**
 * The host's authoritative session. The host player joins via joinLocal();
 * remote guests/spectators via addPeer(key, send) + handleMessage(key, msg).
 */
export class HostSession {
  readonly arena: Arena;
  private peers = new Map<string, PeerSlot>();
  constructor(readonly room: string) { this.arena = new Arena(sanitizeRoom(room)); }

  private broadcast(msg: ServerMessage) { for (const p of this.peers.values()) p.send(msg); }
  private broadcastSnapshot() { this.broadcast(this.arena.snapshot()); }

  /** Register a peer transport; returns nothing — peer must send {type:'join'} next. */
  addPeer(key: string, send: Send) { this.peers.set(key, { role: 'spectator', playerId: null, send }); }

  removePeer(key: string) {
    const p = this.peers.get(key); if (!p) return;
    this.peers.delete(key);
    if (p.playerId !== null) {
      this.arena.players[p.playerId].connected = false;
      this.arena.clearPreview(p.playerId);
      this.broadcastSnapshot();
    }
  }

  handleMessage(key: string, msg: ClientMessage) {
    const peer = this.peers.get(key); if (!peer) return;
    if (msg.type === 'join') {
      if (msg.role === 'player') {
        const free = this.arena.players.find(p => !p.connected);
        if (free) {
          peer.role = 'player'; peer.playerId = free.id; free.connected = true;
          if (msg.name) free.name = msg.name.slice(0, 24);
          if (this.arena.phase === 'waiting') this.arena.phase = 'playing';
        } else { peer.role = 'spectator'; peer.playerId = null; }
      } else { peer.role = 'spectator'; peer.playerId = null; }
      peer.send({ type: 'welcome', room: this.arena.room, role: peer.role, playerId: peer.playerId });
      peer.send(this.arena.snapshot());
      return;
    }
    if (msg.type === 'ping') { peer.send({ type: 'pong' }); return; }
    if (msg.type === 'reset') { this.arena.reset(); this.broadcastSnapshot(); return; }
    if (peer.role !== 'player' || peer.playerId === null) return; // spectators read-only (except reset)
    const pid = peer.playerId;
    if (msg.type === 'stroke-preview') this.arena.preview(pid, msg.lineKind, msg.points);
    else if (msg.type === 'stroke') this.arena.submitStroke(pid, msg.lineKind, msg.points, msg.width);
    else if (msg.type === 'release') this.arena.release(pid, msg.entityId);
    else if (msg.type === 'presence') this.arena.setPresence(pid, msg.avatar, msg.headY, msg.hand, msg.lineKind);
  }

  /** Advance the simulation one tick and broadcast the delta to every peer (incl. host loopback). */
  tick(dt = 1 / 25) {
    this.arena.tick(dt);
    const d = this.arena.delta();
    this.broadcast({ type: 'delta', room: this.arena.room, tick: this.arena.tickCount,
      phase: this.arena.phase, winner: this.arena.winner, players: this.arena.players, ...d });
  }
}
