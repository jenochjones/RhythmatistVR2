import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HostSession, applyServerMessage, emptyState, hostPeerId, modeFromUrl, sanitizeRoom } from '../client/src/session.ts';
import type { ClientMessage, ServerMessage } from '@rithmatic/shared';

const circle = (cx: number, cz: number, r: number, n = 64) =>
  Array.from({ length: n + 1 }, (_, i) => { const a = i / n * 2 * Math.PI; return { x: cx + Math.cos(a) * r, z: cz + Math.sin(a) * r }; });
const wave = (x0: number, z0: number, len: number, cycles: number, amp: number) =>
  Array.from({ length: 81 }, (_, i) => { const t = i / 80; return { x: x0 + t * len, z: z0 + Math.sin(t * cycles * 2 * Math.PI) * amp }; });

/** Fake transport: a peer wired straight into the HostSession, collecting host messages. */
function fakePeer(host: HostSession, key: string) {
  const inbox: ServerMessage[] = [];
  const state = emptyState(host.room);
  let welcome: { role: string; playerId: number | null } | null = null;
  host.addPeer(key, msg => {
    inbox.push(msg);
    applyServerMessage(state, msg, { onWelcome: (role, playerId) => { welcome = { role, playerId }; } });
  });
  return {
    inbox, state,
    get welcome() { return welcome; },
    send: (m: ClientMessage) => host.handleMessage(key, m),
    join: (role: 'player' | 'spectator') => host.handleMessage(key, { type: 'join', room: host.room, role }),
  };
}

test('room codes sanitize and host peer id is deterministic', () => {
  assert.equal(sanitizeRoom(' arena! '), 'ARENA');
  assert.equal(sanitizeRoom(''), 'ARENA');
  assert.equal(hostPeerId('ARENA'), 'rithmatic-arena-arena-host');
  assert.equal(hostPeerId('duel-42'), 'rithmatic-arena-duel-42-host');
});

test('Pages query routing + local path routing', () => {
  assert.equal(modeFromUrl('/RhythmatistVR2/', '?room=ARENA'), 'play');
  assert.equal(modeFromUrl('/RhythmatistVR2/', '?mode=spectate&room=ARENA'), 'spectate');
  assert.equal(modeFromUrl('/spectate', '?room=ARENA'), 'spectate');
  assert.equal(modeFromUrl('/play', '?room=ARENA'), 'play');
  assert.equal(modeFromUrl('/', ''), 'play');
});

test('host + guest + spectator flow over fake transport', () => {
  const host = new HostSession('ARENA');
  const p1 = fakePeer(host, 'local');       // host player (loopback)
  const p2 = fakePeer(host, 'guest');       // second player
  const spec = fakePeer(host, 'spectator');
  const late = fakePeer(host, 'late');      // third player-wannabe -> spectator
  p1.join('player'); p2.join('player'); spec.join('spectator'); late.join('player');
  assert.deepEqual(p1.welcome, { role: 'player', playerId: 0 });
  assert.deepEqual(p2.welcome, { role: 'player', playerId: 1 });
  assert.deepEqual(spec.welcome, { role: 'spectator', playerId: null });
  assert.deepEqual(late.welcome, { role: 'spectator', playerId: null }, 'full room demotes to spectator');

  // Both draw warding; spectator inputs are ignored (read-only).
  p1.send({ type: 'stroke', lineKind: 'warding', points: circle(-3.4, 0, 1.25) });
  p2.send({ type: 'stroke', lineKind: 'warding', points: circle(3.4, 0, 1.25) });
  spec.send({ type: 'stroke', lineKind: 'warding', points: circle(0, 0, 1) });
  for (let i = 0; i < 5; i++) host.tick();
  for (const peer of [p1, p2, spec]) {
    assert.equal(peer.state.entities.filter(e => e.kind === 'warding').length, 2, 'both wardings replicated');
    assert.equal(peer.state.players.length, 2);
  }

  // Guest fires a Vigor wave; host sim damages guest's opponent... host is P1, so P2 shoots P1.
  p2.send({ type: 'stroke', lineKind: 'vigor', points: wave(2.4, 0, -0.9, 4, 0.12) });
  p2.send({ type: 'release' });
  for (let i = 0; i < 25 * 4; i++) host.tick();
  assert.ok(spec.state.players[0].integrity < 100, `spectator sees P1 damaged (${spec.state.players[0].integrity})`);
  assert.equal(p1.state.players[0].integrity, spec.state.players[0].integrity, 'host and spectator agree');

  // Presence + preview replicate; reset (allowed for spectators) clears the match.
  p2.send({ type: 'presence', avatar: { x: 3.1, z: 0.5 }, headY: 1.7, hand: { x: 2.8, z: 0.4 }, lineKind: 'vigor' });
  host.tick();
  assert.equal(spec.state.players[1].avatar.x, 3.1);
  spec.send({ type: 'reset' });
  assert.equal(p1.state.entities.length, 0);
  assert.equal(p2.state.players[0].integrity, 100);

  // Guest disconnect frees the slot for a new player.
  host.removePeer('guest');
  const p2b = fakePeer(host, 'guest2');
  p2b.join('player');
  assert.deepEqual(p2b.welcome, { role: 'player', playerId: 1 });
});
