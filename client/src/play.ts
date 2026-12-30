import * as THREE from 'three';
import { ARENA, spawnForPlayer } from '@rithmatic/shared';
import type { LineKind, PlayerId, Vec2 } from '@rithmatic/shared';
import { ArenaView } from './renderer.js';
import { Net, roomFromUrl } from './net.js';
import { makeHud } from './hud.js';
import { GameAudio } from './audio.js';
import { CHALK_BALL_RADIUS, ContactDraw, EdgeTracker, StrokeArbiter, controlMapping } from './input.js';
import type { StrokeMode } from './input.js';

const LINES: {kind:LineKind;label:string}[]=[
  {kind:'warding',label:'1 Warding ○'},{kind:'forbiddance',label:'2 Forbiddance —'},
  {kind:'vigor',label:'3 Vigor ∿'},{kind:'making',label:'4 Making ✦'},{kind:'eraser',label:'5 Eraser'}];

export async function startPlay(){
  const room=roomFromUrl(); const net=new Net(room,'player'); const hud=makeHud(room); const audio=new GameAudio();
  let lineKind:LineKind='warding'; let extender=false; let drawing:Vec2[]=[];
  const arbiter=new StrokeArbiter(); const isDrawing=()=>arbiter.drawing;
  const debug=new URLSearchParams(location.search).get('debug')==='1';
  const dbg=(...a:unknown[])=>{ if(debug)console.debug('[rithmatic]',...a); };
  let lastPreview=0,lastPresence=0,lastPoint:Vec2|null=null,lastTime=performance.now();
  const dominant=(new URLSearchParams(location.search).get('hand')==='left')?'left':'right';
  const other=dominant==='right'?'left':'right';
  const controls=controlMapping(dominant);

  // Prominent Enter VR button: created and wired immediately, before IWSDK
  // finishes loading, and kept out of the palette row so it can never be
  // buried, wrapped offscreen, or covered by the help panel.
  const vrBtn=document.createElement('button');
  vrBtn.id='enter-vr'; vrBtn.type='button';
  document.body.appendChild(vrBtn);
  type VrState='loading'|'ready'|'unsupported'|'error';
  let vrState:VrState='loading';
  let vrSupported:boolean|null=null; // null = support check still pending
  let launchXR:(()=>Promise<void>|void)|null=null;
  let vrQueued=false;
  function renderVrBtn(){
    vrBtn.dataset.state=vrState;
    vrBtn.textContent=
      vrState==='ready'?'Enter VR':
      vrState==='unsupported'?'VR Not Available':
      vrState==='error'?'Enter VR (Retry)':
      vrQueued?'Enter VR — Starting…':'Enter VR — Loading…';
    vrBtn.title=vrState==='unsupported'
      ?'Immersive VR is not available in this browser/device. Open this page in the Meta Quest Browser on a headset to enter VR; desktop play still works here.'
      :'Enter immersive VR';
    vrBtn.setAttribute('aria-label',vrBtn.textContent);
  }
  async function tryLaunchXR(){
    if(!launchXR)return;
    try{ await launchXR(); }
    catch(err){
      console.warn('Enter VR failed',err);
      vrState='error'; renderVrBtn();
      hud.toast('Could not enter VR — tap Enter VR again. If this is not a headset, open the page in the Meta Quest Browser.');
    }
  }
  vrBtn.onclick=()=>{
    audio.ensure();
    if(vrState==='unsupported'||vrSupported===false){
      vrState='unsupported'; renderVrBtn();
      hud.toast('VR not available on this device/browser — open this page in the Meta Quest Browser to enter VR. Desktop play works here.');
      return;
    }
    if(launchXR&&(vrState==='ready'||vrState==='error')){ void tryLaunchXR(); return; }
    // Still loading: queue the request and launch as soon as the world is ready.
    vrQueued=true; renderVrBtn();
    hud.toast('Loading VR… it will start as soon as it is ready.');
  };
  renderVrBtn();
  // Detect immersive-vr support up front so the button can explain itself on
  // desktop instead of silently doing nothing.
  void (async()=>{
    const xr=(navigator as any).xr;
    if(!xr||typeof xr.isSessionSupported!=='function'){ vrSupported=false; }
    else{
      try{ vrSupported=await xr.isSessionSupported('immersive-vr'); }
      catch{ vrSupported=false; }
    }
    if(vrSupported===false){ vrState='unsupported'; vrQueued=false; }
    renderVrBtn();
  })();
  function vrReady(launch:()=>Promise<void>|void){
    launchXR=launch;
    if(vrSupported===false){ vrState='unsupported'; renderVrBtn(); return; }
    vrState='ready'; renderVrBtn();
    if(vrQueued){ vrQueued=false; renderVrBtn(); void tryLaunchXR(); }
  }

  // DOM palette + help (desktop / pre-VR).
  const palette=document.createElement('div');palette.className='hud';palette.id='palette';
  const buttons=new Map<LineKind,HTMLButtonElement>();
  for(const l of LINES){const b=document.createElement('button');b.textContent=l.label;b.onclick=()=>setLine(l.kind);palette.appendChild(b);buttons.set(l.kind,b);}
  const releaseBtn=document.createElement('button');releaseBtn.textContent=`Release (Space / ${controls.releaseButtonName})`;releaseBtn.onclick=()=>{audio.ensure();net.send({type:'release'});};palette.appendChild(releaseBtn);
  const extBtn=document.createElement('button');extBtn.textContent='Reach Extender (E / Grip)';extBtn.onclick=()=>setExtender(!extender);palette.appendChild(extBtn);
  document.body.appendChild(palette);
  const help=document.createElement('div');help.className='hud';help.id='help';
  help.innerHTML=`<button id="help-close" type="button" aria-label="Hide instructions" title="Hide instructions">×</button><strong>How to duel</strong><br>Draw your Warding circle first. Then Forbiddance walls, a Vigor wave (Release to fire — bank it off walls), and a Making silhouette (Release for a chalkling; release near a glowing bind point to tether a guard).<br><span class="small">Desktop: drag on floor to draw, 1–5 select line, Space release, E extender, WASD move. Quest: touch the chalk ball to the ground to draw (lift to finish), or hold trigger to draw with magnetic floor snap; grip toggles reach extender; ${controls.menuButtonName} shows/hides the ${controls.menuHand}-hand menu (point at it + trigger to select a line), ${controls.releaseButtonName} releases, ${controls.cycleButtonName} cycles line. Spectate: <code>?mode=spectate&amp;room=${room}</code></span>`;
  document.body.appendChild(help);
  // Instructions are dismissible so they can never cover the controls.
  document.getElementById('help-close')!.addEventListener('click',()=>{help.style.display='none';});
  function setLine(k:LineKind){lineKind=k;buttons.forEach((b,key)=>b.classList.toggle('active',key===k));updatePalette3D();}
  function setExtender(v:boolean){extender=v;extBtn.classList.toggle('active',v);hud.toast(v?'Chalk reach extender ON':'Chalk reach extender OFF');}
  // NOTE: initial setLine('warding') happens after paletteBoxes exists below —
  // setLine → updatePalette3D reads paletteBoxes, so calling it here is a TDZ crash.
  document.getElementById('reset')!.addEventListener('click',()=>net.send({type:'reset'}));
  net.onEvent=e=>{ audio.ensure();
    if(e.type==='ricochet')audio.ping(); else if(e.type==='thud')audio.thud();
    else if(e.type==='shatter')audio.shatter(); else if(e.type==='release')audio.release();
    if(e.message)hud.toast(e.message); };
  // Player rig + spawn. Player ID is only known after the net welcome
  // (host claims P1, guest gets P2), so (re)position/orient the rig then —
  // and again once the rig exists if welcome arrived first.
  let playerObj:THREE.Object3D|null=null,raySpace:THREE.Object3D|null=null,gripSpace:THREE.Object3D|null=null,otherGrip:THREE.Object3D|null=null,headObj:THREE.Object3D|null=null;
  let locomotionSystem:{setPlayerPosition:(p:THREE.Vector3)=>void}|null=null;
  let spawnAppliedFor:PlayerId|null=null;
  function applySpawn(force=false){
    if(net.playerId===null||!playerObj)return;
    if(spawnAppliedFor===net.playerId&&!force)return;
    const s=spawnForPlayer(net.playerId);
    playerObj.position.set(s.x,ARENA.floorY,s.z);
    playerObj.rotation.set(0,s.yaw,0);
    // Keep IWSDK's locomotor in sync, or its next update overwrites the rig.
    locomotionSystem?.setPlayerPosition(new THREE.Vector3(s.x,ARENA.floorY,s.z));
    spawnAppliedFor=net.playerId;
  }
  net.onWelcome=()=>{applySpawn(true);hud.toast(net.role==='player'?`You are Player ${(net.playerId??0)+1}${net.isHost?' (host)':''} — room ${room}`:'Room full — spectating');};
  net.onStatus=m=>hud.toast(m);
  net.connect();

  const view=new ArenaView();
  // Chalk ball around the dominant hand + reach beam + wrist palette.
  // The ball is positioned in world space each tick from the grip pose, so
  // its center is exactly the hand position used for ground-contact drawing.
  const chalk=new THREE.Group();
  const ballMat=new THREE.MeshStandardMaterial({color:0xf5f3ee,roughness:0.85,metalness:0,
    emissive:0x9fd0ff,emissiveIntensity:0.25,transparent:true,opacity:0.94});
  const ball=new THREE.Mesh(new THREE.SphereGeometry(CHALK_BALL_RADIUS,24,18),ballMat);
  const ballCore=new THREE.Mesh(new THREE.SphereGeometry(CHALK_BALL_RADIUS*0.55,18,12),
    new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:0.85}));
  const ballShell=new THREE.Mesh(new THREE.SphereGeometry(CHALK_BALL_RADIUS*1.18,24,18),
    new THREE.MeshBasicMaterial({color:0x9fd0ff,transparent:true,opacity:0.14,side:THREE.BackSide,depthWrite:false}));
  chalk.add(ball,ballCore,ballShell);
  chalk.visible=false; // shown once we have a hand pose (in VR)
  // Local stroke preview: drawn immediately from local points, no host
  // round-trip, so the drawer always sees their line as they draw it.
  const localPreview=new THREE.Mesh(new THREE.BufferGeometry(),
    new THREE.MeshBasicMaterial({color:0x9fd0ff,transparent:true,opacity:0.75,side:THREE.DoubleSide,depthWrite:false}));
  localPreview.visible=false; localPreview.frustumCulled=false;
  function updateLocalPreview(){
    if(drawing.length<2){localPreview.visible=false;return;}
    const w=0.028,y=ARENA.chalkY+0.015,pos:number[]=[],idx:number[]=[];
    drawing.forEach((pt,i)=>{
      const a=drawing[Math.max(0,i-1)],b=drawing[Math.min(drawing.length-1,i+1)];
      let dx=b.x-a.x,dz=b.z-a.z;const l=Math.hypot(dx,dz)||1;dx/=l;dz/=l;
      pos.push(pt.x-dz*w,y,pt.z+dx*w,pt.x+dz*w,y,pt.z-dx*w);
      if(i>0){const k=(i-1)*2;idx.push(k,k+1,k+2,k+1,k+3,k+2);}
    });
    localPreview.geometry.dispose();
    localPreview.geometry=new THREE.BufferGeometry();
    localPreview.geometry.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
    localPreview.geometry.setIndex(idx);
    localPreview.visible=true;
  }
  const beamGeo=new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(),new THREE.Vector3(0,-1,0)]);
  const beam=new THREE.Line(beamGeo,new THREE.LineBasicMaterial({color:0x9fd0ff,transparent:true,opacity:0.7})); beam.visible=false;
  const tip=new THREE.Mesh(new THREE.SphereGeometry(0.035,12,8),new THREE.MeshBasicMaterial({color:0x9fd0ff})); tip.visible=false;
  const palette3D=new THREE.Group(); const paletteBoxes:THREE.Mesh[]=[];
  LINES.forEach((l,i)=>{const c=document.createElement('canvas');c.width=256;c.height=64;const g=c.getContext('2d')!;
    g.fillStyle='#1c2534';g.fillRect(0,0,256,64);g.font='bold 30px system-ui';g.fillStyle='#f5f3ee';g.textAlign='center';g.fillText(l.label,128,42);
    const m=new THREE.Mesh(new THREE.BoxGeometry(0.24,0.06,0.012),new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(c)}));
    m.position.y=-i*0.07;m.userData.lineKind=l.kind;palette3D.add(m);paletteBoxes.push(m);});
  function updatePalette3D(){paletteBoxes.forEach(b=>b.scale.setScalar(b.userData.lineKind===lineKind?1.18:1));}
  // Left-hand (non-dominant) menu: hidden until toggled with X (A if left-handed).
  let menuOpen=false; let menuPanel:THREE.Group|null=null;
  function setMenu(open:boolean){menuOpen=open;palette3D.visible=open;if(menuPanel)menuPanel.visible=open;
    dbg('menu',open?'open':'closed'); if(open)hud.toast(`Menu: point + trigger to select · ${controls.menuButtonName} hides`);}
  palette3D.visible=false;
  setLine('warding'); // paletteBoxes initialized above; also marks the DOM button active

  let scene:THREE.Scene,camera:THREE.Camera,renderer:THREE.WebGLRenderer;
  let session:XRSession|undefined; let usingIWSDK=false;
  let iwsdkWorld:any=null;

  try{
    const core=await import('@iwsdk/core');
    const world=await core.World.create(document.getElementById('app')!,{
      xr:{sessionMode:core.SessionMode.ImmersiveVR,offer:'none'},
      features:{locomotion:{initialPlayerPosition:[spawnForPlayer(0).x,ARENA.floorY,0],enableJumping:false},spatialUI:true,grabbing:false,physics:false},
      // Camera pose is LOCAL to the player rig (IWSDK parents camera to it),
      // so no spawn-x offset here or it double-counts.
      render:{fov:72,near:0.05,far:80,camera:{position:[0,2.6,4.6],lookAt:[0,0,0]}},
    } as any);
    usingIWSDK=true; iwsdkWorld=world; scene=world.scene;camera=world.camera;renderer=world.renderer;playerObj=world.player;
    // Hide Quest controller/hand models: the chalk ball (dominant) and the
    // toggleable menu (non-dominant) are the only hand visuals. Ray/grip
    // spaces keep tracking for input.
    try{
      const va=(world as any).input?.xr?.visualAdapters;
      for(const kind of ['controller','hand'])for(const hand of ['left','right'])
        va?.[kind]?.[hand]?.toggleVisual?.(false);
      dbg('controller visuals hidden',!!va);
    }catch(err){ console.warn('Could not hide controller visuals',err); }
    raySpace=(world.player.raySpaces as any)[dominant];gripSpace=(world.player.gripSpaces as any)[dominant];
    otherGrip=(world.player.gripSpaces as any)[other];headObj=world.player.head;
    scene.background=new THREE.Color(0x0b0e13);
    // ECS entities wrapping the arena, chalk and wrist palette.
    const arenaEntity=world.createTransformEntity(view.group);
    // CRITICAL: register the ground as walkable locomotion geometry.
    // IWSDK locomotion is gravity-driven; without a LocomotionEnvironment
    // floor the rig falls straight through the visual-only arena mesh.
    try{
      const groundEntity=world.createTransformEntity(view.ground,{parent:arenaEntity});
      groundEntity.addComponent(core.LocomotionEnvironment,{type:'static'});
    }catch(err){ console.warn('LocomotionEnvironment registration failed; Y-clamp still guards the floor',err); }
    try{ locomotionSystem=world.getSystem(core.LocomotionSystem) as any; }catch{ locomotionSystem=null; }
    applySpawn(true); // rig exists now; honor P1/P2 spawn if welcome already arrived
    otherGrip?.add(palette3D); palette3D.position.set(0,0.05,-0.08);palette3D.rotation.x=-0.7;
    scene.add(chalk,beam,tip,localPreview); // chalk positioned per-tick from grip pose
    // UIKitML wrist/HUD panel (IWSDK PanelUI). The 3D palette above remains the
    // point-and-click selector; this panel is the crisp labelled reference.
    try{ const panelGroup=new THREE.Group(); panelGroup.position.set(0,0.34,-0.10);panelGroup.rotation.x=-0.7;panelGroup.scale.setScalar(0.55);
      panelGroup.visible=false; menuPanel=panelGroup; // menu starts hidden; X toggles
      otherGrip?.add(panelGroup);
      const panelEntity=world.createTransformEntity(panelGroup);
      panelEntity.addComponent(core.PanelUI,{config:`${import.meta.env.BASE_URL}ui/palette.uikitml`});
    }catch(err){ console.warn('UIKitML panel unavailable, 3D palette still active',err); }
    vrReady(async()=>{audio.ensure();await world.launchXR();});
    const Tick=class extends core.createSystem({},{}){ update(_dt:number,time:number){ tick(time); } };
    world.registerSystem(Tick as any);
    Object.defineProperty(window,'__rithmaticWorld',{value:world});
    // session is read fresh every tick (see tick()); no stale interval copy.
  }catch(err){
    console.warn('IWSDK unavailable, plain Three.js + WebXR fallback',err);
    renderer=new THREE.WebGLRenderer({antialias:true});renderer.xr.enabled=true;
    renderer.setPixelRatio(Math.min(devicePixelRatio,1.6));renderer.setSize(innerWidth,innerHeight);
    document.getElementById('app')!.appendChild(renderer.domElement);
    scene=new THREE.Scene();scene.background=new THREE.Color(0x0b0e13);
    const cam=new THREE.PerspectiveCamera(65,innerWidth/innerHeight,0.05,80);cam.position.set(spawnForPlayer(0).x,3.1,5.2);cam.lookAt(0,0,0);camera=cam;
    scene.add(view.group,chalk,beam,tip,localPreview); playerObj=new THREE.Group();
    playerObj.position.set(spawnForPlayer(0).x,ARENA.floorY,0);playerObj.rotation.y=spawnForPlayer(0).yaw;scene.add(playerObj);
    applySpawn(true);
    vrReady(async()=>{audio.ensure();const xr=(navigator as any).xr;
      if(!xr)throw new Error('navigator.xr unavailable');
      renderer.xr.setSession(await xr.requestSession('immersive-vr',{optionalFeatures:['local-floor','bounded-floor']}));});
    renderer.setAnimationLoop(()=>{tick(performance.now()/1000);renderer.render(scene,camera);});
  }
  if(usingIWSDK)renderer.setPixelRatio(Math.min(devicePixelRatio,1.6)); // Quest 2 perf cap

  const raycaster=new THREE.Raycaster(); const floorPlane=new THREE.Plane(new THREE.Vector3(0,1,0),-ARENA.chalkY);
  const tmpV=new THREE.Vector3(),tmpD=new THREE.Vector3(),tmpQ=new THREE.Quaternion();
  function floorPointFromRay(origin:THREE.Vector3,dir:THREE.Vector3):Vec2|null{
    raycaster.set(origin,dir);const hit=new THREE.Vector3();
    if(!raycaster.ray.intersectPlane(floorPlane,hit))return null;
    // Magnetic snap: clamp into the arena / own half so standing players can draw comfortably.
    const pid=net.playerId??0;
    return {x:THREE.MathUtils.clamp(hit.x,pid===0?-ARENA.halfWidth:0.05,pid===0?-0.05:ARENA.halfWidth),
            z:THREE.MathUtils.clamp(hit.z,-ARENA.halfDepth,ARENA.halfDepth)};
  }
  function controllerFloorPoint():Vec2|null{
    if(!raySpace)return null; raySpace.getWorldPosition(tmpV);raySpace.getWorldQuaternion(tmpQ);
    tmpD.set(0,0,-1).applyQuaternion(tmpQ);
    if(!extender){ // comfortable crouch/reach: project tip, snap to floor within ~2.2 m
      const p=floorPointFromRay(tmpV,tmpD); if(!p)return null;
      const d=Math.hypot(p.x-tmpV.x,p.z-tmpV.z); if(d>2.4){const s=2.4/d;p.x=tmpV.x+(p.x-tmpV.x)*s;p.z=tmpV.z+(p.z-tmpV.z)*s;}
      return p;
    }
    return floorPointFromRay(tmpV,tmpD); // extender: beam across own half
  }
  type Mode=Exclude<StrokeMode,'none'>;
  function beginStroke(p:Vec2,mode:Mode):boolean{
    if(!arbiter.begin(mode))return false; // one stroke at a time, first owner wins
    drawing=[p];lastPoint=p;audio.ensure();updateLocalPreview();
    dbg('stroke begin',mode,lineKind,p); return true;
  }
  function extendStroke(p:Vec2,mode:Mode){ if(!arbiter.canExtend(mode)||!lastPoint)return;
    const d=Math.hypot(p.x-lastPoint.x,p.z-lastPoint.z);
    if(d<0.03)return; drawing.push(p); audio.scratch(d*18); lastPoint=p; updateLocalPreview();
    const now=performance.now(); if(now-lastPreview>90){lastPreview=now;net.send({type:'stroke-preview',lineKind,points:drawing});} }
  function endStroke(mode:Mode,force=false){
    if(!arbiter.end(mode,force))return; audio.stopScratch();
    dbg('stroke end',mode,'points',drawing.length);
    if(drawing.length>2)net.send({type:'stroke',lineKind,points:drawing,width:0.045});
    else if(drawing.length)net.send({type:'stroke-preview',lineKind,points:[]}); // clear host preview
    drawing=[]; updateLocalPreview();
  }
  /** Ball center world position, or null without a hand pose. */
  function chalkBallPos():THREE.Vector3|null{
    if(!gripSpace)return null;
    return gripSpace.getWorldPosition(new THREE.Vector3());
  }
  /** Floor projection of the chalk ball, clamped to own half. */
  function contactPoint():Vec2|null{
    const b=chalkBallPos(); if(!b)return null;
    const pid=net.playerId??0;
    return {x:THREE.MathUtils.clamp(b.x,pid===0?-ARENA.halfWidth:0.05,pid===0?-0.05:ARENA.halfWidth),
            z:THREE.MathUtils.clamp(b.z,-ARENA.halfDepth,ARENA.halfDepth)};
  }

  // Desktop mouse drawing + WASD (constrained to own half).
  const keys=new Set<string>(); let mouseDown=false;
  renderer.domElement.addEventListener('pointerdown',e=>{audio.ensure();const p=mouseFloor(e);if(p&&beginStroke(p,'mouse'))mouseDown=true;});
  addEventListener('pointermove',e=>{if(mouseDown){const p=mouseFloor(e);if(p)extendStroke(p,'mouse');}});
  addEventListener('pointerup',()=>{if(mouseDown){mouseDown=false;endStroke('mouse');}});
  function mouseFloor(e:PointerEvent):Vec2|null{const ndc=new THREE.Vector2((e.clientX/innerWidth)*2-1,-(e.clientY/innerHeight)*2+1);
    raycaster.setFromCamera(ndc,camera);const hit=new THREE.Vector3();
    if(!raycaster.ray.intersectPlane(floorPlane,hit))return null;
    const pid=net.playerId??0;return{x:THREE.MathUtils.clamp(hit.x,pid===0?-6:0.05,pid===0?-0.05:6),z:THREE.MathUtils.clamp(hit.z,-4,4)};}
  addEventListener('keydown',e=>{keys.add(e.key.toLowerCase());
    const idx=['1','2','3','4','5'].indexOf(e.key); if(idx>=0)setLine(LINES[idx].kind);
    if(e.code==='Space'){e.preventDefault();net.send({type:'release'});}
    if(e.key.toLowerCase()==='e')setExtender(!extender);});
  addEventListener('keyup',e=>keys.delete(e.key.toLowerCase()));

  // XR controller polling (Quest). Default right-handed: touch chalk ball
  // to ground to draw (or hold trigger), grip/thumbstick extender, X toggles
  // left-hand menu, A releases, Y cycles line. Left-handed mirrors face
  // buttons (A menu, X release, B cycle) via controlMapping().
  const edges=new EdgeTracker(); const contact=new ContactDraw();
  let triggerHeld=false;
  function pollXR(){
    // Chalk ball follows the dominant grip; glow while drawing/touching.
    const ballPos=chalkBallPos();
    if(ballPos&&session){chalk.visible=true;chalk.position.copy(ballPos);}
    else chalk.visible=false;
    const touching=!!ballPos&&ballPos.y<=0.12;
    ballMat.emissiveIntensity=isDrawing()?0.95:touching?0.6:0.25;
    const pulse=isDrawing()?1+Math.sin(performance.now()/90)*0.06:1;
    chalk.scale.setScalar(pulse);

    if(!session){ // session ended mid-stroke: submit what we have, reset state
      if(isDrawing())endStroke(arbiter.mode as Mode,true);
      contact.reset(); edges.reset(); triggerHeld=false;
      beam.visible=tip.visible=false; return;
    }

    // Ground-contact drawing: ball touching floor draws at its projection,
    // lifting ends the stroke. Independent of trigger; arbiter prevents
    // fighting with trigger/mouse strokes.
    if(ballPos){
      const t=contact.update(ballPos.y);
      if(t==='start'){const p=contactPoint(); if(p)beginStroke(p,'contact');}
      else if(t==='end')endStroke('contact');
      else if(contact.active){const p=contactPoint(); if(p)extendStroke(p,'contact');}
    }

    for(const src of session.inputSources){
      const gp=src.gamepad; if(!gp||(src.handedness!=='left'&&src.handedness!=='right'))continue;
      const pressed=gp.buttons.map(b=>b.pressed);
      const edge=edges.update(src.handedness,pressed); // per-controller state!
      if(src.handedness===controls.chalkHand){
        triggerHeld=!!pressed[0];
        if(edge(0)){ // trigger: menu select (only while menu open) else draw
          dbg('trigger down');
          let selected=false;
          if(menuOpen&&raySpace){raySpace.getWorldPosition(tmpV);raySpace.getWorldQuaternion(tmpQ);tmpD.set(0,0,-1).applyQuaternion(tmpQ);
            raycaster.set(tmpV,tmpD);raycaster.far=1.2;const hits=raycaster.intersectObjects(paletteBoxes);
            if(hits.length){setLine(hits[0].object.userData.lineKind);selected=true;hud.toast(`Line: ${lineKind}`);dbg('menu select',lineKind);}}
          if(!selected){const p=controllerFloorPoint();if(p)beginStroke(p,'trigger');}
        }
        if(triggerHeld&&arbiter.mode==='trigger'){const p=controllerFloorPoint();if(p)extendStroke(p,'trigger');}
        if(!triggerHeld&&arbiter.mode==='trigger')endStroke('trigger');
        if(edge(1))setExtender(!extender); // grip
        if(edge(3))setExtender(!extender); // thumbstick press
        if(edge(controls.releaseButton)){dbg('release');net.send({type:'release'});} // A (X if left-handed)
      }else{ // menu hand
        if(edge(controls.menuButton))setMenu(!menuOpen); // X (A if left-handed)
        if(edge(controls.cycleButton)){const i=LINES.findIndex(l=>l.kind===lineKind);setLine(LINES[(i+1)%LINES.length].kind);hud.toast(`Line: ${lineKind}`);} // Y/B
        if(edge(1))setExtender(!extender);
      }
    }
    // Beam/tip visual for the extender (or snap point while trigger-drawing).
    const p=controllerFloorPoint();
    if(p&&(extender||arbiter.mode==='trigger')&&raySpace){raySpace.getWorldPosition(tmpV);
      beam.visible=tip.visible=true;
      beam.geometry.setFromPoints([tmpV.clone(),new THREE.Vector3(p.x,ARENA.chalkY,p.z)]);
      tip.position.set(p.x,0.05,p.z);
    }else beam.visible=tip.visible=false;
  }

  function tick(time:number){
    const now=performance.now(); if(now-lastTime<8)return; const dt=Math.min(0.05,(now-lastTime)/1000); lastTime=now;
    // Read the live session every tick: IWSDK world.session, or the plain
    // WebXR fallback's session (previously never assigned, so fallback VR
    // had no controller input at all). No stale interval copy.
    session=usingIWSDK?iwsdkWorld?.session:(renderer?.xr?.getSession?.()??undefined);
    pollXR();
    // Desktop locomotion + clamp any locomotion (IWSDK smooth/teleport included) to own half.
    if(playerObj){const pid=net.playerId??0;const sp=2.2*dt;
      if(keys.has('w'))playerObj.position.z-=sp; if(keys.has('s'))playerObj.position.z+=sp;
      if(keys.has('a'))playerObj.position.x-=sp; if(keys.has('d'))playerObj.position.x+=sp;
      playerObj.position.x=THREE.MathUtils.clamp(playerObj.position.x,pid===0?-5.8:0.25,pid===0?-0.25:5.8);
      playerObj.position.z=THREE.MathUtils.clamp(playerObj.position.z,-3.8,3.8);
      // Floor guard: rig origin stays exactly on the arena floor (y=0);
      // head height comes from the local-floor reference space, untouched.
      // If locomotion gravity ever pulls the rig off the floor (missing/
      // late ground registration), reset the locomotor to the clamped pose
      // instead of falling past the arena.
      const rigY=playerObj.position.y;
      playerObj.position.y=ARENA.floorY;
      if(session&&locomotionSystem&&(rigY<ARENA.floorY-0.05||rigY>ARENA.floorY+0.5))
        locomotionSystem.setPlayerPosition(new THREE.Vector3(playerObj.position.x,ARENA.floorY,playerObj.position.z));
      if(!usingIWSDK&&camera){camera.position.x=playerObj.position.x;camera.position.z=playerObj.position.z+5.2;camera.lookAt(playerObj.position.x*0.4,0,0);}
    }
    if(now-lastPresence>110&&net.role==='player'){lastPresence=now;
      const head=headObj?headObj.getWorldPosition(new THREE.Vector3()):(playerObj?playerObj.position.clone():new THREE.Vector3());
      const hand=raySpace?raySpace.getWorldPosition(new THREE.Vector3()):head;
      net.send({type:'presence',avatar:{x:playerObj?.position.x??head.x,z:playerObj?.position.z??head.z},headY:head.y||1.6,hand:{x:hand.x,z:hand.z},lineKind});}
    view.update(net.state,time,false,net.playerId??-1);
    hud.update(net.state);
  }
  if(usingIWSDK)setInterval(()=>tick(performance.now()/1000),50); // desktop HUD/view refresh; ECS Tick drives in-XR
}
