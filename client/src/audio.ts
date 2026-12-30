// Procedural WebAudio (no assets): scratch / ricochet ping / shield thud / shatter.
// Positions pan + attenuate relative to the listener avatar when provided.
export class GameAudio {
  private ctx: AudioContext|null=null; private scratchGain: GainNode|null=null; private scratchFilter: BiquadFilterNode|null=null;
  ensure(){ if(this.ctx) { if(this.ctx.state==='suspended')void this.ctx.resume(); return; }
    try{ this.ctx=new AudioContext(); }catch{ return; }
    const len=this.ctx.sampleRate; const buf=this.ctx.createBuffer(1,len,this.ctx.sampleRate); const d=buf.getChannelData(0);
    for(let i=0;i<len;i++)d[i]=Math.random()*2-1;
    const src=this.ctx.createBufferSource(); src.buffer=buf; src.loop=true;
    this.scratchFilter=this.ctx.createBiquadFilter(); this.scratchFilter.type='bandpass'; this.scratchFilter.frequency.value=2400; this.scratchFilter.Q.value=0.7;
    this.scratchGain=this.ctx.createGain(); this.scratchGain.gain.value=0;
    src.connect(this.scratchFilter).connect(this.scratchGain).connect(this.ctx.destination); src.start();
  }
  scratch(speed:number){ if(!this.ctx||!this.scratchGain||!this.scratchFilter)return; const t=this.ctx.currentTime;
    this.scratchGain.gain.setTargetAtTime(Math.min(0.16,speed*0.10),t,0.03);
    this.scratchFilter.frequency.setTargetAtTime(1500+speed*2600,t,0.03); }
  stopScratch(){ if(this.ctx&&this.scratchGain)this.scratchGain.gain.setTargetAtTime(0,this.ctx.currentTime,0.04); }
  private tone(freq:number,dur:number,type:OscillatorType,gain:number,slideTo?:number){ if(!this.ctx)return; const t=this.ctx.currentTime;
    const o=this.ctx.createOscillator(),g=this.ctx.createGain(); o.type=type;o.frequency.setValueAtTime(freq,t);
    if(slideTo)o.frequency.exponentialRampToValueAtTime(slideTo,t+dur);
    g.gain.setValueAtTime(gain,t); g.gain.exponentialRampToValueAtTime(0.0001,t+dur);
    o.connect(g).connect(this.ctx.destination); o.start(t); o.stop(t+dur+0.02); }
  ping(){ this.tone(2350,0.28,'sine',0.16,1900); this.tone(3520,0.18,'sine',0.06); }
  thud(){ this.tone(92,0.32,'sine',0.34,48); }
  shatter(){ for(let i=0;i<7;i++)setTimeout(()=>this.tone(1400+Math.random()*2600,0.22,'triangle',0.10),i*28); this.thud(); }
  release(){ this.tone(520,0.25,'sawtooth',0.05,1180); }
}
