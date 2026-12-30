# Rithmatic Arena

Real-time multiplayer WebXR chalk-dueling game inspired by the chalk duels in
Brandon Sanderson's *The Rithmatist*. Built with the **Immersive Web SDK
(`@iwsdk/core` 1.3.0)**, TypeScript, Three.js (super-three 0.185, as IWSDK
requires), and IWSDK ECS + UIKitML panel. **Peer-to-peer**: the first player
in a room hosts the deterministic 25 Hz Arena simulation in their browser
(PeerJS cloud broker for signalling only, WebRTC data channels for game
data), so the game runs as a static site on **GitHub Pages with no server**.

Two duelists draw on a 12 m × 8 m slate arena: **Warding** circles (your
shield — breach it and you lose), **Forbiddance** walls (block chalklings,
reflect Vigor), **Vigor** waves (draw, then release; high frequency = damage,
low frequency = knockback), and **Making** silhouettes that become chalklings
(stats inferred from the drawing; release near a glowing bind point to tether
a guard). Geometric precision — circularity, straightness, wave consistency —
multiplies integrity, wall height, and damage. Chalk never harms players
directly, only other chalk.

## Play on GitHub Pages (no install)

**https://jenochjones.github.io/RhythmatistVR2/?room=ARENA**

1. **Player 1 (host)** opens the link first with a room code of your choice,
   e.g. `?room=DUEL42`. Whoever claims the room first hosts the match in
   their browser — keep that tab/headset in the game; if the host leaves,
   the match ends (no host migration).
2. **Player 2** opens the same URL with the same `room` code on their Quest
   or desktop and joins automatically. A third player opening the play URL
   is demoted to spectator.
3. **Spectators** (desktop, top-down view) open
   `https://jenochjones.github.io/RhythmatistVR2/?mode=spectate&room=ARENA`
   with the same room code. Spectators are read-only except **Reset Match**.
   If no host is in the room yet, the page waits and retries.

Tap **Enter VR** on Quest. Controllers are hidden: your right hand is a
**chalk ball**, and the left-hand menu stays hidden until you press `X`.
**Touch the chalk ball to the ground to draw** (lift it to finish the
stroke), or hold the trigger to draw with magnetic floor snap (no
kneeling); grip or thumbstick press toggles the **Chalk Reach Extender**
beam across your half. `X` shows/hides the left-hand menu — while it's
open, point the chalk hand at it and pull the trigger to select Warding /
Forbiddance / Vigor / Making / Eraser. `A` releases a drawn Vigor wave or
chalkling, `Y` cycles the line. Room-scale walking plus IWSDK locomotion,
clamped to your half. Left-handed (`&hand=left`): chalk ball on the left
hand, `A` toggles the right-hand menu, `X` releases, `B` cycles. Desktop:
mouse drag draws, `1–5` select line, `Space` releases, `E` toggles the
extender, `WASD` moves. Add `&debug=1` for console input/drawing logs.

> **Enabling Pages (repo owner, one time):** the included GitHub Actions
> workflow (`.github/workflows/pages.yml`) builds and deploys `client/dist`
> on every push to `main`, but Pages must be turned on in the repo:
> **Settings → Pages → Build and deployment → Source: GitHub Actions**.
> Until that is set (and the first workflow run finishes), the URL above
> will 404.

## Prerequisites for local development

**Node.js ≥ 20.9.0** (22 LTS recommended; see `engines` in `package.json`
and `.nvmrc`). Older Node (e.g. 18) fails loading the `sharp` native module
that the IWSDK Vite plugin uses: *"Could not load the sharp module … Requires
>=20.9.0"*.

On a Mac with conda (no Homebrew needed):

```bash
conda create -n rithmatic nodejs=22 -c conda-forge   # one time
conda activate rithmatic
node --version    # v22.x
```

(Or `conda install -c conda-forge nodejs=22` into an existing env.) After
switching Node versions, delete `node_modules` and reinstall so native
modules like `sharp` match the new runtime.

## Run locally

```bash
git clone https://github.com/jenochjones/RhythmatistVR2.git
cd RhythmatistVR2
npm install       # also builds @rithmatic/shared via the prepare script
npm run dev       # Vite HTTPS client :5173 + optional Node server :8443
```

- **Desktop (dev/emulator):** open `https://localhost:5173/?room=ARENA`.
  On localhost the IWSDK dev plugin injects the Quest 2 IWER emulator.
  Peer-to-peer works here too: open a second browser/profile with the same
  room code to join as Player 2, or `?mode=spectate&room=ARENA` to spectate.
- **Two Quest 2 headsets (same LAN, local build):** find this machine's LAN
  IP, then in each headset's Meta Quest Browser open
  `https://<LAN-IP>:5173/?room=ARENA` and accept the certificate warning
  once per headset. (Or just use the GitHub Pages URL — no cert warnings.)
