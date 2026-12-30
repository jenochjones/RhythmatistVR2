import { clamp, countInternalIntersections, dist, ellipseNormal, ellipsePoint, evaluateChalkling, evaluateStraightness, evaluateVigor, evaluateWarding, flatSideFactor, generateBindPoints, norm, pointSegmentDistance, polylineLength, reflect, resample, roundPt, segmentIntersection, sub, scale, add, perp, dot, len } from './geometry.js';
import { ARENA } from './types.js';
import type { Entity, GameEvent, LineKind, PlayerId, PlayerState, Snapshot, Vec2, DebugInfo } from './types.js';

let seq = 1;
const id = (p: string) => `${p}-${seq++}`;
const SEGMENTS = 32;

export class Arena {
  room: string; tickCount = 0; phase: Snapshot['phase'] = 'waiting'; winner: PlayerId | null = null;
  entities = new Map<string, Entity>(); events: GameEvent[] = [];
  players: PlayerState[] = [0, 1].map((i) => ({
    id: i as PlayerId, connected: false, name: `Player ${i + 1}`, integrity: 100, precisionAvg: 0,
    strokes: 0, wavesFired: 0, chalklingsReleased: 0,
    avatar: { x: i === 0 ? -3.4 : 3.4, z: 0 }, headY: 1.6, hand: { x: i === 0 ? -3 : 3, z: 0.4 }, lineKind: 'warding' as LineKind,
  }));
  private precisionSums = [0, 0]; private internalStrokes: Vec2[][][] = [[], []];
  private dirty = new Set<string>(); private removed: string[] = []; private normals: DebugInfo['normals'] = [];
  constructor(room: string) { this.room = room; }
  reset() { this.entities.clear(); this.events = []; this.phase = this.players.some(p=>p.connected) ? 'playing' : 'waiting'; this.winner = null; this.precisionSums=[0,0]; this.internalStrokes=[[],[]];
    for (const p of this.players) { p.integrity=100; p.precisionAvg=0; p.strokes=0; p.wavesFired=0; p.chalklingsReleased=0; }
    this.dirty.clear(); this.removed=[]; this.events.push({type:'draw',message:'Match reset'}); }
  private touch(e: Entity) { e.version++; this.dirty.add(e.id); }
  private addEntity(e: Entity) { this.entities.set(e.id, e); this.dirty.add(e.id); return e; }
  private removeEntity(eid: string) { if (this.entities.delete(eid)) this.removed.push(eid); }
  primaryWarding(owner: PlayerId) { return [...this.entities.values()].find(e=>e.kind==='warding'&&e.owner===owner&&e.primary); }
  private recordPrecision(owner: PlayerId, precision: number) { const p=this.players[owner]; p.strokes++; this.precisionSums[owner]+=precision; p.precisionAvg=this.precisionSums[owner]/p.strokes; }

  preview(owner: PlayerId, lineKind: LineKind, points: Vec2[]) {
    const pid = `preview-${owner}`; const pts = resample(points.filter(p=>isFinite(p.x)&&isFinite(p.z)),0.05).slice(0,400);
    if (pts.length<2) { this.removeEntity(pid); return; }
    const e: Entity = { id: pid, kind:'preview', owner, points:pts, precision:0, height:0.06, width:0.035, version:(this.entities.get(pid)?.version??0)+1, lineKind };
    this.entities.set(pid,e); this.dirty.add(pid);
  }
  clearPreview(owner: PlayerId){ this.removeEntity(`preview-${owner}`); }

