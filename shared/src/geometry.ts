import type { BindPoint, ChalklingStats, Vec2 } from './types.js';
export const clamp=(v:number,a:number,b:number)=>Math.max(a,Math.min(b,v));
export const dist=(a:Vec2,b:Vec2)=>Math.hypot(a.x-b.x,a.z-b.z);
export const add=(a:Vec2,b:Vec2):Vec2=>({x:a.x+b.x,z:a.z+b.z});
export const sub=(a:Vec2,b:Vec2):Vec2=>({x:a.x-b.x,z:a.z-b.z});
export const scale=(a:Vec2,s:number):Vec2=>({x:a.x*s,z:a.z*s});
export const dot=(a:Vec2,b:Vec2)=>a.x*b.x+a.z*b.z;
export const len=(a:Vec2)=>Math.hypot(a.x,a.z);
export const norm=(a:Vec2):Vec2=>{const l=len(a)||1;return{x:a.x/l,z:a.z/l}};
export const perp=(a:Vec2):Vec2=>({x:-a.z,z:a.x});
export function centroid(pts:Vec2[]):Vec2{const s=pts.reduce((a,p)=>add(a,p),{x:0,z:0});return scale(s,1/Math.max(1,pts.length))}
export function polylineLength(pts:Vec2[],closed=false){let l=0;for(let i=1;i<pts.length;i++)l+=dist(pts[i-1],pts[i]);if(closed&&pts.length>2)l+=dist(pts[pts.length-1],pts[0]);return l}
export function polygonArea(pts:Vec2[]){let a=0;for(let i=0;i<pts.length;i++){const p=pts[i],q=pts[(i+1)%pts.length];a+=p.x*q.z-q.x*p.z}return Math.abs(a/2)}
export function resample(pts:Vec2[],spacing=0.08):Vec2[]{if(pts.length<2)return[...pts];const out=[pts[0]];let carry=0;for(let i=1;i<pts.length;i++){let a=pts[i-1];const b=pts[i];let d=dist(a,b);while(carry+d>=spacing){const t=(spacing-carry)/d;const p={x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t};out.push(p);a=p;d=dist(a,b);carry=0}carry+=d}if(dist(out[out.length-1],pts[pts.length-1])>0.01)out.push(pts[pts.length-1]);return out}
export function principalAxis(pts:Vec2[]){const c=centroid(pts);let xx=0,xz=0,zz=0;for(const p of pts){const d=sub(p,c);xx+=d.x*d.x;xz+=d.x*d.z;zz+=d.z*d.z}const theta=0.5*Math.atan2(2*xz,xx-zz);const axis={x:Math.cos(theta),z:Math.sin(theta)};const l1=xx*axis.x*axis.x+2*xz*axis.x*axis.z+zz*axis.z*axis.z;const total=xx+zz;return{center:c,axis,explained:total?l1/total:1}}
export interface WardingEval{center:Vec2;radiusX:number;radiusZ:number;circularity:number;closure:number}
export function evaluateWarding(raw:Vec2[]):WardingEval{const pts=resample(raw,0.06);const c=centroid(pts);const radii=pts.map(p=>dist(p,c));const mean=radii.reduce((a,b)=>a+b,0)/Math.max(1,radii.length);const sd=Math.sqrt(radii.reduce((a,r)=>a+(r-mean)**2,0)/Math.max(1,radii.length));const closure=clamp(1-dist(pts[0],pts[pts.length-1])/Math.max(0.2,mean),0,1);const area=polygonArea(pts);const per=polylineLength(pts,true);const iso=per?clamp(4*Math.PI*area/(per*per),0,1):0;const radial=clamp(1-(mean?sd/mean:1)*1.8,0,1);const circularity=clamp(0.5*radial+0.3*iso+0.2*closure,0,1);
 // ellipse radii from extents along principal axis
 const {axis}=principalAxis(pts);const side=perp(axis);let rx=0,rz=0;for(const p of pts){const d=sub(p,c);rx=Math.max(rx,Math.abs(dot(d,axis)));rz=Math.max(rz,Math.abs(dot(d,side)))}
 // keep axis-aligned radii for rendering/simplicity: use x/z extents
 let ex=0,ez=0;for(const p of pts){ex=Math.max(ex,Math.abs(p.x-c.x));ez=Math.max(ez,Math.abs(p.z-c.z))}
 return{center:c,radiusX:Math.max(0.35,ex||rx),radiusZ:Math.max(0.35,ez||rz),circularity,closure}}
