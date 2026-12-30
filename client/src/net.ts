import type { ClientMessage, Entity, GameEvent, PlayerId, ServerMessage, Snapshot } from '@rithmatic/shared';
export interface ClientState extends Omit<Snapshot,'type'> { entitiesMap: Map<string,Entity> }
export class Net {
  ws!: WebSocket; role: 'player'|'spectator'='spectator'; playerId: PlayerId|null=null;
  state: ClientState = { room:'', tick:0, phase:'waiting', winner:null, players:[], entities:[], entitiesMap:new Map(), events:[] };
  onUpdate=()=>{}; onEvent=(_e:GameEvent)=>{}; onWelcome=()=>{};
  constructor(private room:string, private roleWanted:'player'|'spectator'){}
  connect(){
    const proto=location.protocol==='https:'?'wss':'ws';
    const port=location.port==='5173'?'8443':location.port;
    const host=port?`${location.hostname}:${port}`:location.host;
    this.ws=new WebSocket(`${proto}://${host}/ws`);
    this.ws.onopen=()=>this.send({type:'join',room:this.room,role:this.roleWanted});
    this.ws.onmessage=(ev)=>{
      const msg=JSON.parse(ev.data) as ServerMessage;
      if(msg.type==='welcome'){this.role=msg.role;this.playerId=msg.playerId;this.onWelcome();}
      else if(msg.type==='snapshot'){ this.state={...msg,entitiesMap:new Map(msg.entities.map(e=>[e.id,e]))}; msg.events.forEach(e=>this.onEvent(e)); }
      else if(msg.type==='delta'){
        this.state.tick=msg.tick;this.state.phase=msg.phase;this.state.winner=msg.winner;this.state.players=msg.players;this.state.debug=msg.debug;
        for(const e of msg.upserts)this.state.entitiesMap.set(e.id,e);
        for(const id of msg.removed)this.state.entitiesMap.delete(id);
        this.state.entities=[...this.state.entitiesMap.values()];
        msg.events.forEach(e=>this.onEvent(e));
      }
      this.onUpdate();
    };
    this.ws.onclose=()=>setTimeout(()=>this.connect(),1500);
  }
  send(m:ClientMessage){ if(this.ws?.readyState===WebSocket.OPEN)this.ws.send(JSON.stringify(m)); }
}
export const roomFromUrl=()=> (new URLSearchParams(location.search).get('room')||'ARENA').toUpperCase();