  submitStroke(owner: PlayerId, lineKind: LineKind, raw: Vec2[], width=0.045): Entity | null {
    this.clearPreview(owner);
    if (this.phase==='finished') return null;
    const pts = resample(raw.filter(p=>isFinite(p.x)&&isFinite(p.z)).map(p=>({x:clamp(p.x,-ARENA.halfWidth,ARENA.halfWidth),z:clamp(p.z,-ARENA.halfDepth,ARENA.halfDepth)})),0.05);
    if (pts.length<3 || polylineLength(pts)<0.18) return null;
    if (lineKind==='eraser') { this.erase(owner,pts); this.recordPrecision(owner,1); return null; }
    // Drawing is confined to your own half (vigor heading may cross; the stroke itself starts at home).
    const own = pts.filter(p=> owner===0 ? p.x<=0.15 : p.x>=-0.15);
    if (own.length < pts.length*0.6) { this.events.push({type:'blocked',owner,message:'Draw in your own half'}); return null; }
    if (lineKind==='warding') return this.makeWarding(owner,pts,width);
    if (lineKind==='forbiddance') {
      const precision=evaluateStraightness(pts); this.recordPrecision(owner,precision);
      // Snap endpoints to nearby bind points.
      const snapped=pts.map((p,i)=> (i===0||i===pts.length-1) ? this.snapToBind(owner,p) ?? p : p);
      const e=this.addEntity({id:id('forbid'),kind:'forbiddance',owner,points:snapped,precision,height:0.25+width*7*(0.5+precision),width,version:1,hp:60+precision*90,maxHp:60+precision*90});
      this.maybeInternal(owner,pts); return e;
    }
    if (lineKind==='vigor') {
      const ev=evaluateVigor(pts); const precision=ev.consistency; this.recordPrecision(owner,precision);
      return this.addEntity({id:id('pending-vigor'),kind:'pending-vigor',owner,points:pts,precision,height:0.12,width,version:1,heading:ev.heading,frequency:ev.frequency,amplitude:ev.amplitude,
        damage:(6+Math.min(ev.frequency,4)*4.5)*(0.55+precision*0.75), knockback:clamp(1.4-ev.frequency*0.28,0.25,1.5)*(0.6+ev.amplitude*2.2)});
    }
    // making
    const ev=evaluateChalkling(pts); const precision=clamp(0.4+ev.jaggedness*0.3+ev.defense*0.3,0,1); this.recordPrecision(owner,precision);
    return this.addEntity({id:id('pending-making'),kind:'pending-making',owner,points:pts,precision,height:0.1,width,version:1,center:ev.center,stats:ev,hp:ev.maxHp,maxHp:ev.maxHp});
  }
  private maybeInternal(owner:PlayerId,pts:Vec2[]){ const w=this.primaryWarding(owner); if(w?.center && pts.every(p=>dist(p,w.center!)<Math.max(w.radiusX!,w.radiusZ!))){ this.internalStrokes[owner].push(pts); this.refreshBindPoints(w);} }
  private refreshBindPoints(w:Entity){ const hits=countInternalIntersections(this.internalStrokes[w.owner]); const before=w.bindPoints?.length??0; w.bindPoints=generateBindPoints(w.center!,w.radiusX!,w.radiusZ!,w.precision,hits); if(w.bindPoints.length!==before) this.events.push({type:'bind',owner:w.owner,pos:w.center,message:`${w.bindPoints.length} bind points`}); this.touch(w); }
  snapToBind(owner:PlayerId,p:Vec2):Vec2|null{ const w=this.primaryWarding(owner); if(!w?.bindPoints) return null; let best:Vec2|null=null,bd=0.42; for(const b of w.bindPoints){const d=dist(p,b.pos); if(d<bd){bd=d;best=b.pos}} return best; }

