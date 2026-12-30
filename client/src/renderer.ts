import * as THREE from 'three';
import { ARENA, PLAYER_COLORS } from '@rithmatic/shared';
import type { Entity, Vec2 } from '@rithmatic/shared';
import type { ClientState } from './net.js';

const v3=(p:Vec2,y:number=ARENA.chalkY)=>new THREE.Vector3(p.x,y,p.z);
function floorTexture():THREE.Texture{
  const c=document.createElement('canvas'); c.width=1024;c.height=682; const g=c.getContext('2d')!;
  g.fillStyle='#232a35';g.fillRect(0,0,c.width,c.height);
  for(let i=0;i<9000;i++){g.fillStyle=`rgba(255,255,255,${Math.random()*0.045})`;g.fillRect(Math.random()*c.width,Math.random()*c.height,2,2);}
  g.strokeStyle='rgba(0,0,0,.45)';g.lineWidth=3;
  for(let x=0;x<=12;x++){g.beginPath();g.moveTo(x*c.width/12,0);g.lineTo(x*c.width/12,c.height);g.stroke();}
  for(let z=0;z<=8;z++){g.beginPath();g.moveTo(0,z*c.height/8);g.lineTo(c.width,z*c.height/8);g.stroke();}
  g.fillStyle='rgba(159,208,255,.07)';g.fillRect(0,0,c.width/2,c.height);
  g.fillStyle='rgba(255,184,92,.07)';g.fillRect(c.width/2,0,c.width/2,c.height);
  g.strokeStyle='rgba(245,243,238,.75)';g.lineWidth=5;g.setLineDash([18,14]);
  g.beginPath();g.moveTo(c.width/2,0);g.lineTo(c.width/2,c.height);g.stroke();g.setLineDash([]);
  g.strokeStyle='rgba(245,243,238,.9)';g.lineWidth=8;g.strokeRect(4,4,c.width-8,c.height-8);
  const t=new THREE.CanvasTexture(c); t.colorSpace=THREE.SRGBColorSpace; t.anisotropy=4; return t;
}
function ribbon(points:Vec2[],width:number,y:number):THREE.BufferGeometry{
  const pos:number[]=[];const idx:number[]=[];
  points.forEach((p,i)=>{const q=points[Math.min(points.length-1,i+1)],o=points[Math.max(0,i-1)];
    let dx=q.x-o.x,dz=q.z-o.z;const l=Math.hypot(dx,dz)||1;dx/=l;dz/=l;const nx=-dz*width/2,nz=dx*width/2;
    pos.push(p.x+nx,y,p.z+nz,p.x-nx,y,p.z-nz); if(i>0){const a=(i-1)*2;idx.push(a,a+1,a+2,a+1,a+3,a+2);}});
  const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));geo.setIndex(idx);geo.computeVertexNormals();return geo;
}
function wallQuads(points:Vec2[],heights:number[]):THREE.BufferGeometry{
  const pos:number[]=[];const idx:number[]=[];let vi=0;
  for(let i=1;i<points.length;i++){const a=points[i-1],b=points[i];const h=heights[Math.min(heights.length-1,i-1)]??0.3;
    pos.push(a.x,ARENA.chalkY,a.z,b.x,ARENA.chalkY,b.z,b.x,ARENA.chalkY+h,b.z,a.x,ARENA.chalkY+h,a.z);
    idx.push(vi,vi+1,vi+2,vi,vi+2,vi+3);vi+=4;}
  const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));geo.setIndex(idx);geo.computeVertexNormals();return geo;
}
function textSprite(text:string,color:string):THREE.Sprite{
  const c=document.createElement('canvas');c.width=256;c.height=64;const g=c.getContext('2d')!;
  g.font='bold 34px system-ui';g.textAlign='center';g.fillStyle=color;g.fillText(text,128,42);
  const s=new THREE.Sprite(new THREE.SpriteMaterial({map:new THREE.CanvasTexture(c),transparent:true,depthTest:false}));
  s.scale.set(1.1,0.28,1);return s;
}

