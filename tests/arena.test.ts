import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ARENA, spawnForPlayer, evaluateWarding, evaluateStraightness, evaluateVigor, evaluateChalkling, generateBindPoints, reflect, countInternalIntersections } from '@rithmatic/shared';
import { Arena } from '../server/src/arena.ts';

const circle=(cx:number,cz:number,r:number,n=64,ry=r)=>Array.from({length:n+1},(_,i)=>{const a=i/n*2*Math.PI;return{x:cx+Math.cos(a)*r,z:cz+Math.sin(a)*ry}});
const wave=(x0:number,z0:number,len:number,cycles:number,amp:number)=>Array.from({length:81},(_,i)=>{const t=i/80;return{x:x0+t*len,z:z0+Math.sin(t*cycles*2*Math.PI)*amp}});
function duel(){const a=new Arena('TEST');a.players[0].connected=a.players[1].connected=true;
  const w1=a.submitStroke(0,'warding',circle(-3.4,0,1.25))!;const w2=a.submitStroke(1,'warding',circle(3.4,0,1.25))!;
  return{a,w1,w2};}

test('geometry scoring: circle > scribble, straight > wavy, vigor frequency parsed',()=>{
  assert.ok(evaluateWarding(circle(0,0,1.2)).circularity>0.85);
  assert.ok(evaluateWarding(circle(0,0,1.2,64,0.55)).circularity<evaluateWarding(circle(0,0,1.2)).circularity);
  assert.ok(evaluateStraightness([{x:0,z:0},{x:1,z:0.01},{x:2,z:-0.01},{x:3,z:0}])>0.9);
  assert.ok(evaluateStraightness(wave(0,0,3,4,0.3))<0.75);
  const hi=evaluateVigor(wave(0,0,2,6,0.12)), lo=evaluateVigor(wave(0,0,2,1.5,0.35));
  assert.ok(hi.frequency>lo.frequency*2.5); assert.ok(lo.amplitude>hi.amplitude);
  assert.ok(Math.abs(hi.heading.x-1)<0.05);
});
test('chalkling stats from geometry: jagged=attack, compact=defense, legs=speed',()=>{
  const spiky=Array.from({length:25},(_,i)=>{const ang=i/24*2*Math.PI;const r=i%2?0.55:0.22;return{x:Math.cos(ang)*r,z:Math.sin(ang)*r}});
  const blob=circle(0,0,0.45,40);
  const s=evaluateChalkling(spiky), b=evaluateChalkling(blob);
  assert.ok(s.attack>b.attack); assert.ok(b.defense>s.defense); assert.ok(s.legs>=4);
});
test('bind points: 2/4/6/9 layouts from precision + internal intersections',()=>{
  assert.equal(generateBindPoints({x:0,z:0},1,1,0.4).length,2);
  assert.equal(generateBindPoints({x:0,z:0},1,1,0.75).length,4);
  assert.equal(generateBindPoints({x:0,z:0},1,1,0.95).length,6);
  const hits=countInternalIntersections([[{x:-1,z:-1},{x:1,z:0.6}],[{x:-1,z:1},{x:1,z:-0.4}],[{x:-0.4,z:-1},{x:0.5,z:1}]]);
  assert.ok(hits.length>=2);
  assert.equal(generateBindPoints({x:0,z:0},1,1,0.95,hits).length,9);
  const {w1}=duel(); assert.ok([2,4,6,9].includes(w1.bindPoints!.length));
});
test('reflection law',()=>{
  const r=reflect({x:1,z:1},{x:0,z:-1}); assert.ok(Math.abs(r.x-1)<1e-9&&Math.abs(r.z+1)<1e-9);
});
test('full loop: warding -> vigor blocked by own forbiddance -> eraser lane -> fire -> damage',()=>{
  const {a}=duel();
  a.submitStroke(0,'forbiddance',[{x:-1.6,z:-1.4},{x:-1.6,z:1.4}]);
  const pending=a.submitStroke(0,'vigor',wave(-2.6,0,0.9,3,0.13))!;
  assert.equal(a.release(0,pending.id),false,'own forbiddance must block');
  a.submitStroke(0,'eraser',[{x:-1.6,z:-0.25},{x:-1.6,z:0.25}]);
  const gaps=[...a.entities.values()].filter(e=>e.kind==='forbiddance');
  assert.ok(gaps.length>=2,'eraser splits barrier into a lane');
  assert.equal(a.release(0,pending.id),true);
  const before=a.players[1].integrity;
  for(let i=0;i<25*4;i++)a.tick(1/25);
  assert.ok(a.players[1].integrity<before,`enemy warding damaged (${before} -> ${a.players[1].integrity})`);
  assert.equal(a.players[0].wavesFired,1);
});
test('vigor ricochets off enemy forbiddance (bank shot)',()=>{
  const {a}=duel();
  a.submitStroke(1,'forbiddance',[{x:1.2,z:-1.6},{x:1.2,z:0.2}]); // angled wall in the path
  const pending=a.submitStroke(0,'vigor',wave(-2.4,-0.6,0.9,3,0.12))!;
  // aim slightly upward by construction: heading is +x; wall is vertical so it must reflect back
  assert.equal(a.release(0,pending.id),true);
  let ricochet=false; const ev=a as any;
  for(let i=0;i<25*3;i++){a.tick(1/25); if(a.events.some(e=>e.type==='ricochet'))ricochet=true; a.events=[];}
  assert.ok(ricochet,'expected a ricochet event');
});
test('chalkling: tethered guard at bind point; released one marches and attacks',()=>{
  const {a,w1}=duel();
  const bp=w1.bindPoints![0].pos;
  const guardShape=circle(bp.x,bp.z,0.3,28).map(p=>({x:Math.min(-0.1,p.x),z:p.z}));
  const g=a.submitStroke(0,'making',guardShape)!;
  assert.equal(a.release(0,g.id),true);
  const guard=[...a.entities.values()].find(e=>e.kind==='chalkling')!;
  assert.equal(guard.tethered,true); assert.equal(guard.state,'guard');
  const m=a.submitStroke(0,'making',circle(-3.4,0,0.38,30))!;
  a.release(0,m.id);
  const marcher=[...a.entities.values()].filter(e=>e.kind==='chalkling').find(e=>!e.tethered)!;
  const x0=marcher.center!.x;
  for(let i=0;i<25*6;i++)a.tick(1/25);
  assert.ok(marcher.center!.x>x0+0.8,'marcher advanced toward enemy');
  for(let i=0;i<25*30&&a.phase!=='finished';i++)a.tick(1/25);
  assert.ok(a.players[1].integrity<100||a.phase==='finished','marcher damaged enemy warding');
});
test('win on breach + reset restores match',()=>{
  const {a}=duel();
  for(let shot=0;shot<40&&a.phase!=='finished';shot++){
    const p=a.submitStroke(0,'vigor',wave(-2.4,0,0.9,6,0.1))!;
    a.release(0,p.id);
    for(let i=0;i<25*3;i++)a.tick(1/25);
  }
  assert.equal(a.phase,'finished'); assert.equal(a.winner,0); assert.equal(a.players[1].integrity,0);
  a.reset(); assert.equal(a.phase,'playing'); assert.equal(a.winner,null);
  assert.equal(a.entities.size,0); assert.equal(a.players[1].integrity,100);
});
test('snapshot/delta are compact JSON with telemetry',()=>{
  const {a}=duel(); const snap=a.snapshot();
  assert.equal(snap.players.length,2); assert.ok(snap.entities.length>=2);
  assert.ok(JSON.stringify(snap).length<30000);
  a.tick(1/25); const d=a.delta(); assert.ok(Array.isArray(d.upserts));
});
test('spawn poses: P1 west facing +x, P2 east facing -x, on the floor',()=>{
  const s0=spawnForPlayer(0), s1=spawnForPlayer(1);
  assert.equal(s0.x,-3.4); assert.equal(s1.x,3.4);
  assert.equal(s0.z,0); assert.equal(s1.z,0);
  // XR forward is local -z; rotate it by yaw and check world facing.
  const fwd=(yaw:number)=>({x:-Math.sin(yaw),z:-Math.cos(yaw)});
  assert.ok(Math.abs(fwd(s0.yaw).x-1)<1e-9 && Math.abs(fwd(s0.yaw).z)<1e-9,'P1 faces +x');
  assert.ok(Math.abs(fwd(s1.yaw).x+1)<1e-9 && Math.abs(fwd(s1.yaw).z)<1e-9,'P2 faces -x');
  assert.equal(ARENA.floorY,0); assert.equal(ARENA.width,12); assert.equal(ARENA.depth,8);
  assert.ok(Math.abs(s0.x)<ARENA.halfWidth && Math.abs(s1.x)<ARENA.halfWidth);
});