export function evaluateStraightness(raw:Vec2[]){const pts=resample(raw,0.06);if(pts.length<2)return 0;const {center,axis,explained}=principalAxis(pts);const side=perp(axis);const devs=pts.map(p=>Math.abs(dot(sub(p,center),side)));const maxDev=Math.max(...devs);const length=dist(pts[0],pts[pts.length-1]);return clamp(0.45*explained+0.55*clamp(1-maxDev/Math.max(0.12,length*0.18),0,1),0,1)}
export interface VigorEval{heading:Vec2;frequency:number;amplitude:number;consistency:number;length:number}
export function evaluateVigor(raw:Vec2[]):VigorEval{const pts=resample(raw,0.04);const start=pts[0],end=pts[pts.length-1];let heading=norm(sub(end,start));if(len(sub(end,start))<0.05)heading={x:1,z:0};const side=perp(heading);const proj=pts.map(p=>({u:dot(sub(p,start),heading),v:dot(sub(p,start),side)}));const length=Math.max(0.1,Math.max(...proj.map(p=>p.u))-Math.min(...proj.map(p=>p.u)));const amplitude=Math.max(0.01,(Math.max(...proj.map(p=>p.v))-Math.min(...proj.map(p=>p.v)))/2);
// peaks: sign changes of derivative of v smoothed
 let peaks=0;const vs=proj.map(p=>p.v);for(let i=2;i<vs.length-1;i++){const d1=vs[i]-vs[i-1],d2=vs[i+1]-vs[i];if(d1>0.002&&d2<-0.002)peaks++;if(d1<-0.002&&d2>0.002)peaks++}
 const cycles=Math.max(0.5,peaks/2);const frequency=cycles/length;
// consistency: variance of peak-to-peak spacing approximated by amplitude regularity
 const meanV=vs.reduce((a,b)=>a+b,0)/vs.length;const rms=Math.sqrt(vs.reduce((a,v)=>a+(v-meanV)**2,0)/vs.length);const consistency=clamp(1-Math.abs(rms-amplitude/Math.SQRT2)/Math.max(0.05,amplitude),0.15,1);
 return{heading,frequency,amplitude,consistency,length}}
export function evaluateChalkling(raw:Vec2[]):ChalklingStats&{center:Vec2;area:number}{const pts=resample(raw,0.05);const c=centroid(pts);const area=polygonArea(pts);const per=Math.max(0.1,polylineLength(pts,true));let spikes=0,angleSum=0;for(let i=1;i<pts.length-1;i++){const a=norm(sub(pts[i-1],pts[i])),b=norm(sub(pts[i+1],pts[i]));const ang=Math.acos(clamp(dot(a,b),-1,1));angleSum+=Math.PI-ang;if(ang<1.15)spikes++}
 const jaggedness=clamp(spikes/Math.max(4,pts.length*0.35),0,1);const compact=clamp((4*Math.PI*area)/(per*per),0,1);
// legs: radial local maxima well above mean radius
 const radii=pts.map(p=>dist(p,c));const mean=radii.reduce((a,b)=>a+b,0)/radii.length;let legs=0;for(let i=1;i<radii.length-1;i++)if(radii[i]>mean*1.28&&radii[i]>=radii[i-1]&&radii[i]>=radii[i+1])legs++;legs=clamp(legs,0,10);
 const defense=clamp(compact*1.15-jaggedness*0.15,0.05,1);const attack=clamp(0.25+jaggedness*1.1,0.1,1.5);const speed=clamp(0.48+legs*0.14-compact*0.16,0.22,1.5);const maxHp=Math.round(28+defense*85-legs*3+jaggedness*12);
 return{attack,defense,speed,maxHp:Math.max(15,maxHp),legs,jaggedness,center:c,area}}
