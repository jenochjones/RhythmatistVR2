// Mobile 2D test client (?mode=mobile): draw with a finger/mouse on your
// half of the arena at full-screen scale, watch the whole 12x8 arena in the
// upper-left minimap, and let the SHAPE decide the line type (shared
// classifyStroke). Connects to the same peer-to-peer room as VR/desktop, so
// a phone can duel a Quest; ?solo=1 runs a local sim with a dummy opponent
// warding so vigor/chalklings have a target with nobody else online.
import { ARENA, PLAYER_COLORS, classifyStroke, KIND_LABEL, spawnForPlayer } from '@rithmatic/shared';
import type { ClassifiedKind, ClientMessage, GameEvent, LineKind, PlayerId, StrokeClassification, Vec2 } from '@rithmatic/shared';
import { Net, roomFromUrl } from './net.js';
import { HostSession, applyServerMessage, emptyState } from './session.js';
import type { ClientState } from './session.js';
import { GameAudio } from './audio.js';

interface Transport {
  state: ClientState; playerId: PlayerId | null; role: 'player' | 'spectator'; isHost: boolean;
  onUpdate: () => void; onEvent: (e: GameEvent) => void;
  onWelcome: () => void; onStatus: (m: string) => void;
  send: (m: ClientMessage) => void; connect: () => void;
}

/** Solo practice: local HostSession + a dummy P2 with a warding circle. */
class SoloNet implements Transport {
  state: ClientState; playerId: PlayerId | null = 0; role: 'player' | 'spectator' = 'player'; isHost = true;
  onUpdate = () => {}; onEvent = (_e: GameEvent) => {};
  onWelcome = () => {}; onStatus = (_m: string) => {};
  private host: HostSession;
  constructor(room: string) {
    this.state = emptyState(room);
    this.host = new HostSession(room);
    const recv = (msg: Parameters<typeof applyServerMessage>[1]) =>
      { applyServerMessage(this.state, msg, { onEvent: e => this.onEvent(e) }); this.onUpdate(); };
    this.host.addPeer('local', recv);
    this.host.addPeer('dummy', () => {});
    this.host.handleMessage('local', { type: 'join', room, role: 'player' });
    this.host.handleMessage('dummy', { type: 'join', room, role: 'player' });
    const ring = Array.from({ length: 65 }, (_, i) => {
      const a = i / 64 * 2 * Math.PI; return { x: 3.4 + Math.cos(a) * 1.25, z: Math.sin(a) * 1.25 };
    });
    this.host.handleMessage('dummy', { type: 'stroke', lineKind: 'warding', points: ring });
    setInterval(() => this.host.tick(1 / 25), 40);
  }
  send(m: ClientMessage) {
    if (m.type === 'reset') { // re-seed the dummy warding after a reset
      this.host.handleMessage('local', m);
      const ring = Array.from({ length: 65 }, (_, i) => {
        const a = i / 64 * 2 * Math.PI; return { x: 3.4 + Math.cos(a) * 1.25, z: Math.sin(a) * 1.25 };
      });
      this.host.handleMessage('dummy', { type: 'stroke', lineKind: 'warding', points: ring });
      return;
    }
    this.host.handleMessage('local', m);
  }
  connect() { this.onWelcome(); this.onStatus('Solo practice vs dummy warding — draw a big circle first'); }
}

const KIND_COLOR: Record<string, string> = {
  warding: '#9fd0ff', forbiddance: '#f5f3ee', vigor: '#7df0c8', making: '#ffd97d', eraser: '#ff9d9d',
};