  private makeWarding(owner:PlayerId,pts:Vec2[],width:number){
    const ev=evaluateWarding(pts); this.recordPrecision(owner,ev.circularity);
    const existing=this.primaryWarding(owner);
    const isPrimary=!existing;
    // Secondary circles snap centre to a bind point when drawn near one.
    let center=ev.center; if(!isPrimary){ const s=this.snapToBind(owner,center); if(s) center=s; }
    const ring=Array.from({length:SEGMENTS+1},(_,i)=>ellipsePoint(center,ev.radiusX,ev.radiusZ,i/SEGMENTS*2*Math.PI));
    const segHp=(isPrimary?46:30)*(0.45+ev.circularity*1.05);
    const e=this.addEntity({id:id('ward'),kind:'warding',owner,points:ring,precision:ev.circularity,height:0.3+ev.circularity*0.55,width,version:1,center,radiusX:ev.radiusX,radiusZ:ev.radiusZ,primary:isPrimary,
      segments:Array.from({length:SEGMENTS},(_,i)=>({hp:segHp,maxHp:segHp,angle:(i+0.5)/SEGMENTS*2*Math.PI})),bindPoints:[]});
    if(isPrimary){ this.refreshBindPoints(e); this.phase='playing'; }
    this.updateIntegrity(owner); return e;
  }
  private erase(owner:PlayerId,pts:Vec2[]){
    let erased=false;
    for(const e of [...this.entities.values()]){
      if(e.owner!==owner) continue;
      if(e.kind==='pending-vigor'||e.kind==='pending-making'){ if(pts.some((p,i)=>i>0&&e.points.some((q,j)=>j>0&&segmentIntersection(pts[i-1],p,e.points[j-1],q)))){this.removeEntity(e.id);erased=true;} continue; }
      if(e.kind!=='forbiddance') continue;
      // Split the barrier around the eraser path -> a real firing-lane gap.
      const runs:Vec2[][]=[]; let cur:Vec2[]=[];
      for(const p of e.points){ if(pts.some(q=>dist(p,q)<0.22)){ if(cur.length>1)runs.push(cur); cur=[]; erased=true; } else cur.push(p); }
      if(cur.length>1)runs.push(cur);
      if(erased){ this.removeEntity(e.id); for(const r of runs) if(polylineLength(r)>0.25) this.addEntity({...e,id:id('forbid'),points:r,version:1}); }
    }
    if(erased) this.events.push({type:'erase',owner,pos:pts[0]});
  }
  release(owner:PlayerId,entityId?:string):boolean{
    const pend=[...this.entities.values()].filter(e=>e.owner===owner&&(e.kind==='pending-vigor'||e.kind==='pending-making'));
    const e=entityId?pend.find(x=>x.id===entityId):pend[0]; if(!e) return false;
    if(e.kind==='pending-vigor') return this.fireVigor(e);
    return this.releaseChalkling(e);
  }
  private fireVigor(e:Entity):boolean{
    const head=e.points[e.points.length-1]; const heading=e.heading??{x:e.owner===0?1:-1,z:0};
    // Cannot fire through your own solid Forbiddance: check the exit lane.
    const exit=add(head,scale(heading,0.9));
    for(const f of this.entities.values()) if(f.kind==='forbiddance'&&f.owner===e.owner)
      for(let i=1;i<f.points.length;i++) if(segmentIntersection(head,exit,f.points[i-1],f.points[i])){
        this.events.push({type:'blocked',owner:e.owner,pos:head,message:'Own Forbiddance blocks the shot — erase a lane'}); return false; }
    this.removeEntity(e.id); this.players[e.owner].wavesFired++;
    const speed=3.1+ (e.frequency??1)*0.35;
    this.addEntity({...e,id:id('vigor'),kind:'vigor',version:1,velocity:scale(heading,speed),state:'flying'});
    this.events.push({type:'release',owner:e.owner,pos:head}); return true;
  }
  private releaseChalkling(e:Entity):boolean{
    const w=this.primaryWarding(e.owner); let tether:Vec2|undefined;
    if(w?.bindPoints) for(const b of w.bindPoints) if(dist(e.center!,b.pos)<0.5 && !b.occupiedBy){ tether=b.pos; b.occupiedBy=e.id; this.touch(w); break; }
    this.removeEntity(e.id); this.players[e.owner].chalklingsReleased++;
    const c=this.addEntity({...e,id:id('chalkling'),kind:'chalkling',version:1,tethered:!!tether,tetherPoint:tether,state:tether?'guard':'march'});
    if(tether) this.events.push({type:'bind',owner:e.owner,pos:tether,message:'Chalkling tethered as guard'});
    else this.events.push({type:'release',owner:e.owner,pos:e.center});
    return true;
  }
  setPresence(owner:PlayerId,avatar:Vec2,headY:number,hand:Vec2,lineKind:LineKind){
    const p=this.players[owner];
    p.avatar={x:clamp(avatar.x,owner===0?-ARENA.halfWidth:0.1,owner===0?-0.1:ARENA.halfWidth),z:clamp(avatar.z,-ARENA.halfDepth,ARENA.halfDepth)};
    p.headY=clamp(headY,0.4,2.4); p.hand=hand; p.lineKind=lineKind;
  }
  private updateIntegrity(owner:PlayerId){ const w=this.primaryWarding(owner); if(!w?.segments){this.players[owner].integrity=100;return;}
    const cur=w.segments.reduce((a,s)=>a+Math.max(0,s.hp),0), max=w.segments.reduce((a,s)=>a+s.maxHp,0);
    this.players[owner].integrity=Math.round(1000*cur/max)/10; }
  private damageWarding(w:Entity,pos:Vec2,amount:number){
    if(!w.segments||!w.center) return; const angle=Math.atan2((pos.z-w.center.z)/w.radiusZ!,(pos.x-w.center.x)/w.radiusX!);
    let idx=Math.floor(((angle+2*Math.PI)%(2*Math.PI))/(2*Math.PI)*SEGMENTS)%SEGMENTS;
    const seg=w.segments[idx]; const flat=flatSideFactor(w.radiusX!,w.radiusZ!,seg.angle);
    seg.hp-=amount*flat; this.touch(w); this.updateIntegrity(w.owner);
    if(amount>1.5) this.events.push({type:'thud',owner:w.owner,pos});
    if(w.primary && (seg.hp<=0 || this.players[w.owner].integrity<=0)) this.finish((1-w.owner) as PlayerId,w);
    else if(!w.primary && seg.hp<=0){ this.removeEntity(w.id); this.events.push({type:'shatter',owner:w.owner,pos}); }
  }
  private finish(winner:PlayerId,w:Entity){ if(this.phase==='finished')return; this.phase='finished'; this.winner=winner; this.players[w.owner].integrity=0;
    this.events.push({type:'shatter',owner:w.owner,pos:w.center},{type:'win',owner:winner,message:`Player ${winner+1} wins — warding breached`}); }