export function segmentIntersection(a:Vec2,b:Vec2,c:Vec2,d:Vec2):{point:Vec2;t:number;u:number}|null{const r=sub(b,a),s=sub(d,c);const den=r.x*s.z-r.z*s.x;if(Math.abs(den)<1e-9)return null;const qp=sub(c,a);const t=(qp.x*s.z-qp.z*s.x)/den;const u=(qp.x*r.z-qp.z*r.x)/den;if(t<0||t>1||u<0||u>1)return null;return{point:add(a,scale(r,t)),t,u}}
export function reflect(v:Vec2,normal:Vec2):Vec2{const n=norm(normal);return sub(v,scale(n,2*dot(v,n)))}
export function pointSegmentDistance(p:Vec2,a:Vec2,b:Vec2){const ab=sub(b,a);const t=clamp(dot(sub(p,a),ab)/Math.max(1e-9,dot(ab,ab)),0,1);const q=add(a,scale(ab,t));return{dist:dist(p,q),point:q,t}}
export function countInternalIntersections(strokes:Vec2[][]):Vec2[]{const hits:Vec2[]=[];for(let i=0;i<strokes.length;i++)for(let j=i+1;j<strokes.length;j++)for(let a=1;a<strokes[i].length;a++)for(let b=1;b<strokes[j].length;b++){const h=segmentIntersection(strokes[i][a-1],strokes[i][a],strokes[j][b-1],strokes[j][b]);if(h&&!hits.some(x=>dist(x,h.point)<0.08))hits.push(h.point)}return hits}
/** Bind layouts 2/4/6/9. Internal chord intersections (if any) raise the layout; precision does too. */
export function generateBindPoints(center:Vec2,rx:number,rz:number,precision:number,internalHits:Vec2[]=[]):BindPoint[]{let count=2;const score=precision+Math.min(0.35,internalHits.length*0.07);if(score>=1.05)count=9;else if(score>=0.88)count=6;else if(score>=0.68)count=4;else count=2;const start=internalHits.length?Math.atan2((internalHits[0].z-center.z)/rz,(internalHits[0].x-center.x)/rx):-Math.PI/2;return Array.from({length:count},(_,i)=>{const angle=start+i*2*Math.PI/count;return{id:`bind-${i}`,angle,pos:{x:center.x+Math.cos(angle)*rx,z:center.z+Math.sin(angle)*rz}}})}
export function ellipsePoint(c:Vec2,rx:number,rz:number,angle:number):Vec2{return{x:c.x+Math.cos(angle)*rx,z:c.z+Math.sin(angle)*rz}}
export function ellipseNormal(c:Vec2,rx:number,rz:number,p:Vec2):Vec2{return norm({x:(p.x-c.x)/(rx*rx),z:(p.z-c.z)/(rz*rz)})}
/** 1 on a circle; >1 on the flat side of an ellipse (bonus-damage factor). */
export function flatSideFactor(rx:number,rz:number,angle:number){const ratio=Math.max(rx,rz)/Math.max(0.01,Math.min(rx,rz));if(ratio<1.12)return 1;const flatAngle=rx>rz?Math.PI/2:0;const align=Math.abs(Math.cos(angle-flatAngle));return 1+(ratio-1)*0.55*align}
export const round3=(v:number)=>Math.round(v*1000)/1000;
export const roundPt=(p:Vec2):Vec2=>({x:round3(p.x),z:round3(p.z)});
