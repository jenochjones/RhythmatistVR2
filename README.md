# Rithmatic Arena

Real-time multiplayer WebXR chalk-dueling game inspired by the chalk duels in
Brandon Sanderson's *The Rithmatist*. Built with the **Immersive Web SDK
(`@iwsdk/core` 1.3.0)**, TypeScript, Three.js (super-three 0.185, as IWSDK
requires), IWSDK ECS + UIKitML panel, and an authoritative Node/WebSocket
server (`ws`) running a deterministic 2D simulation at 25 Hz.

Two duelists draw on a 12 m × 8 m slate arena: **Warding** circles (your
shield — breach it and you lose), **Forbiddance** walls (block chalklings,
reflect Vigor), **Vigor** waves (draw, then release; high frequency = damage,
low frequency = knockback), and **Making** silhouettes that become chalklings
(stats inferred from the drawing; release near a glowing bind point to tether
a guard). Geometric precision — circularity, straightness, wave consistency —
multiplies integrity, wall height, and damage. Chalk never harms players
directly, only other chalk.

## Layout

```
/client   IWSDK + Vite client (VR duelist at / and /play, spectator at /spectate)
/server   Node/TypeScript authoritative arena engine + WebSocket rooms + static hosting
/shared   Shared math, geometry scoring, collision, protocol types
/tests    Headless simulation tests (node:test)
```

## Run it

```bash
cd ~/workspace/RithmaticArena
npm install
npm run cert     # self-signed HTTPS cert for LAN (Quest WebXR needs a secure context)
npm run dev      # game server :8443 (HTTPS/WSS) + Vite HTTPS client :5173
```

Then:

- **Desktop (dev/emulator):** open `https://localhost:5173/play?room=ARENA`.
  On localhost the IWSDK dev plugin injects the Quest 2 IWER emulator; mouse
  drag draws on the floor, `1–5` select a line, `Space` releases, `E` toggles
  the reach extender, `WASD` moves (clamped to your half).
- **Two Quest 2 headsets (same LAN):** find this machine's LAN IP
  (`hostname -I`), then in each headset's Meta Quest Browser open
  `https://<LAN-IP>:5173/play?room=ARENA` and accept the certificate warning
  once per headset. Same room code = same duel; the first two joiners are
  Player 1/2, later joiners spectate. Tap **Enter VR**.
  - Trigger draws with magnetic floor snap (no kneeling); grip or thumbstick
    press toggles the **Chalk Reach Extender** beam across your half.
  - Point the chalk hand at the wrist palette and pull the trigger to select
    Warding / Forbiddance / Vigor / Making / Eraser. `X` releases a drawn
    Vigor wave or chalkling, `Y` cycles the line. Room-scale walking plus
    IWSDK locomotion, clamped to your half. Left-handed: add `&hand=left`.
- **Spectator (desktop):** open `https://<LAN-IP>:5173/spectate?room=ARENA`
  for the top-down orthographic view with integrity bars, chalkling counts,
  precision averages, **Reset Match**, and **Toggle Debug Geometry** (bind
  points, reflection normals, bounding boxes).
- **Tunnel instead of LAN:** expose ports 5173 and 8443 (e.g.
  `ngrok http 5173` + `ngrok http 8443` won't share a hostname — prefer a
  tunnel that forwards both, or use the production server below with one
  tunnel). The client connects its WebSocket to port 8443 on the same host in
  dev, and to the same port as the page in production.

## Production-style single server

```bash
npm run build    # shared + server + client
npm run cert     # if you haven't
npm start        # https://0.0.0.0:8443 — serves client, /play, /spectate, /ws
```

Open `https://<LAN-IP>:8443/play?room=ARENA` on the headsets and
`https://<LAN-IP>:8443/spectate?room=ARENA` on a desktop. One port, so a
single tunnel (`ngrok http https://localhost:8443`) also works for remote
headsets.

## Verify

```bash
npm run typecheck
npm test         # geometry, bind points, reflection, eraser lane, chalklings, win/reset
npm run build
```

## Design notes & substitutions (plainly)

- **IWSDK version:** spec said IWSDK 1.0; current 1.x is **1.3.0**, which is
  what is installed and used (`World.create`, ECS transform entities, a
  `createSystem` tick, locomotion feature, spatial UI, `@iwsdk/vite-plugin-dev`
  with Quest 2 IWER emulation + dev HTTPS).
- **UIKitML:** a real UIKitML panel (`client/public/ui/palette.uikitml`) is
  loaded via IWSDK `PanelUI` on the non-dominant wrist as the labelled line
  reference. Point-and-click *selection* uses a 3D palette of labelled boxes
  under it, because UIKitML markup cannot express callbacks — selection needs
  raycast targets the game owns.
- **Havok physics:** not enabled. All gameplay collision is the deterministic
  2D server simulation (segment reflection, ellipse-arc integrity, chalkling
  steering); running Havok on Quest would cost frame budget for no gameplay
  benefit. `features.physics: false` in `client/src/play.ts`.
- **Audio:** procedural WebAudio (chalk scratch by draw speed, ricochet ping,
  shield thud, warding shatter) rather than IWSDK spatial audio assets —
  zero asset weight; pan/attenuation is not positional yet.
- **Networking:** JSON snapshots on join/reset, then 25 Hz deltas (upserts +
  removals + events) to players and read-only spectators. Coordinates are
  rounded to 3 decimals. Binary encoding was unnecessary at this entity count.
- **Performance (Quest 2):** no shadow maps, one canvas-textured floor,
  unlit/emissive chalk ribbons + translucent wall extrusions, capped pixel
  ratio, a few hundred dust points. Target 72–90 FPS; **not yet measured on
  real Quest 2 hardware** — see the build report.
- **Rules implemented server-side:** own-half drawing, own-Forbiddance blocks
  your shot until you erase a lane, corner/endpoint weak spots, flat ellipse
  sides take bonus damage, 2/4/6/9 bind points from precision + internal
  chord intersections, tethered guards vs marching chalklings, win on warding
  breach, reset.
