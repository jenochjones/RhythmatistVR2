import type { ClientState } from './net.js';
export function makeHud(room:string,opts:{spectate?:boolean}={}){
  const top=document.createElement('div');top.className='hud';top.id='topbar';
  top.innerHTML=`
   <div><strong>Rithmatic Arena</strong> <span class="small">room</span> <strong>${room}</strong> <span class="small" id="phase"></span></div>
   <div class="row"><span style="color:#9fd0ff">P1 Warding</span><div class="bar" id="p1bar"><i></i></div><strong id="p1pct">100%</strong></div>
   <div class="row"><span style="color:#ffb85c">P2 Warding</span><div class="bar" id="p2bar"><i></i></div><strong id="p2pct">100%</strong></div>
   <div class="small" id="telemetry"></div>
   <div class="row">${opts.spectate?'<label class="small"><input type="checkbox" id="debug"> Debug geometry</label>':''}
   <button id="reset">Reset Match</button></div>`;
  document.body.appendChild(top);
  const toast=document.createElement('div');toast.className='hud';toast.id='toast';document.body.appendChild(toast);
  let toastTimer=0;
  return {
    toast(msg:string){toast.textContent=msg;toast.style.display='block';clearTimeout(toastTimer);toastTimer=window.setTimeout(()=>toast.style.display='none',3400);},
    update(state:ClientState){
      const [p1,p2]=state.players;
      const set=(bar:string,pct:string,v:number)=>{const b=document.querySelector(`#${bar} i`) as HTMLElement|null;const t=document.getElementById(pct);if(b)b.style.width=`${Math.max(0,v)}%`;if(t)t.textContent=`${v.toFixed(0)}%`;};
      if(p1)set('p1bar','p1pct',p1.integrity); if(p2)set('p2bar','p2pct',p2.integrity);
      const phase=document.getElementById('phase'); if(phase)phase.textContent=state.phase==='finished'?`— Player ${(state.winner??0)+1} wins!`:state.phase==='waiting'?'— waiting for duelists':'';
      const chalk=[0,1].map(i=>state.entities.filter(e=>e.kind==='chalkling'&&e.owner===i).length);
      const tel=document.getElementById('telemetry');
      if(tel&&p1&&p2)tel.textContent=`Chalklings ${chalk[0]} / ${chalk[1]} · strokes ${p1.strokes}/${p2.strokes} · waves ${p1.wavesFired}/${p2.wavesFired} · precision ${(p1.precisionAvg*100).toFixed(0)}%/${(p2.precisionAvg*100).toFixed(0)}%`;
    }
  };
}
