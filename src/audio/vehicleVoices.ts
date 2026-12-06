/**
 * vehicleVoices.ts — engine sound recipes (idle pitch, pulse rate per cylinder) for the truck, boat, ferry, ship and helicopter.
 */
// A four-stroke motor produces one exhaust pulse per cylinder every two crank revolutions.
// Render short, exactly cyclic source loops once. The frame loop only adjusts pitch and mixer gains.
type Voice = 'truck' | 'launch' | 'ferry' | 'traffic';
const specs = {
  truck: [6, 750, 82, 520], launch: [3, 1020, 146, 810],
  ferry: [6, 490, 53, 310], traffic: [4, 970, 128, 720],
} as const;
export function motorLoop(ctx: AudioContext, voice: Voice) {
  const [cyl,rpm,body,clatter]=specs[voice], rate=24000, cycles=6, count=cycles*cyl;
  const buffer=ctx.createBuffer(1,Math.round(rate*cycles*120/rpm),rate), out=buffer.getChannelData(0);
  let seed=491, peak=.01;
  // Overlap pressure tails across the loop seam. Small cylinder differences create uneven combustion.
  for(let p=0;p<count;p++){
    const start=Math.round((p+.017*Math.sin(p*2.83))*out.length/count);
    const amp=.83+.13*Math.cos(p*2*Math.PI/cyl);
    for(let k=0;k<rate*.115;k++){
      const t=k/rate;seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      const exhaust=Math.sin(2*Math.PI*(body*t+1.8*(1-Math.exp(-42*t))))*Math.exp(-45*t);
      const knock=(.34*Math.sin(2*Math.PI*clatter*t)+(seed/2147483648-1)*.29)*Math.exp(-215*t);
      out[(start+k+out.length)%out.length]+=amp*(1-Math.exp(-1900*t))*(exhaust+knock);
    }
  }
  for(const v of out)peak=Math.max(peak,Math.abs(v));
  for(let i=0;i<out.length;i++)out[i]/=peak;
  return buffer;
}
export function vehicleVoices(ctx:AudioContext,master:GainNode){
  // Pass-by traffic is positioned in the listener's camera frame. The player's own engine stays centred.
  const roadside = ctx.createStereoPanner();
  roadside.connect(master);
  const channels=(Object.keys(specs) as Voice[]).map(name=>{
    const source=ctx.createBufferSource(), gain=ctx.createGain(), muffler=ctx.createBiquadFilter();
    source.buffer=motorLoop(ctx,name);source.loop=true;gain.gain.value=0;
    muffler.frequency.value=1200;source.connect(muffler).connect(gain).connect(name === 'traffic' ? roadside : master);source.start();
    return {name,source,gain,muffler};
  });
  let gear=0;
  return (stage:number,speed:number,throttle:number,pass:number,trafficSpeed:number,pan:number)=>{
    const v=Math.abs(speed), load=Math.min(1,Math.abs(throttle)), now=ctx.currentTime;
    roadside.pan.setTargetAtTime(pan, now, .12);
    // Separate up/down shift thresholds prevent gear chatter while coasting at a boundary.
    const ratios=[1,.68,.49,.37,.28,.22];
    while(gear<5 && v*ratios[gear]>5.8)gear++;
    while(gear>0 && v*ratios[gear-1]<4.7)gear--;
    for(const {name,source,gain,muffler} of channels){
      const active=name==='truck'?stage===0:name==='launch'?stage===4:name==='ferry'?stage===2:true;
      const pitch=name==='truck'?1+v*ratios[gear]*.22+.19*load:name==='traffic'?1.05+trafficSpeed*.065:
        name==='launch'?1+Math.min(2.7,v*.085+load*.54):1+Math.min(1.15,v*.046+load*.22);
      source.playbackRate.setTargetAtTime(pitch,now,.16);
      gain.gain.setTargetAtTime(active?(name==='traffic'?pass*.31:.3+.22*load):0,now,.12);
      muffler.frequency.setTargetAtTime(name==='traffic'?460+pass*1100:name==='ferry'?380+load*510+v*6:name==='launch'?1150+load*1450+v*25:690+load*1080+v*15,now,.18);
    }
  };
}
