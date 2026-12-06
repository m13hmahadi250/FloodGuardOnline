import { vehicleVoices } from './audio/vehicleVoices';
import { SpatialFleetAudio, type FleetListener, type FleetSoundSource } from './audio/spatialFleet';
/**
 * Creates the campaign Web Audio graph. The game loop varies vehicle RPM, crane motor speed, cable friction and ambient volume. All sources feed the same master gain.
 * Referenced by: relief.ts.
 */
// Original generative soundtrack. All nodes share a master bus for pause and mute.
export function expeditionSound(volume = .75) {
  // Create a destination bus: muting or pausing changes one gain instead of stopping each sound source.
  const ctx = new AudioContext(),
    master = ctx.createGain(),
    limiter = ctx.createDynamicsCompressor();
  master.gain.value = .51 * volume;
  limiter.threshold.value = -9;
  limiter.ratio.value = 4;
  master.connect(limiter).connect(ctx.destination);
  const vehicle=ctx.createGain(),environment=ctx.createGain(),effects=ctx.createGain(),music=ctx.createGain(),interfaceBus=ctx.createGain();
  for(const bus of [vehicle,environment,effects,music,interfaceBus])bus.connect(master);
  const motors = vehicleVoices(ctx,vehicle);
  const fleet = new SpatialFleetAudio(ctx,vehicle);
  let disposed=false;
  const delayed=new Set<ReturnType<typeof setTimeout>>();
  // Filter white noise into a reusable buffer for water, rotor wash and bearings.
  const bed = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate),
    samples = bed.getChannelData(0);
  let previous = 0;
  for (let i = 0; i < samples.length; i++) {
    previous = 0.86 * previous + 0.14 * (Math.random() * 2 - 1);
    samples[i] = previous;
  }
  const hiss = ctx.createBufferSource(),
    amb = ctx.createGain(),
    air = ctx.createBiquadFilter();
  hiss.buffer = bed;
  hiss.loop = true;
  air.type = 'bandpass';
  hiss.connect(air).connect(amb).connect(environment);
  amb.gain.value = 0.025;
  hiss.start();
  const rainFilter=ctx.createBiquadFilter(),rainGain=ctx.createGain();
  rainFilter.type='highpass';rainFilter.frequency.value=1350;rainGain.gain.value=0;
  hiss.connect(rainFilter).connect(rainGain).connect(environment);
  const rot = ctx.createBufferSource(),
    rotF = ctx.createBiquadFilter(),
    rotG = ctx.createGain(),
    lfo = ctx.createOscillator(),
    lfoG = ctx.createGain(),
    whine = ctx.createOscillator(),
    whineG = ctx.createGain();
  rot.buffer = bed;
  rot.loop = true;
  rotF.type = 'lowpass';
  rotF.frequency.value = 300;
  rotG.gain.value = 0;
  lfo.frequency.value = 10;
  lfoG.gain.value = 0;
  lfo.connect(lfoG).connect(rotG.gain);
  rot.connect(rotF).connect(rotG).connect(vehicle);
  rot.start();
  lfo.start();
  whine.type = 'sine';
  whine.frequency.value = 200;
  whineG.gain.value = 0;
  whine.connect(whineG).connect(vehicle);
  whine.start();
  // Use the bundled quay and water recordings as independent environmental layers.
  function environmentLoop(url: string) {
    const bus = ctx.createGain();
    bus.gain.value = 0;
    bus.connect(environment);
    void fetch(url).then(r => r.arrayBuffer()).then(bytes => ctx.decodeAudioData(bytes)).then(buffer => {
      if(disposed)return;
      const loop = ctx.createBufferSource();
      loop.buffer = buffer; loop.loop = true;
      loop.connect(bus); loop.start();
    }).catch(() => {}); // The procedural wind and wake continue if decoding is unavailable.
    return bus;
  }
  const crowd = environmentLoop('/assets/audio/ghat.ogg');
  const lap = environmentLoop('/assets/audio/river_lap_loop.wav');
  // A damped blade pulse supplies the low "whop" beneath turbine whine and broadband rotor wash.
  const blades = ctx.createOscillator(), bladeGain = ctx.createGain();
  blades.setPeriodicWave(ctx.createPeriodicWave(new Float32Array(12),
    Float32Array.from([0,.22,.63,.86,.52,.29,.18,.12,.09,.05,.03,.02])));
  bladeGain.gain.value = 0;
  blades.connect(bladeGain).connect(vehicle); blades.start();
  // Hoist motor, trolley bearings and cable friction share the master mute/pause bus.
  const drum = ctx.createOscillator(),
    driveGain = ctx.createGain(),
    bearing = ctx.createBiquadFilter(),
    bearingGain = ctx.createGain();
  drum.type = 'triangle';
  driveGain.gain.value = 0;
  drum.connect(driveGain).connect(vehicle);
  drum.start();
  bearing.type = 'bandpass';
  bearing.Q.value = 2.7;
  bearingGain.gain.value = 0;
  hiss.connect(bearing).connect(bearingGain).connect(vehicle);
  // Use an amplitude envelope to avoid clicks, then disconnect this one-shot oscillator.
  function tone(hz: number, length: number, volume: number, type: OscillatorType = 'sine',bus=effects) {
    const t = ctx.currentTime,
      o = ctx.createOscillator(),
      g = ctx.createGain();
    o.type = type;
    o.frequency.value = hz;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(volume, t + 0.014);
    g.gain.exponentialRampToValueAtTime(0.0001, t + length);
    o.connect(g).connect(bus);
    o.start(t);
    o.stop(t + length + 0.02);
    o.onended = () => {
      g.disconnect();
      o.disconnect();
    };
  }
  let nextNote = 0, melodyIndex = 0,weatherRain=0,weatherWind=0,lightningActive=false,lastThunder=-100,nextFootstep=0,stepIndex=0;
  function noiseImpact(length:number,volume:number,frequency:number,offset=0,bus:AudioNode=effects,rate=1){
    if(disposed)return;
    const t=ctx.currentTime,source=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),envelope=ctx.createGain();
    source.buffer=bed;source.playbackRate.value=rate;filter.type='lowpass';filter.frequency.value=frequency;
    envelope.gain.setValueAtTime(.0001,t);envelope.gain.exponentialRampToValueAtTime(Math.max(.0002,volume),t+Math.min(.12,length*.14));envelope.gain.exponentialRampToValueAtTime(.0001,t+length);
    source.connect(filter).connect(envelope).connect(bus);source.start(t,offset%bed.duration);source.stop(t+length+.03);
    source.onended=()=>{source.disconnect();filter.disconnect();envelope.disconnect();};
  }
  const notes = [220,261.63,329.63,293.66,196,246.94,293.66,246.94];
  return {
    update(stage: number, speed: number, throttle: number, market: number, pass: number, trafficSpeed: number, pan: number, wave: number, exposure=1, rain=0, radioPlaying=false) {
      const t = ctx.currentTime, v = Math.abs(speed), waterborne = stage === 2 || stage === 4;
      motors(stage, speed, throttle, pass, trafficSpeed, pan);
      if (stage===3 && market>.55 && t>=nextNote) {
        tone(notes[melodyIndex++ % notes.length], .9, .025, 'triangle',music);
        nextNote=t+1.65;
      }
      crowd.gain.setTargetAtTime(.58 * market * (radioPlaying?.24:1), t, .4);
      // The water bed swells with the local wave phase, while slipstream rises with vessel speed.
      const wash = .5 + .5 * Math.sin(wave);
      lap.gain.setTargetAtTime((waterborne ? .22+.26*exposure : .18 * market) * (.63 + .37 * wash), t, .25);
      air.frequency.setTargetAtTime(waterborne ? 650 + v * 34 : 470 + v * 17, t, .3);
      amb.gain.setTargetAtTime(.055 + (waterborne ? .17 : .035) * wash + Math.min(v,30) * .008 + Math.min(1,weatherWind/14)*.12, t, .2);
      rainGain.gain.setTargetAtTime(Math.max(rain,weatherRain)*.32,t,.35);
    },
    winch(hoist: number, trolley: number, tension: number) {
      const t = ctx.currentTime,
        lift = Math.min(1, Math.abs(hoist)),
        travel = Math.min(1, Math.abs(trolley) / 2.3);
      drum.frequency.setTargetAtTime((hoist < 0 ? 61 : 82) + lift * 41 + 20 * tension, t, 0.09);
      driveGain.gain.setTargetAtTime(lift * (0.11 + 0.09 * tension) + travel * 0.055, t, 0.08);
      bearing.frequency.setTargetAtTime(530 + 610 * travel + (hoist < 0 ? 310 : 0), t, 0.11);
      bearingGain.gain.setTargetAtTime(
        (travel * 0.18 + lift * 0.13) * (0.85 + 0.15 * Math.sin(t * 31)),
        t,
        0.07,
      );
    },
    rotor(rpm: number, load: number, distanceGain = 1) {
      const t = ctx.currentTime;
      blades.frequency.setTargetAtTime(4 + 15 * rpm,t,.12);
      bladeGain.gain.setTargetAtTime(distanceGain * rpm * rpm * (.22 + .14 * load),t,.14);
      rotG.gain.setTargetAtTime( distanceGain * 0.32 * rpm * (0.55 + 0.45 * load), t, 0.12);
      lfo.frequency.setTargetAtTime(6 + 13 * rpm, t, 0.1);
      lfoG.gain.setTargetAtTime(distanceGain * 0.22 * rpm, t, 0.12);
      rotF.frequency.setTargetAtTime(220 + 520 * rpm + load * 180, t, 0.15);
      whine.frequency.setTargetAtTime(160 + 300 * rpm, t, 0.2);
      whineG.gain.setTargetAtTime(distanceGain * 0.048 * rpm * rpm, t, 0.2);
    },
    mix(channel:'vehicle'|'environment'|'effects'|'music'|'interface',value:number){
      ({vehicle,environment,effects,music,interface:interfaceBus})[channel].gain.setTargetAtTime(Math.max(0,Math.min(1,value)),ctx.currentTime,.08);
    },
    uiCue(kind:'tap'|'confirm'|'error'='tap'){
      tone(kind==='error'?190:kind==='confirm'?650:440,.09,kind==='tap'?.045:.065,'sine',interfaceBus);
    },
    spatial(listener:FleetListener,sources:readonly FleetSoundSource[],ownId?:string){fleet.update(listener,sources,ownId);},
    weather(rain:number,wind:number,lightning=0){
      weatherRain=Math.max(0,Math.min(1,rain));weatherWind=Math.max(0,wind);
      const flash=lightning>.25;
      if(flash&&!lightningActive&&ctx.currentTime-lastThunder>8){
        lastThunder=ctx.currentTime;
        const timer=setTimeout(()=>{delayed.delete(timer);noiseImpact(3.1,.37,175,0,environment,.42);},750);
        delayed.add(timer);
      }
      lightningActive=flash;
    },
    footsteps(speed:number,surface:'road'|'mud'|'water'|'deck'='road'){
      if(disposed||Math.abs(speed)<.2)return;
      const now=ctx.currentTime;if(now<nextFootstep)return;
      nextFootstep=now+Math.max(.25,Math.min(.6,.52/(.6+Math.abs(speed)/3)));
      const soft=surface==='mud'||surface==='water';
      noiseImpact(soft?.16:.085,soft?.10:.075,surface==='water'?1200:surface==='deck'?280:soft?470:760,(stepIndex++*.173)%1.7);
      if(surface==='deck')tone(95+(stepIndex%3)*7,.065,.027,'triangle');
    },
    startMotor() {
      tone(43, 0.38, 0.24, 'sawtooth');
      tone(69, 0.15, 0.13, 'triangle');
    },
    slap(power: number) {
      const t=ctx.currentTime, source=ctx.createBufferSource(), envelope=ctx.createGain();
      source.buffer=bed;
      envelope.gain.setValueAtTime(.05+.45*power,t);
      envelope.gain.exponentialRampToValueAtTime(.001,t+.24);
      source.connect(envelope).connect(effects);source.start(t);source.stop(t+.25);
      source.onended=()=>{source.disconnect();envelope.disconnect();};
    },
    hit(power = 1) {
      if (power < 0.35) {
        tone(185, 0.12, 0.08, 'triangle');
        tone(245, 0.08, 0.045);
      }
      tone(61, 0.22, 0.15 + 0.5 * power, 'triangle');
      tone(110, 0.08, 0.05 + 0.2 * power, 'sawtooth');
    },
    success() {
      tone(523, 0.26, 0.19);
      tone(784, 0.45, 0.1);
    },
    active(on: boolean) {
      master.gain.setTargetAtTime(on ? .51 * volume : 0, ctx.currentTime, 0.04);
    },
    resume() {
      if(ctx.state !== 'running') void ctx.resume().catch(()=>{});
    },
    dispose(){
      if(disposed)return;disposed=true;for(const timer of delayed)clearTimeout(timer);delayed.clear();fleet.dispose();
      // Closing this expedition's context stops every persistent oscillator,
      // decoded ambient loop and engine source, including async source graphs.
      void ctx.close().catch(()=>{});
    },
  };
}
