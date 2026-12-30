// Smoke test against a running server: HTTP routes + 2 players + spectator over WS.
// Usage: PORT=8443 node scripts/smoke.mjs   (set INSECURE=1 for self-signed HTTPS)
import WebSocket from 'ws';
const port = process.env.PORT ?? '8443';
const https = process.env.INSECURE === '1';
if (https) process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
const base = `${https ? 'https' : 'http'}://127.0.0.1:${port}`;
for (const path of ['/', '/play?room=SMOKE', '/spectate?room=SMOKE', '/health', '/ui/palette.uikitml']) {
  const r = await fetch(base + path); const text = await r.text();
  console.log(path, r.status, text.slice(0, 60).replace(/\n/g, ' '));
  if (!r.ok) process.exit(1);
}
const circle=(cx,cz,r)=>Array.from({length:65},(_,i)=>{const a=i/64*2*Math.PI;return{x:cx+Math.cos(a)*r,z:cz+Math.sin(a)*r}});
const wave=(x0,z0,len,c,amp)=>Array.from({length:81},(_,i)=>{const t=i/80;return{x:x0+t*len,z:z0+Math.sin(t*c*2*Math.PI)*amp}});
function client(role){return new Promise((res,rej)=>{
  const ws=new WebSocket(`${https?'wss':'ws'}://127.0.0.1:${port}/ws`,{rejectUnauthorized:false});
  const c={ws,role,msgs:[],welcome:null};
  ws.on('message',d=>{const m=JSON.parse(d);c.msgs.push(m);if(m.type==='welcome')c.welcome=m;});
  ws.on('open',()=>{ws.send(JSON.stringify({type:'join',room:'SMOKE',role}));setTimeout(()=>res(c),250);});
  ws.on('error',rej);
});}
const send=(c,m)=>c.ws.send(JSON.stringify(m));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const p1=await client('player'), p2=await client('player'), spec=await client('spectator');
console.log('welcomes',p1.welcome,p2.welcome,spec.welcome);
send(p1,{type:'stroke',lineKind:'warding',points:circle(-3.4,0,1.25)});
send(p2,{type:'stroke',lineKind:'warding',points:circle(3.4,0,1.25)});
await sleep(300);
send(p1,{type:'stroke',lineKind:'vigor',points:wave(-2.4,0,0.9,5,0.11)});
await sleep(200); send(p1,{type:'release'});
await sleep(2600);
const lastDelta=[...spec.msgs].reverse().find(m=>m.type==='delta');
console.log('spectator deltas',spec.msgs.filter(m=>m.type==='delta').length,
  'P2 integrity',lastDelta?.players?.[1]?.integrity,'P1 waves',lastDelta?.players?.[0]?.wavesFired,'phase',lastDelta?.phase);
send(spec,{type:'reset'}); await sleep(400);
const snap=[...spec.msgs].reverse().find(m=>m.type==='snapshot');
console.log('after spectator reset: entities',snap?.entities?.length,'integrity',snap?.players?.map(p=>p.integrity));
const ok=p1.welcome.playerId===0&&p2.welcome.playerId===1&&spec.welcome.role==='spectator'
  &&lastDelta.players[1].integrity<100&&snap.entities.length===0;
console.log(ok?'SMOKE OK':'SMOKE FAILED');
[p1,p2,spec].forEach(c=>c.ws.close()); process.exit(ok?0:1);
