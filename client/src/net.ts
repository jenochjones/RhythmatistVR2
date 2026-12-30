// Peer-to-peer networking (default; works on GitHub Pages with no server).
// The first player to claim the room's deterministic PeerJS id hosts the
// Arena simulation in their browser; the second player and any spectators
// connect to that host over WebRTC data channels (PeerJS cloud broker does
// signalling only). If the host id is taken we join as guest; if the host
// leaves after we joined, the match ends (no host migration).
// Add ?net=ws to use the optional local Node/WebSocket server instead.
import type { ClientMessage, GameEvent, PlayerId, ServerMessage } from '@rithmatic/shared';
import { applyServerMessage, emptyState, hostPeerId, sanitizeRoom, HostSession } from './session.js';
import type { ClientState } from './session.js';
export type { ClientState } from './session.js';
export const roomFromUrl = () => sanitizeRoom(new URLSearchParams(location.search).get('room') || 'ARENA');

export class Net {
  role: 'player' | 'spectator' = 'spectator';
  playerId: PlayerId | null = null;
  isHost = false;
  state: ClientState;
  onUpdate = () => {};
  onEvent = (_e: GameEvent) => {};
  onWelcome = () => {};
  onStatus = (_msg: string) => {};
  private room: string;
  private ws: WebSocket | null = null;
  private host: HostSession | null = null;
  private hostTimer: ReturnType<typeof setInterval> | null = null;
  private conn: { send: (m: unknown) => void; open: boolean } | null = null;
  private joined = false;
  private dead = false;

  constructor(room: string, private roleWanted: 'player' | 'spectator') {
    this.room = sanitizeRoom(room);
    this.state = emptyState(this.room);
  }

  connect() {
    if (new URLSearchParams(location.search).get('net') === 'ws') this.connectWs();
    else void this.connectP2P();
  }

  private receive(msg: ServerMessage) {
    applyServerMessage(this.state, msg, {
      onWelcome: (role, playerId) => {
        this.role = role; this.playerId = playerId; this.joined = true; this.onWelcome();
      },
      onEvent: e => this.onEvent(e),
    });
    this.onUpdate();
  }

  send(m: ClientMessage) {
    if (this.host) { this.host.handleMessage('local', m); return; }
    if (this.conn?.open) { try { this.conn.send(m); } catch { /* peer gone */ } return; }
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  // ---- PeerJS host/guest ----
  private async connectP2P() {
    let PeerCtor: typeof import('peerjs').default;
    try { PeerCtor = (await import('peerjs')).default; }
    catch { this.onStatus('Networking library failed to load — check your connection and reload.'); return; }
    if (this.roleWanted === 'player') this.tryHost(PeerCtor);
    else this.joinAsGuest(PeerCtor);
  }

  private tryHost(PeerCtor: typeof import('peerjs').default) {
    const peer = new PeerCtor(hostPeerId(this.room));
    peer.on('open', () => {
      // We claimed the room: host the simulation locally.
      this.isHost = true;
      this.host = new HostSession(this.room);
      this.host.addPeer('local', msg => this.receive(msg));
      this.host.handleMessage('local', { type: 'join', room: this.room, role: 'player' });
      this.hostTimer = setInterval(() => this.host?.tick(1 / 25), 40);
      this.onStatus(`Hosting room ${this.room} — share the room code; Player 2 joins with the same code.`);
      peer.on('connection', conn => {
        const key = conn.peer;
        this.host?.addPeer(key, msg => { if (conn.open) { try { conn.send(msg); } catch { /* gone */ } } });
        conn.on('data', data => this.host?.handleMessage(key, data as ClientMessage));
        conn.on('close', () => this.host?.removePeer(key));
        conn.on('error', () => this.host?.removePeer(key));
      });
    });
    peer.on('error', (err: { type?: string }) => {
      if (this.isHost) return;
      if (err.type === 'unavailable-id') {
        // Someone else already hosts this room — join them as guest.
        try { peer.destroy(); } catch { /* noop */ }
        this.joinAsGuest(PeerCtor);
      } else if (err.type === 'network' || err.type === 'server-error' || err.type === 'socket-error') {
        this.onStatus('Could not reach the PeerJS broker — retrying…');
        try { peer.destroy(); } catch { /* noop */ }
        setTimeout(() => { if (!this.dead && !this.isHost) this.tryHost(PeerCtor); }, 3000);
      }
    });
  }

  private joinAsGuest(PeerCtor: typeof import('peerjs').default, attempt = 0) {
    const peer = new PeerCtor();
    let settled = false;
    const retry = (why: string) => {
      if (settled || this.dead) return; settled = true;
      try { peer.destroy(); } catch { /* noop */ }
      if (this.joined) {
        this.dead = true;
        this.onStatus('Host left — match ended. Reload to host or join a new room.');
      } else {
        this.onStatus(why);
        setTimeout(() => { if (!this.dead) this.joinAsGuest(PeerCtor, attempt + 1); }, 3000);
      }
    };
    peer.on('open', () => {
      const conn = peer.connect(hostPeerId(this.room), { reliable: true });
      this.conn = conn as unknown as { send: (m: unknown) => void; open: boolean };
      conn.on('open', () => conn.send({ type: 'join', room: this.room, role: this.roleWanted } satisfies ClientMessage));
      conn.on('data', data => this.receive(data as ServerMessage));
      conn.on('close', () => retry(`Waiting for a host in room ${this.room}… (Player 1 opens the room first)`));
      conn.on('error', () => retry(`Waiting for a host in room ${this.room}… (Player 1 opens the room first)`));
      // If the host never answers (not registered yet), PeerJS may stay silent.
      setTimeout(() => { if (!this.joined) retry(`Waiting for a host in room ${this.room}… (Player 1 opens the room first)`); }, 8000);
    });
    peer.on('error', (err: { type?: string }) => {
      if (err.type === 'peer-unavailable') retry(`Waiting for a host in room ${this.room}… (Player 1 opens the room first)`);
      else if (!this.joined) retry('Could not reach the PeerJS broker — retrying…');
    });
    peer.on('disconnected', () => { if (!this.joined) retry('Disconnected from broker — retrying…'); });
  }

  // ---- Optional local Node/WebSocket server (?net=ws) ----
  private connectWs() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const port = location.port === '5173' ? '8443' : location.port;
    const host = port ? `${location.hostname}:${port}` : location.host;
    this.ws = new WebSocket(`${proto}://${host}/ws`);
    this.ws.onopen = () => this.send({ type: 'join', room: this.room, role: this.roleWanted });
    this.ws.onmessage = ev => this.receive(JSON.parse(ev.data) as ServerMessage);
    this.ws.onclose = () => setTimeout(() => this.connectWs(), 1500);
  }
}