  tick(dt:number){
    this.tickCount++; this.normals=[];
    if(this.phase!=='finished'){ this.tickVigor(dt); this.tickChalklings(dt); }
  }
  private tickVigor(dt:number){
    for(const e of [...this.entities.values()]){
      if(e.kind!=='vigor'||!e.velocity) continue;
      const steps=4; let alive=true;
      for(let s=0;s<steps&&alive;s++){
        const head=e.points[e.points.length-1]; const next=add(head,scale(e.velocity,dt/steps));
        // Forbiddance reflection (either player's barrier reflects; corners/endpoints are weak)
        for(const f of [...this.entities.values()]){
          if(f.kind!=='forbiddance') continue; let hit=false;
          for(let i=1;i<f.points.length&&!hit;i++){
            const h=segmentIntersection(head,next,f.points[i-1],f.points[i]); if(!h) continue; hit=true;
            const segDir=norm(sub(f.points[i],f.points[i-1])); let n=perp(segDir); if(dot(n,e.velocity)>0)n=scale(n,-1);
            e.velocity=reflect(e.velocity,n); this.normals.push({pos:h.point,normal:n});
            const nearEnd=Math.min(h.t,1-h.t)<0.18 || i===1 || i===f.points.length-1;
            f.hp=(f.hp??50)-(e.damage??10)*(nearEnd?0.85:0.35)*(1.2-f.precision*0.5);
            this.events.push({type:'ricochet',owner:e.owner,pos:h.point,message:nearEnd?'Corner hit — weak spot':undefined});
            if((f.hp??0)<=0){this.removeEntity(f.id);this.events.push({type:'shatter',owner:f.owner,pos:h.point});}
            else this.touch(f);
            e.points.push(add(h.point,scale(norm(e.velocity),0.03)));
          }
          if(hit) break;
        }
        const cur=e.points[e.points.length-1]; const moved=add(cur,scale(e.velocity,dt/steps));
        // Warding hit: crossing the ellipse boundary of an enemy (or own secondary) circle
        for(const w of [...this.entities.values()]){
          if(w.kind!=='warding'||w.owner===e.owner||!w.center) continue;
          const q=(p:Vec2)=>((p.x-w.center!.x)/w.radiusX!)**2+((p.z-w.center!.z)/w.radiusZ!)**2;
          if(q(cur)>=1&&q(moved)<1){ this.damageWarding(w,moved,e.damage??10); alive=false; break; }
        }
        if(!alive) break;
        // Chalkling hit
        for(const c of [...this.entities.values()]){
          if(c.kind!=='chalkling'||c.owner===e.owner||!c.center) continue;
          if(dist(moved,c.center)<0.34){ const absorbed=(c.stats?.defense??0.3)*0.55; c.hp=(c.hp??30)-(e.damage??10)*(1-absorbed);
            // knockback, stronger for low-frequency waves
            const kb=scale(norm(e.velocity),(e.knockback??0.5)*0.35); if(!c.tethered){c.center=add(c.center,kb); c.points=c.points.map(p=>add(p,kb));}
            this.events.push({type:'thud',owner:c.owner,pos:c.center});
            if((c.hp??0)<=0){this.removeEntity(c.id);this.events.push({type:'chalkling-down',owner:c.owner,pos:c.center});} else this.touch(c);
            alive=false; break; }
        }
        if(!alive) break;
        e.points.push(moved); if(e.points.length>26)e.points.splice(0,e.points.length-26);
        if(Math.abs(moved.x)>ARENA.halfWidth||Math.abs(moved.z)>ARENA.halfDepth){ alive=false; }
      }
      if(alive) this.touch(e); else this.removeEntity(e.id);
    }
  }
  private tickChalklings(dt:number){
    const list=[...this.entities.values()].filter(e=>e.kind==='chalkling');
    for(const c of list){
      if(!this.entities.has(c.id)||!c.center||!c.stats) continue;
      const enemy=(1-c.owner) as PlayerId; const ew=this.primaryWarding(enemy);
      // Fight adjacent enemy chalklings first.
      const foe=list.find(o=>o.owner!==c.owner&&o.center&&dist(o.center,c.center!)<0.55);
      if(foe){ foe.hp=(foe.hp??30)-c.stats.attack*9*dt; this.touch(foe); if((foe.hp??0)<=0){this.removeEntity(foe.id);this.events.push({type:'chalkling-down',owner:foe.owner,pos:foe.center});} continue; }
      if(c.tethered){ c.state='guard'; continue; }
      if(!ew?.center){ c.state='idle'; continue; }
      const to=sub(ew.center,c.center); const d=len(to); const dir=norm(to);
      const q=((c.center.x-ew.center.x)/ew.radiusX!)**2+((c.center.z-ew.center.z)/ew.radiusZ!)**2;
      if(q<1.18){ c.state='attacking'; this.damageWarding(ew,c.center,c.stats.attack*7*dt); continue; }
      c.state='march'; const step=scale(dir,c.stats.speed*0.75*dt); const next=add(c.center,step);
      // Forbiddance blocks chalklings (they chew through slowly).
      let blocked:Entity|null=null;
      for(const f of this.entities.values()) if(f.kind==='forbiddance'&&f.owner!==c.owner)
        for(let i=1;i<f.points.length;i++) if(segmentIntersection(c.center,next,f.points[i-1],f.points[i])) blocked=f;
      if(blocked){ blocked.hp=(blocked.hp??50)-c.stats.attack*6*dt; this.touch(blocked); if((blocked.hp??0)<=0){this.removeEntity(blocked.id);this.events.push({type:'shatter',owner:blocked.owner,pos:c.center});} continue; }
      c.center=next; c.points=c.points.map(p=>add(p,step)); this.touch(c);
    }
  }
  private cleanEntity(e:Entity):Entity{ return {...e,points:e.points.map(roundPt),center:e.center?roundPt(e.center):undefined}; }
  snapshot():Snapshot{ const s:Snapshot={type:'snapshot',room:this.room,tick:this.tickCount,phase:this.phase,winner:this.winner,
    players:structuredClone(this.players),entities:[...this.entities.values()].map(e=>this.cleanEntity(e)),events:this.events,debug:{normals:this.normals}};
    this.events=[]; this.dirty.clear(); this.removed=[]; return s; }
  delta():{upserts:Entity[];removed:string[];events:GameEvent[];debug:DebugInfo}{
    const upserts=[...this.dirty].map(id=>this.entities.get(id)).filter(Boolean).map(e=>this.cleanEntity(e!));
    const out={upserts,removed:this.removed,events:this.events,debug:{normals:this.normals}};
    this.dirty.clear(); this.removed=[]; this.events=[]; return out; }
}