- The local server also serves the path routes `/play?room=ARENA` and
  `/spectate?room=ARENA`; the query routes above are what GitHub Pages uses.

### Optional Node/WebSocket server mode

The `/server` Node authoritative server is kept for local development. To
use it instead of peer-to-peer, add `&net=ws` to the URL (the client then
connects its WebSocket to port 8443 on the same host in dev). Production-style
single server:

```bash
npm run build    # shared + server + client
npm run cert     # self-signed HTTPS cert for LAN (Quest needs a secure context)
npm start        # https://0.0.0.0:8443 — serves client, /play, /spectate, /ws
```

## Layout

```
/client   IWSDK + Vite client; src/session.ts = host-authoritative P2P session,
          src/net.ts = PeerJS transport (host/guest/spectator) + ?net=ws fallback
/server   Optional Node/TypeScript WebSocket server (same Arena simulation)
/shared   Arena simulation, math, geometry scoring, collision, protocol types
/tests    Headless tests: simulation + host/guest/spectator message flow
/.github/workflows/pages.yml   Build + deploy client/dist to GitHub Pages
```

## Verify

```bash
npm run typecheck
npm test             # geometry, bind points, reflection, eraser lane, chalklings,
                     # win/reset, P2P host/guest/spectator flow, routing
npm run build:pages  # static client/dist for GitHub Pages (relative asset paths)
npm run build        # + server
```

## Design notes & substitutions (plainly)

- **Networking (peer-to-peer):** room code → deterministic PeerJS host id
  (`rithmatic-arena-<room>-host`). First player claims it and hosts; if the
  id is taken (`unavailable-id`) that player joins as guest instead.
  Spectators connect to the host read-only (plus Reset, as before). JSON
  snapshot on join/reset, then 25 Hz deltas. Host has the usual P2P host
  advantage and the match ends if the host leaves — accepted trade-offs for
  serverless Pages hosting. Keep the host tab visible: browsers throttle
  timers in hidden tabs, which would slow the simulation.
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
  2D simulation (segment reflection, ellipse-arc integrity, chalkling
  steering); running Havok on Quest would cost frame budget for no gameplay
  benefit. `features.physics: false` in `client/src/play.ts`.
- **Audio:** procedural WebAudio (chalk scratch by draw speed, ricochet ping,
  shield thud, warding shatter) rather than IWSDK spatial audio assets —
  zero asset weight; pan/attenuation is not positional yet.
- **Performance (Quest 2):** no shadow maps, one canvas-textured floor,
  unlit/emissive chalk ribbons + translucent wall extrusions, capped pixel
  ratio, a few hundred dust points. Target 72–90 FPS; **not yet measured on
  real Quest 2 hardware**.
- **Rules implemented in the simulation:** own-half drawing, own-Forbiddance
  blocks your shot until you erase a lane, corner/endpoint weak spots, flat
  ellipse sides take bonus damage, 2/4/6/9 bind points from precision +
  internal chord intersections, tethered guards vs marching chalklings, win
  on warding breach, reset.

## Mobile 2D test version (branch: `mobile-2d`)

A touch-first 2D version for testing and verifying the drawing motions
without a headset. It lives on the **`mobile-2d` branch only** — pushing
that branch does not deploy to GitHub Pages (the Pages workflow triggers
on `main`), so run it locally:

```bash
git fetch && git checkout mobile-2d
npm install
npm run dev
# Phone on the same Wi-Fi, in its browser:
#   https://<LAN-IP>:5173/?mode=mobile&room=ARENA
# Accept the self-signed certificate warning once.
# Add &solo=1 for a solo dummy opponent warding (no second player needed).
```

The main canvas shows your half of the arena at drawing scale; drag a
finger (or mouse) to draw. A **minimap in the upper-left corner** shows
the whole 12×8 arena live — both wardings, walls, vigor waves,
chalklings, and integrity. It joins the same peer-to-peer room as the VR
client, so a phone can duel a Quest or another phone with the same room
code.

**The shape determines the line type** (no picker needed; scores are shown
live while you draw):

- Big near-circular closed loop → **Warding**
- Long straight open stroke → **Forbiddance**
- Wavy/sinusoidal open stroke → **Vigor** (then tap **Release** to fire)
- Other closed silhouette (blob, star, jagged) → **Making** (chalkling;
  tap **Release** to send it, near a bind point to tether a guard)
- Tiny strokes are rejected with a "draw a bigger shape" hint

Controls: **Release** fires/releases, **Eraser** toggles erase-drag,
**Reset** resets the match, **Solo dummy** toggles `&solo=1`. A small
Auto/○/—/∿/✦ override row can force a type; **Auto** (shape decides) is
the default. Desktop keys: Space = release, E = eraser.