export class ArenaView {
  group=new THREE.Group();
  /** Walkable ground only (arena floor + outer apron), registered with
   *  IWSDK LocomotionEnvironment so locomotion gravity has a floor at y=0. */
  ground=new THREE.Group();
  private meshes=new Map<string,{obj:THREE.Group;version:number;kind:string}>();
  private avatars:THREE.Group[]=[]; private debugGroup=new THREE.Group(); private dust:THREE.Points;
  private chalkMats:THREE.MeshBasicMaterial[]; private wallMats:THREE.MeshBasicMaterial[]; private glowMats:THREE.MeshBasicMaterial[];
  constructor(){
    this.chalkMats=PLAYER_COLORS.map(c=>new THREE.MeshBasicMaterial({color:c.chalk,side:THREE.DoubleSide}));
    this.wallMats=PLAYER_COLORS.map(c=>new THREE.MeshBasicMaterial({color:c.emissive,transparent:true,opacity:0.20,side:THREE.DoubleSide,depthWrite:false}));
    this.glowMats=PLAYER_COLORS.map(c=>new THREE.MeshBasicMaterial({color:c.emissive}));
    // Arena floor: 12m x 8m, centered on origin, top surface exactly y=0 —
    // the same plane the player rig stands on and chalk (y=0.02) sits above.
    const floor=new THREE.Mesh(new THREE.PlaneGeometry(ARENA.width,ARENA.depth),new THREE.MeshStandardMaterial({map:floorTexture(),roughness:0.95,metalness:0}));
    floor.name='arena-floor';floor.rotation.x=-Math.PI/2;floor.position.y=ARENA.floorY;this.ground.add(floor);
    const outer=new THREE.Mesh(new THREE.PlaneGeometry(40,30),new THREE.MeshStandardMaterial({color:0x11161f,roughness:1}));
    outer.name='outer-ground';outer.rotation.x=-Math.PI/2;outer.position.y=-0.01;this.ground.add(outer);
    this.group.add(this.ground);
    // Warm overhead spots, no shadow maps (Quest 2 budget).
    this.group.add(new THREE.HemisphereLight(0xbfd4ff,0x1a1410,0.75));
    for(const x of [-3.4,3.4]){const s=new THREE.SpotLight(0xffd9a0,55,18,0.75,0.55,1.6);s.position.set(x,6,0);s.target.position.set(x,0,0);this.group.add(s,s.target);}
    // Low perimeter stones (one merged-look row of boxes, cheap).
    const stone=new THREE.MeshStandardMaterial({color:0x2b3442,roughness:0.9});
    for(let i=0;i<24;i++){const x=-6+ i*(12/23);for(const z of [-4.25,4.25]){const b=new THREE.Mesh(new THREE.BoxGeometry(0.48,0.22,0.3),stone);b.position.set(x,0.11,z);this.group.add(b);}}
    // Floating chalk dust.
    const n=420;const dp=new Float32Array(n*3);for(let i=0;i<n;i++){dp[i*3]=(Math.random()-0.5)*12;dp[i*3+1]=0.15+Math.random()*2.6;dp[i*3+2]=(Math.random()-0.5)*8;}
    const dg=new THREE.BufferGeometry();dg.setAttribute('position',new THREE.BufferAttribute(dp,3));
    this.dust=new THREE.Points(dg,new THREE.PointsMaterial({color:0xf5f3ee,size:0.016,transparent:true,opacity:0.5}));
    this.group.add(this.dust,this.debugGroup);
    for(let i=0;i<2;i++)this.avatars.push(this.makeAvatar(i));
  }
  private makeAvatar(i:number){const g=new THREE.Group();const col=PLAYER_COLORS[i];
    const body=new THREE.Mesh(new THREE.CapsuleGeometry(0.21,0.75,4,10),new THREE.MeshStandardMaterial({color:i?0x6b4a26:0x2c4a6b,roughness:0.8}));
    body.position.y=0.85;const head=new THREE.Mesh(new THREE.SphereGeometry(0.16,16,12),new THREE.MeshStandardMaterial({color:0xd9b48f,roughness:0.7}));
    head.position.y=1.58;head.name='head';
    const hand=new THREE.Mesh(new THREE.CylinderGeometry(0.022,0.022,0.22,8),new THREE.MeshBasicMaterial({color:col.chalk}));
    hand.name='hand';hand.rotation.z=1.1;
    const label=textSprite(col.name,col.emissive);label.position.y=1.95;
    g.add(body,head,hand,label);this.group.add(g);return g;}
  private buildEntity(e:Entity):THREE.Group{
    const g=new THREE.Group();const owner=e.owner;
    if(e.points.length>1){
      const isPreview=e.kind==='preview';
      const mat=isPreview?new THREE.MeshBasicMaterial({color:PLAYER_COLORS[owner].emissive,transparent:true,opacity:0.55,side:THREE.DoubleSide}):this.chalkMats[owner];
      g.add(new THREE.Mesh(ribbon(e.points,Math.max(0.03,e.width),ARENA.chalkY),mat));
      if(e.kind==='warding'||e.kind==='forbiddance'){
        const heights=e.kind==='warding'&&e.segments?e.segments.map(s=>e.height*Math.max(0.04,s.hp/s.maxHp)):e.points.map(()=>e.height);
        g.add(new THREE.Mesh(wallQuads(e.points,heights),this.wallMats[owner]));
      }
      if(e.kind==='vigor'||e.kind==='pending-vigor'){
        const glow=new THREE.Mesh(ribbon(e.points,Math.max(0.07,e.width*2.2),ARENA.chalkY+0.012),
          new THREE.MeshBasicMaterial({color:PLAYER_COLORS[owner].emissive,transparent:true,opacity:e.kind==='vigor'?0.55:0.25,side:THREE.DoubleSide,depthWrite:false}));
        glow.name='pulse';g.add(glow);
      }
    }
    if(e.kind==='warding'&&e.bindPoints)for(const b of e.bindPoints){
      const s=new THREE.Mesh(new THREE.SphereGeometry(b.occupiedBy?0.075:0.055,12,8),this.glowMats[owner]);
      s.position.copy(v3(b.pos,0.09));s.name='bind';g.add(s);}
    if(e.kind==='chalkling'||e.kind==='pending-making'){
      const pts=e.points.map(p=>v3(p,0.05)); if(pts.length>2)pts.push(pts[0].clone());
      const line=new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts),new THREE.LineBasicMaterial({color:PLAYER_COLORS[owner].chalk}));
      line.name='boil';line.userData.base=e.points;g.add(line);
      if(e.center){const eye=new THREE.Mesh(new THREE.SphereGeometry(0.045,10,8),this.glowMats[owner]);eye.position.copy(v3(e.center,0.16));g.add(eye);}
    }
    return g;
  }
  update(state:ClientState,time:number,debug=false,hideAvatar=-1){
    const seen=new Set<string>();
    for(const e of state.entities){seen.add(e.id);const cur=this.meshes.get(e.id);
      if(!cur||cur.version!==e.version){ if(cur)this.group.remove(cur.obj);
        const obj=this.buildEntity(e);this.group.add(obj);this.meshes.set(e.id,{obj,version:e.version,kind:e.kind}); }
      const obj=this.meshes.get(e.id)!.obj;
      obj.traverse(o=>{ if(o.name==='pulse'){(o as THREE.Mesh).material && (((o as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity=0.38+0.28*Math.sin(time*11));}
        if(o.name==='bind'){const s=1+0.22*Math.sin(time*3.2);o.scale.setScalar(s);}
        if(o.name==='boil'){const line=o as THREE.Line;const base=line.userData.base as Vec2[];const pos=line.geometry.getAttribute('position');
          base.forEach((p,i)=>{const w=0.018*Math.sin(time*9+i*1.7);pos.setXYZ(i,p.x+w,0.05+0.012*Math.cos(time*7+i),p.z+w*0.7);});
          if(base.length>2&&pos.count>base.length)pos.setXYZ(base.length,base[0].x,0.05,base[0].z);pos.needsUpdate=true;}
      });
    }
    for(const [id,m] of this.meshes)if(!seen.has(id)){this.group.remove(m.obj);this.meshes.delete(id);}
    state.players.forEach((p,i)=>{const a=this.avatars[i];a.visible=!!p&&hideAvatar!==i;
      if(p){a.position.set(p.avatar.x,0,p.avatar.z);const head=a.getObjectByName('head');if(head)head.position.y=p.headY;
        const hand=a.getObjectByName('hand');if(hand)hand.position.set(p.hand.x-p.avatar.x,1.05,p.hand.z-p.avatar.z);}});
    this.dust.rotation.y=time*0.008;
    this.debugGroup.clear();
    if(debug){
      const mat=new THREE.LineBasicMaterial({color:0x7CFC00});
      for(const e of state.entities){
        const xs=e.points.map(p=>p.x),zs=e.points.map(p=>p.z);if(!xs.length)continue;
        const box=new THREE.Box3(new THREE.Vector3(Math.min(...xs),0,Math.min(...zs)),new THREE.Vector3(Math.max(...xs),Math.max(0.2,e.height),Math.max(...zs)));
        this.debugGroup.add(new THREE.Box3Helper(box,0x7CFC00));
        if(e.bindPoints)for(const b of e.bindPoints){const s=new THREE.Mesh(new THREE.SphereGeometry(0.11,8,6),new THREE.MeshBasicMaterial({color:0x7CFC00,wireframe:true}));s.position.copy(v3(b.pos,0.12));this.debugGroup.add(s);}
      }
      for(const n of state.debug?.normals??[]){const geo=new THREE.BufferGeometry().setFromPoints([v3(n.pos,0.25),v3({x:n.pos.x+n.normal.x*0.7,z:n.pos.z+n.normal.z*0.7},0.25)]);this.debugGroup.add(new THREE.Line(geo,mat));}
    }
  }
}
