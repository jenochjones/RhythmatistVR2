import { createServer as createHttp } from 'node:http';
import { createServer as createHttps } from 'node:https';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import { Arena } from './arena.js';
import type { ClientMessage, PlayerId } from '@rithmatic/shared';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const clientDist = join(root, 'client', 'dist');
const port = Number(process.env.PORT ?? 8443);
const certDir = join(root, 'certs');
const useHttps = existsSync(join(certDir, 'key.pem')) && existsSync(join(certDir, 'cert.pem'));
const MIME: Record<string,string> = {'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.wasm':'application/wasm','.uikitml':'text/plain','.ico':'image/x-icon'};

function handler(req:any,res:any){
  const url=new URL(req.url??'/', 'http://localhost');
  if(url.pathname==='/health'){res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({ok:true,rooms:[...rooms.keys()],https:useHttps}));return;}
  let file=normalize(join(clientDist,url.pathname));
  if(!file.startsWith(clientDist)||!existsSync(file)||statSync(file).isDirectory()) file=join(clientDist,'index.html');
  if(!existsSync(file)){res.writeHead(200,{'content-type':'text/html'});res.end('<!doctype html><title>Rithmatic Arena</title><p>Client not built yet. Run <code>npm run build</code>, or use the Vite dev server on :5173.</p>');return;}
  res.writeHead(200,{'content-type':MIME[extname(file)]??'application/octet-stream','cache-control':'no-cache'});
  res.end(readFileSync(file));
}
const server = useHttps ? createHttps({key:readFileSync(join(certDir,'key.pem')),cert:readFileSync(join(certDir,'cert.pem'))},handler) : createHttp(handler);
const wss = new WebSocketServer({ server, path: '/ws' });

interface Client { ws: WebSocket; room: string; role: 'player'|'spectator'; playerId: PlayerId|null }
const rooms = new Map<string, Arena>(); const clients = new Set<Client>();
const getRoom=(code:string)=>{ const key=(code||'ARENA').toUpperCase().slice(0,24); if(!rooms.has(key))rooms.set(key,new Arena(key)); return rooms.get(key)!; };
const send=(c:Client,msg:unknown)=>{ if(c.ws.readyState===WebSocket.OPEN)c.ws.send(JSON.stringify(msg)); };
function broadcastSnapshot(arena:Arena){ const snap=arena.snapshot(); for(const c of clients) if(c.room===arena.room) send(c,snap); }

wss.on('connection',(ws)=>{
  const client:Client={ws,room:'',role:'spectator',playerId:null}; clients.add(client);
  ws.on('message',(raw)=>{
    let msg:ClientMessage; try{msg=JSON.parse(raw.toString())}catch{return}
    if(msg.type==='join'){
      const arena=getRoom(msg.room); client.room=arena.room;
      if(msg.role==='player'){
        const free=arena.players.find(p=>!p.connected);
        if(free){ client.role='player'; client.playerId=free.id; free.connected=true; if(msg.name)free.name=msg.name.slice(0,24); if(arena.phase==='waiting')arena.phase='playing'; }
        else { client.role='spectator'; client.playerId=null; }
      } else { client.role='spectator'; client.playerId=null; }
      send(client,{type:'welcome',room:arena.room,role:client.role,playerId:client.playerId});
      send(client,arena.snapshot()); return;
    }
    if(!client.room) return; const arena=getRoom(client.room);
    if(msg.type==='ping'){send(client,{type:'pong'});return;}
    if(msg.type==='reset'){ arena.reset(); broadcastSnapshot(arena); return; }
    if(client.role!=='player'||client.playerId===null) return; // spectators are read-only (except reset)
    const pid=client.playerId;
    if(msg.type==='stroke-preview') arena.preview(pid,msg.lineKind,msg.points);
    else if(msg.type==='stroke') arena.submitStroke(pid,msg.lineKind,msg.points,msg.width);
    else if(msg.type==='release') arena.release(pid,msg.entityId);
    else if(msg.type==='presence') arena.setPresence(pid,msg.avatar,msg.headY,msg.hand,msg.lineKind);
  });
  ws.on('close',()=>{ clients.delete(client); if(client.playerId!==null&&client.room){ const a=rooms.get(client.room); if(a){a.players[client.playerId].connected=false; a.clearPreview(client.playerId);} } });
});

// Authoritative tick: 25 Hz simulation + delta broadcast.
setInterval(()=>{
  for(const arena of rooms.values()){
    arena.tick(1/25);
    const d=arena.delta();
    const msg={type:'delta',room:arena.room,tick:arena.tickCount,phase:arena.phase,winner:arena.winner,players:arena.players,...d};
    for(const c of clients) if(c.room===arena.room) send(c,msg);
  }
},40);

server.listen(port,'0.0.0.0',()=>{
  console.log(`Rithmatic Arena server: ${useHttps?'https':'http'}://0.0.0.0:${port}  (WebSocket /ws, 25 Hz tick)`);
  if(!useHttps) console.log('No certs/ found — HTTP only. Run `npm run cert` for HTTPS (required for Quest WebXR), then restart.');
});
