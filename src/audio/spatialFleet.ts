import { motorLoop } from './vehicleVoices';

export interface FleetListener {x:number;y:number;z:number;heading:number;}
export interface FleetSoundSource {id:string;kind:string;x:number;y:number;z:number;speed:number;throttle?:number;rpm?:number;active?:boolean;}
interface Voice {source:AudioBufferSourceNode;filter:BiquadFilterNode;gain:GainNode;panner:PannerNode;lastSeen:number;}

/** A small persistent voice pool for other operated vehicles; engine recordings are the existing procedural loops. */
export class SpatialFleetAudio {
  private voices=new Map<string,Voice>();
  private buffers=new Map<string,AudioBuffer>();
  private disposed=false;
  constructor(private context:AudioContext,private bus:AudioNode){}

  update(listener:FleetListener,sources:readonly FleetSoundSource[],ownId?:string):void {
    if(this.disposed)return;
    const ctx=this.context,now=ctx.currentTime,ear=ctx.listener;
    ear.positionX.setTargetAtTime(listener.x,now,.06);ear.positionY.setTargetAtTime(listener.y,now,.06);ear.positionZ.setTargetAtTime(listener.z,now,.06);
    ear.forwardX.setTargetAtTime(-Math.sin(listener.heading),now,.06);ear.forwardY.setTargetAtTime(0,now,.06);ear.forwardZ.setTargetAtTime(-Math.cos(listener.heading),now,.06);
    ear.upX.value=0;ear.upY.value=1;ear.upZ.value=0;
    const audible=sources.filter(s=>s.id!==ownId&&s.active!==false&&['truck','boat','ferry','ship'].includes(s.kind)&&Math.hypot(s.x-listener.x,s.y-listener.y,s.z-listener.z)<230)
      .sort((a,b)=>Math.hypot(a.x-listener.x,a.z-listener.z)-Math.hypot(b.x-listener.x,b.z-listener.z)).slice(0,4);
    const seen=new Set<string>();
    for(const actor of audible){
      seen.add(actor.id);let voice=this.voices.get(actor.id);
      if(!voice){
        if(this.voices.size>=4){const oldest=[...this.voices.entries()].sort((a,b)=>a[1].lastSeen-b[1].lastSeen).find(([id])=>!seen.has(id));if(oldest)this.remove(oldest[0]);}
        const type=actor.kind==='boat'?'launch':actor.kind==='truck'?'truck':'ferry';
        let buffer=this.buffers.get(type);if(!buffer){buffer=motorLoop(ctx,type);this.buffers.set(type,buffer);}
        const source=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),gain=ctx.createGain(),panner=ctx.createPanner();
        source.buffer=buffer;source.loop=true;filter.type='lowpass';gain.gain.value=0;
        panner.panningModel='equalpower';panner.distanceModel='inverse';panner.refDistance=8;panner.rolloffFactor=1.45;panner.maxDistance=240;
        source.connect(filter).connect(gain).connect(panner).connect(this.bus);source.start(0,now%buffer.duration);
        voice={source,filter,gain,panner,lastSeen:now};this.voices.set(actor.id,voice);
      }
      voice.lastSeen=now;
      const load=Math.min(1,Math.abs(actor.throttle||0)),speed=Math.abs(actor.speed),distance=Math.hypot(actor.x-listener.x,actor.y-listener.y,actor.z-listener.z);
      const idle=actor.kind==='truck'?750:actor.kind==='boat'?1020:490;
      const rate=actor.rpm&&actor.rpm>100?actor.rpm/idle:1+Math.min(actor.kind==='truck'?2.8:1.6,speed*.055+load*.35);
      voice.source.playbackRate.setTargetAtTime(Math.max(.65,Math.min(4.2,rate)),now,.14);
      voice.filter.frequency.setTargetAtTime(Math.max(260,(actor.kind==='boat'?1400:750)+load*850-distance*3.2),now,.18);
      voice.gain.gain.setTargetAtTime((.14+.11*load)*(actor.kind==='ship'?1.15:1),now,.15);
      voice.panner.positionX.setTargetAtTime(actor.x,now,.08);voice.panner.positionY.setTargetAtTime(actor.y+1,now,.08);voice.panner.positionZ.setTargetAtTime(actor.z,now,.08);
    }
    for(const [id,voice] of this.voices)if(!seen.has(id)){
      voice.gain.gain.setTargetAtTime(0,now,.13);if(now-voice.lastSeen>4)this.remove(id);
    }
  }
  private remove(id:string):void {
    const voice=this.voices.get(id);if(!voice)return;
    try{voice.source.stop();}catch{}
    voice.source.disconnect();voice.filter.disconnect();voice.gain.disconnect();voice.panner.disconnect();this.voices.delete(id);
  }
  dispose():void {if(this.disposed)return;this.disposed=true;for(const id of this.voices.keys())this.remove(id);this.buffers.clear();}
}