export function startMobile() {
  const params = new URLSearchParams(location.search);
  const room = roomFromUrl();
  const solo = params.get('solo') === '1';
  const net: Transport = solo ? new SoloNet(room) : new Net(room, 'player');
  const audio = new GameAudio();

  document.body.innerHTML = '';
  const style = document.createElement('style');
  style.textContent = `
    html,body{margin:0;height:100%;overflow:hidden;background:#0b0e13;color:#f5f3ee;
      font-family:Inter,system-ui,sans-serif;-webkit-user-select:none;user-select:none;
      -webkit-touch-callout:none;overscroll-behavior:none}
    #m-main{position:fixed;inset:0;touch-action:none;display:block}
    #m-map-wrap{position:fixed;top:calc(env(safe-area-inset-top,0px) + 8px);left:8px;z-index:20;
      background:rgba(10,13,18,.88);border:1px solid #3a4356;border-radius:12px;padding:6px;
      pointer-events:none;box-shadow:0 6px 24px rgba(0,0,0,.5)}
    #m-map{display:block;width:min(42vw,230px);aspect-ratio:12/8}
    #m-map-label{font-size:11px;color:#cbd5e1;text-align:center;padding-top:4px;line-height:1.35}
    #m-status{position:fixed;top:calc(env(safe-area-inset-top,0px) + 8px);right:8px;z-index:20;
      max-width:52vw;text-align:right;font-size:12px;color:#cbd5e1;pointer-events:none;
      text-shadow:0 1px 4px #000}
    #m-detect{position:fixed;left:50%;transform:translateX(-50%);z-index:20;pointer-events:none;
      bottom:calc(env(safe-area-inset-bottom,0px) + 118px);background:rgba(10,13,18,.88);
      border:1px solid #3a4356;border-radius:12px;padding:8px 14px;text-align:center;max-width:94vw}
    #m-detect b{font-size:19px} #m-scores{font-size:11.5px;color:#94a3b8;margin-top:2px}
    #m-bar{position:fixed;left:0;right:0;bottom:0;z-index:30;display:flex;flex-direction:column;gap:6px;
      padding:8px 8px calc(env(safe-area-inset-bottom,0px) + 8px);
      background:linear-gradient(transparent,rgba(5,7,11,.92) 30%)}
    #m-bar .row{display:flex;gap:6px;justify-content:center;flex-wrap:wrap}
    #m-bar button{background:#1c2534;color:#f5f3ee;border:1px solid #4a5872;border-radius:10px;
      padding:10px 13px;font:inherit;font-size:14px;touch-action:manipulation}
    #m-bar button.active{background:#f5f3ee;color:#111827;border-color:#f5f3ee;font-weight:700}
    #m-bar button.primary{background:#2563eb;border-color:#cfe7ff;color:#fff;font-weight:800;min-width:130px}
    #m-bar button.small{padding:6px 9px;font-size:12px;opacity:.92}`;
  document.head.appendChild(style);

  const main = document.createElement('canvas'); main.id = 'm-main';
  const mapWrap = document.createElement('div'); mapWrap.id = 'm-map-wrap';
  const map = document.createElement('canvas'); map.id = 'm-map';
  const mapLabel = document.createElement('div'); mapLabel.id = 'm-map-label';
  mapWrap.append(map, mapLabel);
  const status = document.createElement('div'); status.id = 'm-status';
  const detect = document.createElement('div'); detect.id = 'm-detect';
  detect.innerHTML = '<b>Draw a shape</b><div id="m-scores">big circle = Warding · straight = Forbiddance · wave = Vigor · blob/star = Making</div>';
  const bar = document.createElement('div'); bar.id = 'm-bar';
  document.body.append(main, mapWrap, status, detect, bar);

  let override: ClassifiedKind | 'auto' = 'auto';
  let eraser = false;
  const mkBtn = (label: string, cls = '') => {
    const b = document.createElement('button'); b.textContent = label; b.className = cls; return b;
  };
  const releaseBtn = mkBtn('Release ▶', 'primary');
  releaseBtn.onclick = () => { audio.ensure(); net.send({ type: 'release' }); };
  const eraserBtn = mkBtn('Eraser');
  eraserBtn.onclick = () => { eraser = !eraser; eraserBtn.classList.toggle('active', eraser); showDetect(); };
  const resetBtn = mkBtn('Reset');
  resetBtn.onclick = () => net.send({ type: 'reset' });
  const soloBtn = mkBtn(solo ? 'Join room' : 'Solo dummy');
  soloBtn.onclick = () => {
    const u = new URL(location.href);
    if (solo) u.searchParams.delete('solo'); else u.searchParams.set('solo', '1');
    location.href = u.toString();
  };
  const row1 = document.createElement('div'); row1.className = 'row';
  row1.append(releaseBtn, eraserBtn, resetBtn, soloBtn);
  const row2 = document.createElement('div'); row2.className = 'row';
  const overrideBtns = new Map<string, HTMLButtonElement>();
  for (const [key, label] of [['auto', 'Auto (shape)'], ['warding', '○'], ['forbiddance', '—'],
      ['vigor', '∿'], ['making', '✦']] as const) {
    const b = mkBtn(label, 'small' + (key === 'auto' ? ' active' : ''));
    b.title = key === 'auto' ? 'Type from shape' : `Force ${key}`;
    b.onclick = () => {
      override = key; eraser = false; eraserBtn.classList.remove('active');
      overrideBtns.forEach((x, k) => x.classList.toggle('active', k === key)); showDetect();
    };
    overrideBtns.set(key, b); row2.appendChild(b);
  }
  bar.append(row1, row2);

  // ---- view transform: own half fills the screen ----
  const pid = () => net.playerId ?? 0;
  let view = { scale: 50, ox: 0, oy: 0 };
  function computeView() {
    const w = innerWidth, h = innerHeight;
    // Own half plus a sliver across the center line so the opponent edge shows.
    const x0 = pid() === 0 ? -ARENA.halfWidth - 0.15 : -0.85;
    const x1 = pid() === 0 ? 0.85 : ARENA.halfWidth + 0.15;
    const z0 = -ARENA.halfDepth - 0.25, z1 = ARENA.halfDepth + 0.25;
    const scale = Math.min(w / (x1 - x0), h / (z1 - z0));
    view = { scale, ox: w / 2 - (x0 + x1) / 2 * scale, oy: h / 2 - (z0 + z1) / 2 * scale };
  }
  const toScreen = (p: Vec2) => ({ x: view.ox + p.x * view.scale, y: view.oy + p.z * view.scale });
  const toWorld = (sx: number, sy: number): Vec2 => {
    const p = { x: (sx - view.ox) / view.scale, z: (sy - view.oy) / view.scale };
    p.x = Math.max(pid() === 0 ? -ARENA.halfWidth : 0.02, Math.min(pid() === 0 ? -0.02 : ARENA.halfWidth, p.x));
    p.z = Math.max(-ARENA.halfDepth, Math.min(ARENA.halfDepth, p.z));
    return p;
  };

  function fitCanvas(cv: HTMLCanvasElement) {
    const dpr = Math.min(devicePixelRatio || 1, 2.5);
    const r = cv.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    const ctx = cv.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w: r.width, h: r.height };
  }

  function drawEntities(ctx: CanvasRenderingContext2D, proj: (p: Vec2) => { x: number; y: number },
      pxPerM: number, detailed: boolean) {
    const st = net.state;
    for (const e of st.entities) {
      const col = PLAYER_COLORS[e.owner];
      ctx.lineJoin = ctx.lineCap = 'round';
      const path = (pts: Vec2[], close = false) => {
        if (pts.length < 2) return;
        ctx.beginPath();
        pts.forEach((p, i) => { const s = proj(p); i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y); });
        if (close) ctx.closePath();
      };
      if (e.kind === 'warding') {
        ctx.strokeStyle = col.emissive; ctx.globalAlpha = 0.95;
        ctx.lineWidth = Math.max(2, pxPerM * 0.055);
        path(e.points, true); ctx.stroke(); ctx.globalAlpha = 1;
        if (detailed && e.bindPoints) for (const b of e.bindPoints) {
          const s = proj(b.pos); ctx.fillStyle = '#ffe9a8';
          ctx.beginPath(); ctx.arc(s.x, s.y, Math.max(2.5, pxPerM * 0.045), 0, 7); ctx.fill();
        }
      } else if (e.kind === 'forbiddance') {
        ctx.strokeStyle = col.chalk; ctx.lineWidth = Math.max(2.5, pxPerM * 0.09);
        path(e.points); ctx.stroke();
        ctx.strokeStyle = col.emissive; ctx.lineWidth = Math.max(1, pxPerM * 0.03);
        path(e.points); ctx.stroke();
      } else if (e.kind === 'vigor' || e.kind === 'pending-vigor') {
        ctx.strokeStyle = e.kind === 'vigor' ? '#7df0c8' : col.emissive;
        ctx.setLineDash(e.kind === 'vigor' ? [] : [6, 5]);
        ctx.lineWidth = Math.max(2, pxPerM * 0.05); path(e.points); ctx.stroke(); ctx.setLineDash([]);
      } else if (e.kind === 'chalkling' || e.kind === 'pending-making') {
        ctx.strokeStyle = e.kind === 'chalkling' ? '#ffd97d' : col.emissive;
        ctx.setLineDash(e.kind === 'chalkling' ? [] : [6, 5]);
        ctx.lineWidth = Math.max(2, pxPerM * 0.045); path(e.points, true); ctx.stroke(); ctx.setLineDash([]);
        if (detailed && e.center && e.hp !== undefined && e.maxHp) {
          const s = proj(e.center);
          ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fillRect(s.x - 18, s.y - pxPerM * 0.42, 36, 5);
          ctx.fillStyle = '#ffd97d'; ctx.fillRect(s.x - 18, s.y - pxPerM * 0.42, 36 * Math.max(0, e.hp / e.maxHp), 5);
        }
      } else if (e.kind === 'preview' && e.owner !== pid()) {
        ctx.strokeStyle = col.chalk; ctx.globalAlpha = 0.55;
        ctx.lineWidth = Math.max(1.5, pxPerM * 0.04); path(e.points); ctx.stroke(); ctx.globalAlpha = 1;
      }
    }
    // Avatars / spawns
    st.players.forEach((p, i) => {
      const s = proj(p.avatar);
      ctx.fillStyle = PLAYER_COLORS[i].emissive;
      ctx.beginPath(); ctx.arc(s.x, s.y, Math.max(3, pxPerM * 0.14), 0, 7); ctx.fill();
      ctx.fillStyle = '#0b0e13'; ctx.font = `bold ${Math.max(9, pxPerM * 0.17)}px system-ui`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(i + 1), s.x, s.y);
    });
  }

  let stroke: Vec2[] = [];
  let drawing = false;
  let lastClass: StrokeClassification | null = null;

  function render() {
    computeView();
    { // main: own half at drawing scale
      const { ctx, w, h } = fitCanvas(main);
      ctx.fillStyle = '#11161f'; ctx.fillRect(0, 0, w, h);
      const tl = toScreen({ x: -ARENA.halfWidth, z: -ARENA.halfDepth });
      const br = toScreen({ x: ARENA.halfWidth, z: ARENA.halfDepth });
      ctx.fillStyle = '#1a2230'; ctx.fillRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y);
      // own-half tint + center line + grid
      const ownTl = toScreen({ x: pid() === 0 ? -ARENA.halfWidth : 0, z: -ARENA.halfDepth });
      const ownBr = toScreen({ x: pid() === 0 ? 0 : ARENA.halfWidth, z: ARENA.halfDepth });
      ctx.fillStyle = 'rgba(120,170,255,.07)'; ctx.fillRect(ownTl.x, ownTl.y, ownBr.x - ownTl.x, ownBr.y - ownTl.y);
      ctx.strokeStyle = 'rgba(245,243,238,.14)'; ctx.lineWidth = 1;
      for (let gx = -6; gx <= 6; gx++) {
        const a = toScreen({ x: gx, z: -4 }), b = toScreen({ x: gx, z: 4 });
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
      for (let gz = -4; gz <= 4; gz++) {
        const a = toScreen({ x: -6, z: gz }), b = toScreen({ x: 6, z: gz });
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(245,243,238,.55)'; ctx.setLineDash([8, 7]); ctx.lineWidth = 2;
      const ca = toScreen({ x: 0, z: -4 }), cb = toScreen({ x: 0, z: 4 });
      ctx.beginPath(); ctx.moveTo(ca.x, ca.y); ctx.lineTo(cb.x, cb.y); ctx.stroke(); ctx.setLineDash([]);
      ctx.strokeStyle = '#3a4356'; ctx.lineWidth = 3; ctx.strokeRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y);
      drawEntities(ctx, toScreen, view.scale, true);
      if (stroke.length > 1) {
        const kind = eraser ? 'eraser' : (override !== 'auto' ? override : lastClass?.kind ?? 'warding');
        ctx.strokeStyle = KIND_COLOR[kind]; ctx.lineWidth = Math.max(3, view.scale * 0.055);
        ctx.lineJoin = ctx.lineCap = 'round'; ctx.beginPath();
        stroke.forEach((p, i) => { const s = toScreen(p); i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y); });
        ctx.stroke();
        const tipS = toScreen(stroke[stroke.length - 1]);
        ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(tipS.x, tipS.y, 5, 0, 7); ctx.fill();
      }
    }
    { // minimap: whole arena, upper left
      const { ctx, w, h } = fitCanvas(map);
      const s = Math.min(w / ARENA.width, h / ARENA.depth);
      const ox = w / 2, oy = h / 2;
      const proj = (p: Vec2) => ({ x: ox + p.x * s, y: oy + p.z * s });
      ctx.fillStyle = '#141b28'; ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(245,243,238,.4)'; ctx.setLineDash([4, 4]); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(ox, oy - 4 * s); ctx.lineTo(ox, oy + 4 * s); ctx.stroke(); ctx.setLineDash([]);
      drawEntities(ctx, proj, s, false);
      if (stroke.length > 1) {
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.6; ctx.beginPath();
        stroke.forEach((p, i) => { const q = proj(p); i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y); });
        ctx.stroke();
      }
      const [p1, p2] = net.state.players;
      mapLabel.innerHTML = p1 && p2
        ? `<span style="color:#9fd0ff">P1 ${p1.integrity.toFixed(0)}%</span> · room ${room}` +
          ` · <span style="color:#ffb85c">P2 ${p2.integrity.toFixed(0)}%</span>` +
          (net.state.phase === 'finished' ? `<br>Player ${(net.state.winner ?? 0) + 1} wins!` : '')
        : `room ${room}`;
    }
    requestAnimationFrame(render);
  }

  function showDetect() {
    const b = detect.querySelector('b')!, s = detect.querySelector('#m-scores') as HTMLElement;
    if (eraser) { b.textContent = 'Eraser'; s.textContent = 'Scribble over your own wall to open a lane'; return; }
    if (!lastClass) {
      b.textContent = override === 'auto' ? 'Draw a shape' : `Forcing ${KIND_LABEL[override]}`;
      s.textContent = 'big circle = Warding · straight = Forbiddance · wave = Vigor · blob/star = Making';
      return;
    }
    const c = lastClass;
    b.textContent = c.kind
      ? `${KIND_LABEL[c.kind]}${override !== 'auto' && override !== c.kind ? ` → forced ${KIND_LABEL[override]}` : ''} · ${(c.precision * 100).toFixed(0)}%`
      : c.reason;
    s.textContent =
      `circle ${(c.scores.circularity * 100).toFixed(0)}% · straight ${(c.scores.straightness * 100).toFixed(0)}% · ` +
      `wave ${(c.scores.wave * 100).toFixed(0)}% (${c.scores.frequency.toFixed(1)}/m) · ` +
      `silhouette ${(c.scores.silhouette * 100).toFixed(0)}% — ${c.reason}`;
  }

  // ---- touch / mouse drawing ----
  let activePointer: number | null = null;
  let lastPreview = 0;
  const effectiveKind = (): LineKind =>
    eraser ? 'eraser' : override !== 'auto' ? override : (lastClass?.kind ?? 'warding');
  main.addEventListener('pointerdown', e => {
    if (activePointer !== null) return;
    e.preventDefault(); audio.ensure();
    activePointer = e.pointerId;
    try { main.setPointerCapture(e.pointerId); } catch { /* noop */ }
    drawing = true; stroke = [toWorld(e.clientX, e.clientY)];
    lastClass = null; showDetect();
  });
  main.addEventListener('pointermove', e => {
    if (!drawing || e.pointerId !== activePointer) return;
    e.preventDefault();
    const p = toWorld(e.clientX, e.clientY);
    const last = stroke[stroke.length - 1];
    if (Math.hypot(p.x - last.x, p.z - last.z) < 0.03) return;
    stroke.push(p); audio.scratch(0.6);
    if (stroke.length >= 4) { lastClass = classifyStroke(stroke); showDetect(); }
    const now = performance.now();
    if (now - lastPreview > 90) {
      lastPreview = now;
      net.send({ type: 'stroke-preview', lineKind: effectiveKind(), points: stroke });
    }
  });
  const endStroke = (e: PointerEvent) => {
    if (!drawing || e.pointerId !== activePointer) return;
    drawing = false; activePointer = null; audio.stopScratch();
    if (stroke.length >= 3) {
      lastClass = classifyStroke(stroke);
      if (eraser || override !== 'auto' || lastClass.kind) {
        net.send({ type: 'stroke', lineKind: effectiveKind(), points: stroke, width: 0.045 });
      }
      showDetect();
    }
    stroke = [];
  };
  main.addEventListener('pointerup', endStroke);
  main.addEventListener('pointercancel', endStroke);
  main.addEventListener('contextmenu', e => e.preventDefault());
  addEventListener('keydown', e => {
    if (e.code === 'Space') { e.preventDefault(); net.send({ type: 'release' }); }
    if (e.key.toLowerCase() === 'e') eraserBtn.click();
  });

  net.onWelcome = () => {
    status.textContent = net.role === 'player'
      ? `You are Player ${(net.playerId ?? 0) + 1}${net.isHost && !solo ? ' (host)' : ''} · room ${room}${solo ? ' · solo' : ''}`
      : `Room full — spectating · room ${room}`;
    const sp = spawnForPlayer(pid());
    net.send({ type: 'presence', avatar: { x: sp.x, z: sp.z }, headY: 1.6,
      hand: { x: sp.x, z: 0.4 }, lineKind: 'warding' });
  };
  net.onStatus = m => { status.textContent = m; };
  net.onEvent = e => {
    if (e.type === 'ricochet') audio.ping();
    else if (e.type === 'thud') audio.thud();
    else if (e.type === 'shatter') audio.shatter();
    else if (e.type === 'release') audio.release();
    if (e.message) status.textContent = e.message;
  };
  net.connect();
  if (solo) net.onWelcome();
  showDetect();
  requestAnimationFrame(render);
}
